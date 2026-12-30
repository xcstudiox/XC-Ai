(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const PREFS_KEY = "xec.preferences.v1";
  const CHAT_KEY = "xec.conversation.v1";
  const defaultPrefs = { callName: "sir", voice: "device:default", rate: 1, size: "large", motion: "full", reactorSound:"quiet" };
  const load = (key, fallback) => {
    try {
      const value = window.xcDesktop?.readState?.(key) ?? localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch {
      return fallback;
    }
  };
  const preferences = { ...defaultPrefs, ...load(PREFS_KEY, {}) };
  delete preferences.apiToken;
  delete preferences.apiUrl;
  // Older installations defaulted to a cloud voice, adding a network round trip.
  if (!preferences.voiceSelected || !preferences.voice ||
      (!preferences.fastVoiceUpdated && /^gemini:/.test(preferences.voice))) preferences.voice = "device:default";
  preferences.fastVoiceUpdated = true;
  const persist = (key, value) => {
    try {
      if (window.xcDesktop?.writeState) window.xcDesktop.writeState(key, JSON.stringify(value));
      else localStorage.setItem(key, JSON.stringify(value));
    } catch { showToast("Your changes will last until you close XC."); }
  };
  const ai = window.XCProvider;
  if (!Object.hasOwn(ai.providers, preferences.provider)) preferences.provider = "gemini";
  let connectionFailed = false, recordings, lastCaption = "";
  let view = "assistant", started = false, detecting = false;
  let inTray = !!window.xcDesktop?.trayLaunch, trayVoice = false;
  let firstReveal = inTray;
  const canTalk = () => !!window.xcDesktop || !document.hidden;
  let lastTrayState="", recordingSample=false,privateSpeech=false;
  function reportTray(){
    const state=speaking?"speaking":detecting?"hearing":isListening||recordingSample?"mic":isThinking?"thinking":"idle";
    if(state!==lastTrayState){lastTrayState=state;window.xcDesktop?.voiceStatus?.(state);}
  }
  let lastVoiceWarning = 0;
  let micError = "", noSignal = false, heardText = "", spokenPhrase = "";
  let startupConnection;
  function applyScale(scale) {
    document.documentElement.dataset.size = scale === "xl" ? "xl" : "large";
  }
  applyScale(preferences.size);
  const motionChoice = $("#hud-motion");
  // Older versions saved "system" with every settings edit, even when the user
  // never picked a motion mode. Keep deliberate Reduced and new Follow device choices.
  if (!["system","full","reduced"].includes(preferences.motion) ||
      (!preferences.motionChosen && preferences.motion==="system")) preferences.motion = "full";
  motionChoice.value = document.documentElement.dataset.motion = preferences.motion;
  const memory = window.XCMemory;
  function savedMessages() {
    if (preferences.memory === false) return [];
    const saved = load(CHAT_KEY, []);
    return Array.isArray(saved) ? memory.snapshot(saved) : [];
  }
  let messages = savedMessages();
  let pendingSave = 0, receivedAtBoot = false;
  let voiceInput = null, companion, extras;
  let speechQueue = [];
  let speaking = false, replyStarted = false;
  const protectedReply = () => replyStarted && preferences.interrupt !== true;
  function releaseReply() {
    if (!replyStarted) return;
    replyStarted = false;
    if (voiceInput && !voiceInput.active) scheduleListening(0);
  }
  let speechGeneration = 0;
  let isListening = false;
  let handsFree = preferences.autoListen !== false;
  let voiceState = "idle";
  let retryDelay = 140;
  let resumeTimer = 0;
  let isThinking = false;
  let toastTimeout = 0;
  let micLevel = 0, deviceOutput = false, lastWord = -Infinity;
  let panels, notes, device;

  const els = {
    welcomeTitle: $("#welcome-title"), topClock: $("#top-clock"), fullDate: $("#full-date"),
    settingsClock: $("#settings-clock"), messages: $("#messages"), messageCount: $("#message-count"),
    serviceDot: $("#service-dot"), serviceState: $("#service-state"), serviceCaption: $("#service-caption"),
    settingsServiceDot: $("#settings-service-dot"), settingsServiceCopy: $("#settings-service-copy"),
    voiceStatus: $("#voice-status"), orbCaption: $("#orb-caption-text"), orbStage: $("#orb-stage"),
    micButton: $("#mic-button"), micHint: $("#mic-hint"), composer: $("#composer"), messageInput: $("#message-input"),
    activityList: $("#activity-list"), activityCount: $("#activity-count"), toast: $("#toast"),
    settingsForm: $("#settings-form"), provider: $("#ai-provider"), callName: $("#call-name"), voiceChoice: $("#voice-choice"),
    voiceRate: $("#voice-rate"), voiceRateValue: $("#voice-rate-value"), key: $("#gemini-key"), testKey: $("#test-key"), removeKey: $("#remove-key"), size: $("#text-size"), settingsSaved: $("#settings-saved"),
    accountName: $("#account-name"), userAvatar: $("#user-avatar"), breadcrumbTitle: $("#breadcrumb-title")
  };

  function humanName() {
    return preferences.callName.trim() || "sir";
  }

  function greetingForHour(hour) {
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    if (hour >= 17 && hour < 22) return "Good evening";
    return "Hello";
  }

  function formatTime(date = new Date()) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12:true }).format(date);
  }

  function updateClock() {
    const now = new Date();
    if (els.topClock) els.topClock.textContent = formatTime(now);
    if (els.settingsClock) els.settingsClock.textContent = formatTime(now);
    if (els.fullDate) els.fullDate.textContent = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(now);
    if (!messages.length && els.welcomeTitle) {
      els.welcomeTitle.innerHTML = `${greetingForHour(now.getHours())}, ${escapeMarkup(humanName())}<span class="title-dot">.</span>`;
    }
  }

  function escapeMarkup(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  }

  function flushMessages() {
    if (!pendingSave) return;
    clearTimeout(pendingSave);
    pendingSave = 0;
    messages = memory.bound(messages);
    if (preferences.memory !== false) persist(CHAT_KEY, memory.snapshot(messages));
  }

  function saveMessages() {
    // Keep serialization off the path to first speech and combine adjacent
    // user, assistant and streaming updates into a single write.
    if (!pendingSave) pendingSave = window.setTimeout(flushMessages, 120);
  }

  function timestamp() {
    return new Date().toISOString();
  }

  function messageTime(iso) {
    const date = new Date(iso || Date.now());
    return Number.isNaN(date.getTime()) ? formatTime() : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12:true }).format(date);
  }

  function renderMessage(message) {
    const article = document.createElement("article");
    article.className = `message ${message.role === "user" ? "user" : "assistant"}`;
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    if (message.role === "user") avatar.textContent = humanName().slice(0, 1).toUpperCase();
    else avatar.classList.add("xc-avatar");
    const copy = document.createElement("div");
    copy.className = "message-copy";
    const meta = document.createElement("div");
    meta.className = "message-meta";
    const author = document.createElement("span");
    author.textContent = message.role === "user" ? humanName() : "XC";
    const time = document.createElement("time");
    time.textContent = messageTime(message.at);
    meta.append(author, time);
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = message.content;
    copy.append(meta, bubble);
    article.append(avatar, copy);
    return article;
  }

  function renderMessages() {
    els.messages.replaceChildren();
    for (const message of messages.slice(-20)) els.messages.append(renderMessage(message));
    const total = messages.length;
    $("#message-count").textContent = `${total} MESSAGE${total === 1 ? "" : "S"}`;
    els.messages.scrollTop = els.messages.scrollHeight;
    renderActivity();
  }

  // Updating one bubble keeps earlier messages readable as each new token arrives.
  function renderDelta() {
    const last = els.messages.lastElementChild;
    const bubble = last?.querySelector(".message-bubble");
    if (!bubble || !last.classList.contains("assistant")) return;
    const atBottom = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 48;
    bubble.textContent = messages.at(-1).content;
    showAnswer(bubble.textContent);
    if (atBottom) els.messages.scrollTop = els.messages.scrollHeight;
  }

  function revealReply() {
    if (document.body.dataset.screen !== "chat" || !matchMedia("(max-width: 840px)").matches) return;
    const scroll = $(".content-scroll");
    const bottom = $(".mobile-nav").getBoundingClientRect().top;
    const extra = els.messages.getBoundingClientRect().bottom - bottom + 12;
    if (extra > 0) scroll.scrollTop += extra;
  }

  function renderActivity() {
    const total = messages.length;
    els.activityCount.textContent = `${total} message${total === 1 ? "" : "s"}`;
    els.activityList.replaceChildren();
    if (!total) {
      const empty = document.createElement("div");
      empty.className = "empty-activity";
      const icon = document.createElement("div");
      icon.className = "empty-icon";
      icon.textContent = "◉";
      const text = document.createElement("div");
      text.textContent = "Your conversation will appear here.";
      empty.append(icon, text);
      els.activityList.append(empty);
      return;
    }
    for (const message of messages.slice(-12).reverse()) {
      const row = document.createElement("div");
      row.className = "activity-row";
      const avatar = document.createElement("span");
      avatar.className = "message-avatar";
      if (message.role === "user") avatar.textContent = humanName().slice(0, 1).toUpperCase();
      else avatar.classList.add("xc-avatar");
      const main = document.createElement("div");
      main.className = "activity-row-main";
      const text = document.createElement("strong");
      text.textContent = message.content;
      const author = document.createElement("small");
      author.textContent = message.role === "user" ? `You · ${messageTime(message.at)}` : `XC · ${messageTime(message.at)}`;
      main.append(text, author);
      const time = document.createElement("time");
      time.textContent = messageTime(message.at);
      row.append(avatar, main, time);
      els.activityList.append(row);
    }
  }

  function online() {
    return ai.ready && !ai.unavailable && navigator.onLine !== false;
  }
  let quietTimer, resting = false;
  function markActivity() {
    resting = false;
    clearTimeout(quietTimer);
    quietTimer = window.setTimeout(() => {
      resting = true;
      if (!detecting && !speaking && !isThinking) setMode("idle");
    }, 60_000);
  }

  function setMode(mode) {
    if (mode === "idle") mode = resting ? "resting" : online() ? "idle" : "offline";
    els.orbStage.dataset.mode = mode;
    const states = {
      idle: ["STANDING BY", "Ready when you are"],
      offline: ai.ready ? ["AI UNAVAILABLE", "Local commands ready · Ask again to retry"] : ["LOCAL ONLY", "AI disconnected · Device commands available"],
      resting: ["IDLE", !online() ? "AI disconnected · Local mode" : handsFree && !micError ? "Listening for your voice" : "Microphone paused"],
      listening: ["LISTENING", "I’m listening"],
      thinking: ["THINKING", heardText || "Processing your question…"],
      speaking: ["SPEAKING", isListening ? "Speak to interrupt" : "XC voice"]
    };
    const [status, caption] = companion?.offline()&&['idle','offline','resting'].includes(mode)
      ? ['LOCAL CHAT','Qwen · This PC'] : states[mode] || states.idle;
    if (els.voiceStatus.textContent !== status) els.voiceStatus.textContent = status;
    els.orbCaption.textContent = (mode === "idle" || mode === "offline") && lastCaption ? lastCaption : caption;
  }

  function showToast(text) {
    window.XCAudio?.event("notify");
    els.toast.textContent = text;
    els.toast.classList.add("visible");
    clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => els.toast.classList.remove("visible"), 3100);
  }

  const slotPicker=$("#key-slot"),keyInputs=$("#key-inputs"),addKey=$("#add-key");
  const keyFields=()=>$$("input",keyInputs);
  const enteredKeys=()=>keyFields().map(field=>field.value.trim()).filter(Boolean).join("\n");
  let savedCount=0, selectedSlot=0, listVersion=0, confirmRemoval=0, confirmTimer;
  function cancelRemoval(){
    clearTimeout(confirmTimer);
    confirmRemoval=0;
    els.removeKey.textContent="Remove";
  }
  function refreshKeyActions(){
    const fields=keyFields();
    const count=fields.filter(field=>field.value.trim()).length;
    fields.forEach((field,index)=>{
      field.placeholder=savedCount ? "Paste another key" : "Paste your API key";
      field.setAttribute("aria-label",ai.providers[els.provider.value].variable+" entry "+(index+1));
    });
    const full=savedCount>=10;
    keyInputs.hidden=$("#api-key-label").hidden=full;
    addKey.hidden=savedCount+fields.length>=10;
    slotPicker.disabled=els.testKey.disabled || count>0;
    els.removeKey.disabled=slotPicker.disabled || !slotPicker.value;
    els.testKey.textContent=count>1 ? "Test & add "+count+" keys" :
      count && savedCount ? "Test & add key" : !count && savedCount ? "Test & use selected" : "Test & use key";
    const provider=els.provider.value;
    const alias=provider==="anthropic" ? "CLAUDE_API_KEY also works. " : provider==="grok" ? "XAI_API_KEY also works. " : "";
    $("#api-key-help").textContent=full ? "All 10 slots are full. Select a key to use or remove it." :
      savedCount===9 ? alias+"One slot left. Testing a new key makes it active." :
      alias+"Paste one key per line, up to "+(10-savedCount)+". Each key gets a short test request. The first new key becomes active.";
  }
  function clearKeyFields(){
    els.key.value="";
    $$(".extra-key",keyInputs).forEach(row=>row.remove());
    cancelRemoval();
    refreshKeyActions();
  }
  function appendKeyField(){
    if (savedCount+keyFields().length>=10) return;
    const row=document.createElement("div"),field=els.key.cloneNode(false),remove=document.createElement("button");
    row.className="key-row extra-key";
    field.removeAttribute("id");field.removeAttribute("name");field.value="";
    remove.type="button";remove.className="clear-button";remove.textContent="×";
    remove.setAttribute("aria-label","Remove this new entry");
    remove.addEventListener("click",()=>{row.remove();refreshKeyActions();});
    row.append(field,remove);keyInputs.append(row);
    refreshKeyActions();
    return field;
  }
  async function loadSavedKeys(){
    const revision=++listVersion,provider=els.provider.value;
    cancelRemoval();
    try {
      const {entries,selected,limit}=await ai.keyInfo(provider);
      if(revision!==listVersion || els.provider.value!==provider)return;
      savedCount=entries.length;
      selectedSlot=selected;
      $("#saved-keys").hidden=!savedCount;
      $("#key-count").textContent=savedCount+" / "+limit;
      slotPicker.replaceChildren();
      if(!selected && entries.length)slotPicker.add(new Option("Choose a saved key","",true,true));
      for(const {slot,suffix} of entries){
        const label=slot+" · ••"+suffix+(selected===slot ? (provider===ai.provider?" · Active":" · Default"):"");
        const option=new Option(label,String(slot),false,slot===selected);
        option.setAttribute("aria-label","Key "+label);
        slotPicker.add(option);
      }
      refreshKeyActions();
    } catch {
      if(revision===listVersion)els.settingsServiceCopy.textContent="Couldn’t read this provider’s saved keys.";
    }
  }
  function lockKeys(lock){
    els.testKey.disabled=els.provider.disabled=addKey.disabled=lock;
    for(const field of $$("input,button",keyInputs))field.disabled=lock;
    refreshKeyActions();
  }
  function setServiceState(detail = "") {
    const selected = els.provider.value;
    const { variable } = ai.providers[selected];
    const active = ai.provider === selected;
    const configured=online() && !ai.verified;
    const connected=online() && ai.verified;
    els.serviceDot.className = "status-dot " + (connected ? "online" : "offline");
    els.settingsServiceDot.className = "status-dot " + (active && connected ? "online" : "offline");
    els.serviceState.textContent = connected ? ai.title+" ready" : configured ? ai.title+" configured" : ai.ready ? ai.title+" unavailable" : "Connect AI";
    els.serviceCaption.textContent = connected ? "Reply verified" : configured ? "Awaiting first reply" : ai.ready ? "Ask again to retry" : "Open Settings";
    els.settingsServiceCopy.textContent = detail || (active && configured ? "Key loaded. Ask a question or test to verify replies." :
      active && !connected ? "Provider unavailable. Ask again to retry or test your key." : active ? "Reply verified · " + ai.model :
      ai.ready ? ai.title + " is active. Test a key to switch." : "Enter your key to connect.");
    $("#api-key-label").textContent = variable;
    els.key.name = variable;
    refreshKeyActions();
    $("#setup-link").hidden = ai.ready;
    if (!detecting && !speaking && !isThinking) setMode("idle");
    updateMicControl();
  }

  async function checkService(value = "", test = false) {
    if (els.testKey.disabled || voiceCheck || $("#speech-test").disabled) return false;
    const provider = els.provider.value;
    const slot=test && slotPicker.value ? Number(slotPicker.value) : undefined;
    cancelRemoval();
    lockKeys(true);
    els.serviceCaption.textContent="Checking…";
    els.settingsServiceCopy.textContent = "Checking " + ai.providers[provider].title + "…";
    try {
      const models = await ai.connect(value, test, provider, slot, (index,total)=>{
        if(total>1)els.settingsServiceCopy.textContent="Testing key "+index+" of "+total+"…";
      });
      if (!models) {
        setServiceState(test ? "No saved key. Paste your key first." : "");
        return false;
      }
      connectionFailed = false;
      preferences.provider = provider;
      if (test) persist(PREFS_KEY, preferences);
      clearKeyFields();
      setServiceState(test ? "Test reply received · " + models.chat + (ai.persistent ? "" : " · This session only") : "");
      if (micError.startsWith("Device recognition")) micError = "";
      if (window.xcAndroid && voiceInput.active && !detecting) voiceInput.cancel();
      populateVoices();
      if (started && view === "assistant" && !voiceInput.active) scheduleListening(0);
      return true;
    } catch (error) {
      connectionFailed = !ai.ready && !test;
      const message = error.name === "TimeoutError" ? "Connection timed out. Try again." : error.message;
      setServiceState(message + (ai.ready && !ai.unavailable ? " Current selection unchanged." : ""));
      els.settingsServiceDot.className = "status-dot offline";
      return false;
    } finally {
      await loadSavedKeys();
      lockKeys(false);
    }
  }

  function getAvailableVoices() {
    if (!("speechSynthesis" in window)) return [];
    return window.speechSynthesis.getVoices().filter(v=>v.localService);
  }

  let voiceCheck;
  const voiceService = () => els.voiceChoice.value.startsWith("cloud:") ? els.voiceChoice.value.slice(6) : "";
  const voiceId = name => preferences.voiceIds?.[name] || "";
  function resetVoiceForm() {
    voiceCheck?.abort();
    voiceCheck = null;
    $("#speech-key").value = "";
    $("#speech-status").textContent = "";
    $("#speech-id").value = voiceId(voiceService());
    lockVoiceForm(false);
  }
  function lockVoiceForm(lock) {
    for (const el of [els.voiceChoice,$("#speech-key"),$("#speech-id"),$("#speech-test"),$("#speech-remove")])
      el.disabled = lock;
  }
  async function testSpeechKey() {
    const provider = voiceService();
    if (!provider || voiceCheck || (provider === "grok" && els.testKey.disabled)) return false;
    const id = $("#speech-id").value.trim();
    const status = $("#speech-status");
    const context = window.xcNeuralSpeech.unlock();
    if (!context) { status.textContent = "Audio is unavailable on this device."; return false; }
    if (!window.XCAudio?.voiceVolume) { status.textContent = "Unmute XC and raise master and voice volume before testing."; return false; }
    const request = voiceCheck = new AbortController();
    lockVoiceForm(true);
    stopSpeech();
    status.textContent = "Checking voice…";
    try {
      const sample = await ai.testVoice(provider,$("#speech-key").value.trim(),id,
        request.signal,bytes=>context.decodeAudioData(bytes));
      if (request.signal.aborted) return false;
      preferences.voiceIds = {...preferences.voiceIds,[provider]:id};
      preferences.voice = els.voiceChoice.value;
      preferences.voiceSelected = true;
      preferences.rate = Number(els.voiceRate.value) || 1;
      persist(PREFS_KEY,preferences);
      $("#speech-key").value = "";
      if(provider===els.provider.value) await loadSavedKeys();
      status.textContent = ai.speechProviders[provider].title + " voice ready." +
        (ai.persistent ? "" : " Key available for this session only.");
      updateVoiceSettings();
      window.xcNeuralSpeech.preview(sample, preferences.rate);
      return true;
    } catch (err) {
      if (!request.signal.aborted) status.textContent = err.name === "TimeoutError" ? "Voice request timed out." :
        err.name === "EncodingError" ? "Voice service returned unreadable audio." : err.message;
      return false;
    } finally {
      if (voiceCheck === request) { voiceCheck = null; lockVoiceForm(false); }
    }
  }
  async function removeSpeechKey() {
    const provider = voiceService();
    if (!provider || voiceCheck || els.testKey.disabled) return;
    lockVoiceForm(true);
    stopSpeech();
    try {
      await ai.forget(provider);
      if(provider===els.provider.value) await loadSavedKeys();
      if (preferences.voice === "cloud:" + provider) {
        preferences.voice = "device:default";
        persist(PREFS_KEY,preferences);
      }
      $("#speech-key").value = "";
      $("#speech-status").textContent = "Saved key removed. Environment keys remain available.";
      setServiceState();
    } catch (error) { $("#speech-status").textContent = error.message; }
    finally { lockVoiceForm(false); }
  }
  function updateVoiceSettings() {
    const service = voiceService();
    const info = ai.speechProviders[service];
    $("#cloud-voice").hidden = !info;
    if (info) {
      $("#speech-key-label").textContent = info.variable;
      $("#speech-key").name = info.variable;
      $("#speech-id").placeholder = info.voice || "Default Fish Audio voice";
      $("#speech-details").textContent = service === "grok" ?
        "Uses the selected Grok key. Removing it disconnects Grok chat and leaves your other keys saved." :
        service === "fish" ? "FISH_API_KEY also works. Use the 32-character voice ID to choose a specific voice." :
        "Use an ElevenLabs voice ID or leave it blank for the preset voice.";
    }
    const choice=els.voiceChoice.value;
    const name=info?.title || (choice.startsWith("gemini:")?"Gemini "+choice.slice(7):"");
    $("#welcome-route").textContent=name
      ? (preferences.voice===choice?"Startup and greeting use ":"Save to use ")+name+". Your greeting, including your chosen name and local time, goes to this service. No device voice fallback."
      : choice==="recordings"?"Only your saved greeting plays.":"For spoken startup and greetings, choose ElevenLabs or another AI voice. Device speech stays off during startup.";
    const recorded = els.voiceChoice.value === "recordings";
    $("#recording-settings").hidden = !recorded && els.voiceChoice.value !== "device:default";
    els.voiceRate.hidden = recorded;
    $(".slider-row").hidden = recorded;
    $("#voice-help").textContent = info
      ? "The test sends a short sample. When selected, " + info.title + " receives the text XC speaks. API charges may apply."
      : recorded
      ? "Only your recordings play. Other answers appear on the orb and in Chat."
      : els.voiceChoice.value === "device:default"
        ? "Matching recordings first, then the best available installed voice. Choose a cloud voice for spoken online replies."
        : "Synthesized speech. Gemini voices use the network and may take longer.";
  }

  function populateVoices() {
    const voices = window.xcAndroid ? [] : getAvailableVoices();
    const selected = view === "settings" ? els.voiceChoice.value : "";
    els.voiceChoice.replaceChildren(
      new Option("Best installed voice or recordings", "device:default"),
      new Option("My recordings only", "recordings")
    );
    if ((ai.provider || preferences.provider) === "gemini") {
      els.voiceChoice.add(new Option("Gemini · Charon (AI)", "gemini:Charon"));
      els.voiceChoice.add(new Option("Gemini · Kore (AI)", "gemini:Kore"));
    }
    for (const [name,service] of Object.entries(ai.speechProviders))
      els.voiceChoice.add(new Option(service.title + " · Cloud voice", "cloud:" + name));
    for (const voice of voices) els.voiceChoice.add(new Option(voice.name + " · " + voice.lang + " (synthesized)", voice.voiceURI));
    if (![...els.voiceChoice.options].some(option => option.value === preferences.voice)) preferences.voice = "device:default";
    els.voiceChoice.value = selected && [...els.voiceChoice.options].some(v=>v.value===selected) ? selected : preferences.voice;
    updateVoiceSettings();
  }

  function stopSpeech() {
    speechGeneration++;
    deviceOutput = false;
    lastWord = -Infinity;
    recordings?.stop();
    speechQueue = [];
    speaking = false;
    releaseReply();
    spokenPhrase = "";
    window.xcNeuralSpeech?.stop();
    window.__xcNativeSpeechDone = null;
    window.xcAndroid?.stopSpeaking?.();
    window.xcDesktop?.stopSpeaking?.();
    window.speechSynthesis?.cancel();
  }

  function voiceScore(voice) {
    return (voice.localService ? 10 : 0) + (/natural|neural|premium|enhanced/i.test(voice.name) ? 4 : 0);
  }

  function refreshMode() {
    if (!speaking && !isThinking && !speechQueue.length) {releaseReply();privateSpeech=false;}
    reportTray();
    setMode(detecting ? "listening" : speaking ? "speaking" : isThinking ? "thinking" : "idle");
    updateMicControl();
  }

  // A greeting is never routed through OS synthesis. Keep its policy on the
  // queue entry so a slow introductory line cannot change the second line.
  function welcomeLine(text) {
    if (!window.XCAudio?.voiceVolume || companion?.offline() || !canTalk() || flightPending || shuttingDown) return;
    const voice=preferences.voice;
    if (voice==="recordings") {
      if (text.startsWith("Welcome back")) return;
      queueSpeech("@greeting");
      return;
    }
    if (!/^(cloud|gemini):/.test(voice)) {
      if (!text.startsWith("Welcome back")) showToast("Choose an AI voice in Settings to hear startup greetings.");
      return;
    }
    speechQueue.push({text,voice});
    nextSpeech();
  }
  async function playWelcome(line,generation) {
    if (line.voice.startsWith("gemini:") && startupConnection) await startupConnection;
    if (generation!==speechGeneration || companion?.offline() || !window.XCAudio?.voiceVolume || preferences.voice!==line.voice) return;
    const [kind,id]=line.voice.split(":");
    if (kind==="gemini" && !ai.hasSpeech) throw Error("Gemini speech is unavailable. Check your AI connection.");
    const ok=await window.xcNeuralSpeech.play(line.text,kind==="cloud"?line.voice:id,Number(preferences.rate)||1,kind==="cloud"?voiceId(id):"");
    if (!ok) throw Error("Check your AI voice and audio output in Settings.");
  }
  function nextSpeech() {
    if (speaking) return;
    if (!speechQueue.length || detecting || !canTalk()) { refreshMode(); return; }
    const queued = speechQueue.shift();
    const text = typeof queued==="string" ? queued : queued.text;
    const generation = speechGeneration;
    window.XCAudio?.event("speak");
    speaking = replyStarted = true;
    if (protectedReply() && voiceInput?.nativeActive) voiceInput.cancel();
    spokenPhrase = text === "@greeting" ? lastCaption : text;
    refreshMode();
    let completed = false;
    const done = () => {
      if (generation !== speechGeneration || completed) return;
      completed = true;
      deviceOutput = false;
      lastWord = -Infinity;
      speaking = false;
      spokenPhrase = "";
      nextSpeech();
    };
    if (typeof queued!=="string") {
      playWelcome(queued,generation).catch(error=>{
        if(generation===speechGeneration)showToast(error.name==="TimeoutError"?"AI greeting timed out.":error.message);
      }).finally(done);
      return;
    }
    if (preferences.voice === "recordings" || (preferences.voice === "device:default" && recordings.has(text))) {
      if (!recordings.play(text, done)) done();
      return;
    }
    const cloud = preferences.voice.startsWith("cloud:") && preferences.voice.slice(6);
    const voice = /^gemini:(Charon|Kore)$/.exec(preferences.voice)?.[1];
    const fallback = (error) => {
      if (generation !== speechGeneration) return;
      if (cloud === "elevenlabs" && !privateSpeech && !companion?.offline()) {
        const reason = error?.name === "TimeoutError" ? "ElevenLabs timed out." :
          error?.name === "EncodingError" ? "ElevenLabs returned unreadable audio." :
          error?.message || "ElevenLabs playback unavailable. Check audio output and volume.";
        if (voiceService() === cloud) $("#speech-status").textContent = reason;
        if (Date.now()-lastVoiceWarning >= 60000) { lastVoiceWarning=Date.now(); showToast(reason); }
        speakWithDevice(text,done);
        return;
      }
      if (recordings.has(text) && recordings.play(text,done))return;
      speakWithDevice(text, done);
    };
    if (!privateSpeech && !companion?.offline() && (cloud || voice && ai.hasSpeech)) {
      window.xcNeuralSpeech.play(text, cloud ? preferences.voice : voice, Number(preferences.rate) || .96, voiceId(cloud))
        .then(played => played ? done() : fallback(), fallback);
    } else fallback();
  }

  const sharingFile=()=>!!document.querySelector('#xc-nearby[open]');
  window.addEventListener('xc-near-toggle',()=>{
    if(sharingFile()){turns.interrupt();clearTimeout(resumeTimer);voiceInput.cancel();}
    else scheduleListening(0);
  });
  function mayListen() {
    if(sharingFile())return false;
    return started && handsFree && !protectedReply() && canTalk() && (!inTray || trayVoice) && !recordingSample && !notes?.active && !flightPending && !flying && !shuttingDown;
  }

  function scheduleListening(delay = retryDelay) {
    clearTimeout(resumeTimer);
    if (!mayListen() || micError || voiceInput.active) return;
    resumeTimer = window.setTimeout(() => {
      if (mayListen() && !micError && !voiceInput.active) void voiceInput.start();
    }, delay);
  }

  function voiceUnavailable(){
    if(Date.now()-lastVoiceWarning<60000)return;
    lastVoiceWarning=Date.now();
    showToast("No working speech output. Check installed voices and audio settings.");
  }
  function speakWithDevice(text, done) {
    deviceOutput = true;
    const generation = speechGeneration;
    if (window.xcAndroid?.speak) {
      window.__xcNativeSpeechDone = done;
      window.xcAndroid.speak(text, Number(preferences.rate) || 0.96, window.XCAudio.voiceVolume);
      return;
    }
    const unavailable = () => {if(generation===speechGeneration){voiceUnavailable();done();}};
    const voices = getAvailableVoices();
    const selected = voices.find(v => v.voiceURI === preferences.voice) || voices
      .filter(v => v.lang?.toLowerCase().startsWith((navigator.language || "en").slice(0, 2).toLowerCase()))
      .sort((a, b) => voiceScore(b) - voiceScore(a))[0];
    if (!window.speechSynthesis){unavailable();return;}
    if (!voices.length) {
      if (performance.now()<6000) {
        setTimeout(()=>{if(generation===speechGeneration)speakWithDevice(text,done);},200);return;
      }
      unavailable();return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = selected || voices.sort((a,b)=>voiceScore(b)-voiceScore(a))[0];
    utterance.rate = Number(preferences.rate) || 0.96;
    utterance.pitch = 1;
    utterance.volume = window.XCAudio.voiceVolume;
    utterance.onboundary = event => {
      if (generation !== speechGeneration) return;
      lastWord = performance.now();
      if (text.length <= 68 || !(event.charIndex > 0)) return;
      const cut = text.lastIndexOf(" ",Math.max(0,event.charIndex-20))+1;
      const end = text.lastIndexOf(" ",cut+67);
      spokenPhrase = (cut ? "…" : "") + text.slice(cut,text.length-cut>68 && end>event.charIndex ? end : text.length);
      if (!detecting) els.orbCaption.textContent = "XC voice";
    };
    let began = false, ended = false;
    const timer = window.setTimeout(() => {
      if (ended || began || generation !== speechGeneration) return;
      ended = true;
      window.speechSynthesis.cancel();
      unavailable();
    }, 3000);
    utterance.onstart = () => { began = true; clearTimeout(timer); };
    utterance.onend = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      done();
    };
    utterance.onerror = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (began) done();
      else unavailable();
    };
    try { window.speechSynthesis.speak(utterance); } catch { utterance.onerror(); }
  }

  function queueSpeech(text) {
    if (!window.XCAudio?.voiceVolume || flightPending || flying || shuttingDown || !canTalk()) return;
    const clean = text.replace(/[\x60]{3}[\s\S]*?[\x60]{3}/g, " Code omitted from speech. ")
      .replace(/[\x60]([^\x60]+)[\x60]/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_#>]/g, "").trim();
    if (!clean) return;
    if (preferences.voice === "recordings") {
      if (recordings.has(clean)) {
        speechQueue.push(clean);
        nextSpeech();
      }
      return;
    }
    const chunkLimit = /^(gemini|cloud):/.test(preferences.voice) ? 260 : 84;
    let chunk = "";
    for (const word of clean.split(/\s+/)) {
      if (chunk && chunk.length + word.length + 1 > chunkLimit) { speechQueue.push(chunk); chunk = ""; }
      chunk += (chunk ? " " : "") + word;
    }
    if (chunk) speechQueue.push(chunk);
    nextSpeech();
  }

  function speak(text) {
    stopSpeech();
    queueSpeech(text);
  }
  window.addEventListener("xec-tts", event => {
    if (["end", "error"].includes(event.detail?.type)) {
      const done = window.__xcNativeSpeechDone;
      window.__xcNativeSpeechDone = null;
      if(done&&event.detail.type==="error")voiceUnavailable();
      done?.();
    }
  });

  function showAnswer(text) {
    window.XCVision?.reply?.(text);
    lastCaption = preferences.voice === "recordings" || !window.XCAudio?.voiceVolume ? text : "";
    if (preferences.voice === "recordings" && !detecting) els.orbCaption.textContent = text;
  }

  function pushMessage(role, content, local = false) {
    if (role === "assistant" && started) showAnswer(content);
    const message = { role, content, at: timestamp(), local, provider: ai.provider || preferences.provider };
    messages.push(message);
    saveMessages();
    renderMessages();
    if (role === "assistant" && messages.at(-2)?.role === "user" && !local) revealReply();
    return message;
  }

  function addTypingIndicator() {
    removeTypingIndicator();
    const article = document.createElement("article");
    article.className = "message assistant typing";
    article.id = "typing-indicator";
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.classList.add("xc-avatar");
    const copy = document.createElement("div");
    copy.className = "message-copy";
    const meta = document.createElement("div");
    meta.className = "message-meta";
    meta.textContent = "XC is thinking";
    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.append(...[0, 1, 2].map(() => {
      const dot = document.createElement("i");
      dot.className = "typing-dot";
      return dot;
    }));
    copy.append(meta, bubble);
    article.append(avatar, copy);
    els.messages.append(article);
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  function removeTypingIndicator() {
    $("#typing-indicator")?.remove();
  }

  function localTimeAnswer(text) {
    const lower = text.toLowerCase();
    if (/\b(in|for|until|since|tomorrow|yesterday|ago|ahead|behind|difference|zone)\b/.test(lower)) return "";
    const asksTime = /\b(what(?:'s| is) the time|current time|time is it|tell me the time)\b/.test(lower);
    const asksDate = /\b(what(?:'s| is) (?:the )?date|what day is it|today(?:'s)? date)\b/.test(lower);
    if (asksTime && asksDate) return `It’s ${formatTime()} on ${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date())}, ${humanName()}.`;
    if (asksTime) return `It’s ${formatTime()} for you, ${humanName()}.`;
    if (asksDate) return `It’s ${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date())}, ${humanName()}.`;
    return "";
  }

  const isFlightCommand = text => /^(?:(?:hey )?x[ .-]*c[, ]+)?(?:open|play|launch|start) (?:the )?(?:xc )?(?:flight(?: game| simulator)?|blue meridian)[.!?]*$/i.test(text.trim());

  const turns = window.createXCTurns({
    offline:()=>companion?.offline(),
    localChat:(text,signal)=>companion.ask(text,signal),
    transient(role,content){
      els.messages.append(renderMessage({role,content,at:timestamp()}));
      els.messages.scrollTop=els.messages.scrollHeight;
      if(role==='assistant')showAnswer(content);
    },
    stopSpeech, removeTyping: removeTypingIndicator, typing: addTypingIndicator,
    busy(value) { isThinking = value; if (!value) heardText = ""; refreshMode(); },
    fastVoice: () => preferences.voice !== "recordings" && !/^(gemini|cloud):/.test(preferences.voice),
    transcript(text) { window.XCVision?.heard?.(text); },
    heard(text) { heardText = "“" + text + "”"; refreshMode(); },
    connecting: () => startupConnection,
    history: () => messages.slice(), add: pushMessage, name: humanName,
    remember: text => memory.isStatement(text)
      ? preferences.memory === false ? "I’ll keep that in mind for this session." : "I’ll remember that."
      : "",
    localAnswer: text => memory.recall(messages, ai.provider || preferences.provider, text) || localTimeAnswer(text),
    command: (text, trusted = true) => {
      if (inTray) return "";
      if (trusted && isFlightCommand(text)) {
        // Keep the text acknowledgement, but let the game play its own
        // launch cue without invoking a chat speech provider first.
        if (!flightPending) {
          flightPending = true;
          setTimeout(() => { flightPending = false; void openFlight(); }, 0);
        }
        return "Opening flight.";
      }
      return panels.run(text);
    }, say: queueSpeech, privateReply(text){showAnswer(text);privateSpeech=true;queueSpeech(text);}, render: renderDelta,
    device: text => inTray ? null : extras?.plan(text)||(!device.pending && (companion?.plan(text)||window.XCVision?.plan(text))) || ((!device.pending && (isFlightCommand(text) || window.XCCommands.parse(text))) ? null : device.plan(text)),
    commit() { saveMessages(); renderActivity(); }, connected: () => setServiceState(),
    error(message) { lastCaption = message; window.XCVision?.reply?.(message); setServiceState(); refreshMode(); showToast(message); }
  });

  function sendMessage(text) {
    if (!text.trim()) return;
    markActivity();
    receivedAtBoot = true;
    lastCaption = "";
    if (detecting) voiceInput.cancel();
    els.messageInput.value = "";
    void turns.send(text.trim());
  }

  function updateMicControl() {
    const enabled = handsFree && !micError;
    els.micButton.classList.toggle("listening", isListening);
    window.XCVision?.micState?.({enabled, listening:isListening, detecting, noSignal,
      error:micError, starting:voiceState==="starting", stopping:protectedReply(),
      busy:isThinking, recording:recordingSample});
    els.micButton.setAttribute("aria-pressed", String(!!enabled));
    els.micButton.classList.toggle("stop-reply",protectedReply());
    els.micButton.title = protectedReply() ? "Stop reply" : enabled ? "Pause automatic listening" : "Enable automatic listening";
    els.micButton.setAttribute("aria-label", els.micButton.title);
    els.micHint.textContent = protectedReply() ? "STOP REPLY" : micError ? "MIC UNAVAILABLE · RETRY" : !handsFree ? "MIC PAUSED" :
      voiceState === "starting" ? "STARTING MICROPHONE" : detecting ? "HEARING YOU" :
      device?.searching ? "SEARCH OR SAY CANCEL" : device?.pending ? "DICTATE OR SAY CANCEL" :
      !isListening ? "RECONNECTING MIC" : noSignal ? "NO SIGNAL · CHECK MIC" :
      !ai.ready && preferences.device !== false && (window.xcAndroid || window.xcDesktop) ? "MIC ON · DEVICE COMMANDS" :
      !ai.ready ? (connectionFailed ? "RETRY IN SETTINGS" : "CONNECT AI IN SETTINGS") :
      "MIC ON";
  }

  function handleMic() {
    if (protectedReply()) { turns.interrupt(); scheduleListening(0); return; }
    toggleAutomaticListening();
  }

  function toggleAutomaticListening() {
    device.cancel();
    handsFree = micError ? true : !handsFree;
    micError = "";
    preferences.autoListen = handsFree;
    persist(PREFS_KEY, preferences);
    clearTimeout(resumeTimer);
    noSignal = false;
    if (!handsFree) voiceInput.cancel();
    else if (mayListen() && !voiceInput.active) void voiceInput.start();
    refreshMode();
  }

  function createVoiceInput() {
    return window.createXCVoiceInput({
      inputLabel: () => preferences.inputLabel || "",
      onIsolation(active){
        $("#isolation-info").textContent=active?"Device voice isolation active · Background noise reduced":"Noise reduction active · Device voice isolation unconfirmed";
      },
      onLevel(level) {
        micLevel = level;
        window.XCVision?.level?.(level);
        const gap = 100 - Math.min(8,Math.ceil(level*10))*12.5 + "%";
        if (els.micHint.style.getPropertyValue("--input-gap") !== gap)
          els.micHint.style.setProperty("--input-gap",gap);
      },
      onQuiet() { detecting = false; refreshMode(); },
      onSilentInput(value) { noSignal = value; updateMicControl(); },
      protectedReply,
      isSpeaking: () => speaking,
      onState(state) {
        voiceState = state;
        isListening = state === "listening";
        if (isListening) retryDelay = 140;
        if (state === "idle") {
          detecting = false;
          if (!micError) scheduleListening();
        }
        refreshMode();
      },
      onStart() {
        markActivity();
        window.XCVision?.heard?.("");
        detecting = true;
        lastCaption = "";
        turns.interrupt();
        refreshMode();
      },
      onAudio(audio) {
        markActivity();
        receivedAtBoot = true;
        detecting = false;
        retryDelay = 140;
        void turns.send("", audio);
      },
      onPartial(text) { els.orbCaption.textContent = text; window.XCVision?.heard?.(text); },
      onResult(text) {
        window.XCVision?.heard?.(text);
        receivedAtBoot = true;
        retryDelay = 140;
        detecting = false;
        sendMessage(text);
        scheduleListening(0);
      },
      onError(message, retryable) {
        detecting = false;
        if (retryable) retryDelay = Math.min(5000, Math.max(400, retryDelay * 2));
        else { micError = message; clearTimeout(resumeTimer); }
        if (message) { showToast(message); window.XCVision?.reply?.(message); }
        refreshMode();
      }
    });
  }

  function openView(viewName) {
    const valid = ["assistant", "activity", "settings"].includes(viewName) ? viewName : "assistant";
    const screen = viewName === "chat" ? "chat" : valid === "assistant" ? "voice" : valid;
    const previous = document.body.dataset.screen;
    panels.reset();
    document.body.dataset.screen = screen;
    view = valid;
    if (previous === "settings") {
      clearKeyFields();
      if (!speaking && (voiceService() || voiceCheck)) window.xcNeuralSpeech.stop();
      els.voiceChoice.value = preferences.voice;
      resetVoiceForm();
      updateVoiceSettings();
      if (!speaking || recordingSample) recordings.stop();
    }
    if (valid !== "assistant") device.cancel();
    else els.key.value="";
    scheduleListening(0);
    $(".content-scroll").scrollTop = 0;
    $$("[data-view]").forEach((view) => view.classList.toggle("hidden", view.dataset.view !== valid));
    $$('[data-nav]').forEach((button) => {
      const active = button.dataset.nav === (screen === "voice" ? "assistant" : screen);
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    const labels = { voice: "Assistant", chat: "Chat", activity: "Activity", settings: "Settings" };
    els.breadcrumbTitle.textContent = labels[screen];
    if (valid === "assistant") {
      els.messages.scrollTop = els.messages.scrollHeight;
      if (screen === "chat") els.messageInput.focus();
      else if (previous !== "voice") {
        const trigger = previous === "chat" ? "#chat-toggle" :
          previous === "activity" ? '[data-nav="activity"]' : "[data-go-settings]";
        $(".voice-controls " + trigger)?.focus({ preventScroll: true });
      }
      refreshMode();
    }
    if (valid === "activity") renderActivity();
    if (valid === "settings") {
      if (!els.provider.disabled && els.provider.value !== preferences.provider) {
        els.provider.value = preferences.provider;
        setServiceState();
      }
      void listInputs();
      els.callName.value = preferences.callName;
      els.voiceRate.value = preferences.rate;
      els.voiceRateValue.textContent = `${Number(preferences.rate).toFixed(2)}×`;
      els.size.value = preferences.size;
      clearKeyFields();
      void loadSavedKeys();
    }
    if (valid !== "assistant") {
      const heading = $(".view:not(.hidden) h1");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  function dismissPanel(event) {
    if(window.XCVision?.active){event.preventDefault();turns.interrupt();window.XCVision.close();return true;}
    if (flying) { event.preventDefault(); closeFlight(); return true; }
    if (notes.active) {
      event.preventDefault();
      notes.close();
      return true;
    }
    if (device.pending) {
      event.preventDefault();
      device.cancel();
      turns.interrupt();
      lastCaption = "";
      refreshMode();
      return true;
    }
    if (document.body.dataset.screen === "voice") {
      if (!panels.back()) return false;
      event.preventDefault();
      return true;
    }
    event.preventDefault();
    openView("assistant");
    return true;
  }

  function applyNameToChrome() {
    const name = humanName();
    els.accountName.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    els.userAvatar.textContent = name.slice(0, 1).toUpperCase();
    renderMessages();
    els.welcomeTitle.innerHTML = greetingForHour(new Date().getHours()) + ", " + escapeMarkup(humanName()) + '<span class="title-dot">.</span>';
    updateClock();
  }

  function greetOnOpen() {
    if (inTray || document.hidden) return;
    firstReveal = false;
    if (!receivedAtBoot) markActivity();
    const now = new Date();
    const greeting = greetingForHour(now.getHours());
    const greetingText = `${online() && ai.verified ? "Systems" : "Local systems"} are online, ${humanName()}. ${greeting}. It’s ${formatTime(now)}.`;
    els.welcomeTitle.innerHTML = `${greeting}, ${escapeMarkup(humanName())}<span class="title-dot">.</span>`;
    scheduleListening(0);
    // A question during ignition takes precedence over the spoken welcome.
    if (receivedAtBoot || detecting || isThinking || flying || shuttingDown || inTray) return;
    pushMessage("assistant", greetingText, true);
    if (!document.hidden && view === "assistant" && !detecting && !isThinking) {
      welcomeLine(greetingText);
    }
  }

  function exitApp() {
    if (window.xcDesktop?.exit) {
      window.xcDesktop.exit();
      return;
    }
    if (window.xcAndroid?.hideApp) {
      suspendAssistant();
      window.xcAndroid.hideApp();
      return;
    }
    window.close();
    window.setTimeout(() => {
      if (!document.hidden) showToast("Use your device’s Back or close control to exit XC.");
    }, 180);
  }

  function toggleFullscreen() {
    if (window.xcDesktop?.toggleFullscreen) {
      window.xcDesktop.toggleFullscreen();
      return;
    }
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => showToast("Full-screen mode isn’t available here."));
  }

  async function listInputs() {
    if (!window.xcDesktop || !navigator.mediaDevices?.enumerateDevices) return;
    const field = $("#input-choice");
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const names = new Set(list.filter(d=>d.kind==="audioinput" && d.label &&
        d.deviceId!=="default" && d.deviceId!=="communications").map(d=>d.label));
      field.replaceChildren(new Option("System default",""));
      for (const name of names) field.add(new Option(name,name));
      if (preferences.inputLabel && !names.has(preferences.inputLabel))
        field.add(new Option(preferences.inputLabel+" (unavailable, using default)", preferences.inputLabel));
      field.value = preferences.inputLabel || "";
      $("#input-settings").hidden = false;
    } catch { /* The system default remains available. */ }
  }

  function bindEvents() {
    $("#input-choice").addEventListener("change", event => {
      preferences.inputLabel = event.target.value;
      if (micError && !micError.startsWith("Allow")) micError = "";
      persist(PREFS_KEY, preferences);
    });
    navigator.mediaDevices?.addEventListener?.("devicechange", () => {
      if (view === "settings") void listInputs();
      if (!mayListen() || detecting || micError.startsWith("Allow")) return;
      micError = "";
      if (voiceInput.active) voiceInput.cancel();
      scheduleListening(150);
    });
    // Unlock Web Audio during a user gesture on platforms with autoplay restrictions.
    document.addEventListener("pointerdown", () => window.xcNeuralSpeech?.unlock(), { passive: true });
    document.addEventListener("keydown", () => window.xcNeuralSpeech?.unlock(), { passive: true });
    window.addEventListener("pagehide", flushMessages);
    document.addEventListener("xc-recording",e=>{
      recordingSample=e.detail;
      if(recordingSample){voiceInput.cancel();turns.interrupt();}
      else scheduleListening(0);
      reportTray();
    });
    document.addEventListener("visibilitychange", () => {
      if (!canTalk()) {
        flushMessages();
        device.cancel();
        clearTimeout(resumeTimer);
        if (voiceInput?.active) voiceInput.cancel();
        turns.interrupt();
      } else if (firstReveal && !inTray && !$("#startup-screen")) greetOnOpen();
      else scheduleListening(0);
    });
    $$('[data-nav]').forEach((button) => button.addEventListener("click", () => openView(button.dataset.nav)));
    $$('[data-go-settings]').forEach((button) => button.addEventListener("click", () => openView("settings")));
    $$('[data-go-assistant]').forEach((button) => button.addEventListener("click", event => {
      event.preventDefault();
      openView("assistant");
    }));
    window.addEventListener("xc-back", dismissPanel);
    $$('[data-prompt]').forEach((button) => button.addEventListener("click", () => { els.messageInput.value = button.dataset.prompt; void sendMessage(button.dataset.prompt); }));
    els.composer.addEventListener("submit", (event) => { event.preventDefault(); void sendMessage(els.messageInput.value); });
    els.micButton.addEventListener("click", handleMic);
    const memoryChoice = $("#memory-choice");
    memoryChoice.value = preferences.memory === false ? "off" : "on";
    memoryChoice.addEventListener("change", () => {
      flushMessages();
      preferences.memory = memoryChoice.value === "on";
      persist(PREFS_KEY, preferences);
      // While off, neither read saved chats nor write private-session turns.
      messages = savedMessages();
      lastCaption = "";
      renderMessages();
      renderActivity();
      showToast(preferences.memory ? "Saved conversations restored." : "Private session started. Earlier chats stay on this device.");
    });
    $("#clear-button").addEventListener("click", () => {
      turns.interrupt();
      clearTimeout(pendingSave);
      pendingSave = 0;
      messages = [];
      lastCaption = "";
      persist(CHAT_KEY, []);
      renderMessages();
      renderActivity();
      refreshMode();
      showToast("Conversation history and memory cleared from this device.");
    });
    $("#exit-button").addEventListener("click", exitApp);
    $("#fullscreen-button").addEventListener("click", toggleFullscreen);
    els.size.addEventListener("change", () => {
      preferences.size = els.size.value;
      applyScale(preferences.size);
      persist(PREFS_KEY, preferences);
    });
    motionChoice.addEventListener("change", () => {
      preferences.motionChosen = true;
      preferences.motion = document.documentElement.dataset.motion = motionChoice.value;
      persist(PREFS_KEY, preferences);
    });
    window.addEventListener("offline", () => setServiceState());
    window.addEventListener("online", () => {
      setServiceState();
      if (connectionFailed && !ai.ready && !enteredKeys() && els.provider.value === preferences.provider) void checkService();
    });
    els.provider.addEventListener("change", () => {
      slotPicker.replaceChildren();
      savedCount=selectedSlot=0;
      $("#saved-keys").hidden=true;
      clearKeyFields();
      setServiceState();
      void loadSavedKeys();
    });
    addKey.addEventListener("click",()=>appendKeyField()?.focus());
    slotPicker.addEventListener("change",()=>{cancelRemoval();refreshKeyActions();});
    keyInputs.addEventListener("input",()=>{cancelRemoval();refreshKeyActions();});
    keyInputs.addEventListener("paste",event=>{
      const text=event.clipboardData?.getData("text/plain");
      if(!text || !/[\r\n]/.test(text))return;
      event.preventDefault();
      const lines=text.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean);
      if(!lines.length)return;
      const fields=keyFields(),start=fields.indexOf(event.target);
      if(start<0 || start+lines.length+savedCount>10){
        showToast("You can save 10 keys per provider. Paste fewer lines.");
        return;
      }
      if(fields.slice(start+1,start+lines.length).some(field=>field.value.trim())){
        showToast("Clear the following entries before pasting multiple keys.");
        return;
      }
      if(lines.some(line=>line.length>els.key.maxLength)){
        showToast("One of those lines is too long. Use one key per line.");
        return;
      }
      lines.forEach((line,i)=>{(fields[start+i] || appendKeyField()).value=line;});
      cancelRemoval();
      refreshKeyActions();
    });
    els.testKey.addEventListener("click", () => checkService(enteredKeys(), true));
    els.removeKey.addEventListener("click", async () => {
      const slot=Number(slotPicker.value),provider=els.provider.value;
      if (!slot || voiceCheck || $("#speech-test").disabled) return;
      if (confirmRemoval!==slot) {
        confirmRemoval=slot;
        els.removeKey.textContent="Confirm";
        els.settingsServiceCopy.textContent="Remove "+ai.providers[provider].title+" key "+slot+"? Other keys will stay saved.";
        confirmTimer=setTimeout(()=>{cancelRemoval();setServiceState();},5000);
        return;
      }
      cancelRemoval();
      lockKeys(true);
      try {
        if (provider===ai.provider && slot===selectedSlot) turns.interrupt();
        const removedActive=await ai.forget(provider,slot);
        if (removedActive && provider==="grok" && preferences.voice==="cloud:grok") {
          preferences.voice=els.voiceChoice.value="device:default";
          resetVoiceForm();
          updateVoiceSettings();
          persist(PREFS_KEY,preferences);
        }
        connectionFailed=false;
        clearKeyFields();
        setServiceState();
        showToast(ai.providers[provider].title+" key "+slot+" removed.");
      } catch (error) { showToast(error.message); }
      finally { await loadSavedKeys(); lockKeys(false); }
    });
    els.settingsForm.addEventListener("submit", async event => {
      event.preventDefault();
      if (els.testKey.disabled || voiceCheck) return;
      const switching=slotPicker.value && Number(slotPicker.value)!==selectedSlot;
      if ((enteredKeys() || switching || els.provider.value !== preferences.provider) && !await checkService(enteredKeys(), true)) {
        els.key.focus();
        return;
      }
      const service = voiceService();
      if (service && (els.voiceChoice.value !== preferences.voice || $("#speech-key").value.trim() ||
          $("#speech-id").value.trim() !== voiceId(service)) && !await testSpeechKey()) return;
      preferences.callName = els.callName.value.trim() || "sir";
      preferences.voice = els.voiceChoice.value;
      preferences.voiceSelected = true;
      preferences.rate = Number(els.voiceRate.value) || .96;
      persist(PREFS_KEY, preferences);
      applyNameToChrome();
      updateVoiceSettings();
      els.settingsSaved.textContent = "Preferences saved";
      window.setTimeout(() => { els.settingsSaved.textContent = ""; }, 2600);
      showToast("Preferences saved.");
    });
    const interruption = $("#interrupt-mode");
    const reflectMode = () => {
      interruption.value = preferences.interrupt === true ? "interrupt" : "finish";
      $("#interrupt-help").textContent = preferences.interrupt === true
        ? "Speaking over XC stops playback. Background sounds can also interrupt."
        : "XC ignores microphone sounds until the reply ends. Tap Stop or press Escape to interrupt.";
    };
    reflectMode();
    interruption.addEventListener("change", () => {
      preferences.interrupt = interruption.value === "interrupt";
      reflectMode();
      persist(PREFS_KEY, preferences);
      refreshMode();
    });
    els.voiceRate.addEventListener("input", () => { els.voiceRateValue.textContent = Number(els.voiceRate.value).toFixed(2) + "×"; });
    $("#speech-test").addEventListener("click", testSpeechKey);
    $("#speech-remove").addEventListener("click", removeSpeechKey);
    els.voiceChoice.addEventListener("change", () => {
      resetVoiceForm();
      updateVoiceSettings();
      stopSpeech();
      if (voiceService()) return;
      preferences.voice = els.voiceChoice.value;
      if (preferences.voice !== "recordings") queueSpeech("Hello, " + humanName() + ". How can I help?");
    });
    document.addEventListener("keydown", (event) => {
      if (sharingFile() || window.XCVision?.active || !started || event.defaultPrevented || event.isComposing) return;
      if ((notes.active || flying) && event.key !== "Escape") return;
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key === "1") { event.preventDefault(); openView("assistant"); }
      if (command && event.key === "2") { event.preventDefault(); openView("activity"); }
      if (command && event.key === "3") { event.preventDefault(); openView("chat"); }
      if (command && event.key === ",") { event.preventDefault(); openView("settings"); }
      if (event.key === "Escape" && !event.repeat && protectedReply()) {
        event.preventDefault();
        turns.interrupt();
        scheduleListening(0);
      } else if (event.key === "Escape" && !event.repeat && !dismissPanel(event) && isListening) toggleAutomaticListening();
    });
    if ("speechSynthesis" in window) window.speechSynthesis.addEventListener?.("voiceschanged", populateVoices);
  }

  let flightPending = false, flying = false, shuttingDown = false, flightSession;
  function suspendAssistant() {
    clearTimeout(resumeTimer);
    device.cancel();
    turns.interrupt();
    stopSpeech();
    voiceInput.cancel();
  }
  function closeFlight() {
    flying = false;
    flightSession?.abort();
    $("#flight").hidden = true;
    $(".app-shell").inert = !!$("#startup-screen");
    document.body.classList.remove("in-flight");
    $(".flight-open").focus({preventScroll:true});
    refreshMode();
    scheduleListening(0);
  }
  async function openFlight() {
    window.XCVision?.close();
    if (flying || shuttingDown) return;
    flying = true;
    suspendAssistant();
    panels.reset();
    document.body.classList.add("in-flight");
    $(".app-shell").inert = true;
    $("#flight").hidden = false;
    $("#flight-exit").focus();
    $("#flight-boot").hidden=false;
    $("#flight-boot progress").value=0;
    $("#flight-boot small").textContent="Starting flight systems";
    $("#flight-info").textContent = "Loading flight suit…";
    $("#launch").disabled = true;
    const session = flightSession = new AbortController();
    try {
      const game = await import("./flight.js");
      if (!session.signal.aborted) await game.mount($("#flight"), session.signal,preferences.flight || {},options=>{
        preferences.flight=options;
        persist(PREFS_KEY,preferences);
      });
    } catch (error) {
      if (session.signal.aborted) return;
      console.error(error);
      $("#flight-boot").hidden=true;
      $("#flight-info").textContent = "Couldn’t start flight. Check that WebGL 2 is enabled and restart XC.";
    }
  }
  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    window.XCVision?.close();
    if (flying) closeFlight();
    suspendAssistant();
    window.XCAudio.shutdown();
    document.body.classList.add("xc-shutdown");
  }

  async function configureSignIn(){
    const set=window.xcDesktop?.signInLaunch,field=$("#start-at-login");
    if(!set)return;
    try {
      const current=await set();
      if(typeof current!=="boolean")return;
      field.checked=current;
      field.parentElement.hidden=false;
      field.addEventListener("change",async()=>{
        const expected=field.checked;
        field.disabled=true;
        try {
          field.checked=await set(expected);
          if(expected!==field.checked)showToast("Check Startup apps in Windows Settings.");
        } catch { field.checked=!expected;showToast("Couldn’t update Windows startup."); }
        finally {field.disabled=false;}
      });
    } catch {field.parentElement.hidden=true;}
  }
  function initialize() {
    companion=window.XCCompanion.init({load,persist,notify:showToast,
      context:()=>flying?'Flight':window.XCVision?.active?'Vision':sharingFile()?'Nearby':document.body.dataset.screen||view,
      deviceEnabled:()=>preferences.device!==false,
      privateSay(text){if(!inTray&&!flying&&!detecting&&!speaking&&!isThinking&&!recordingSample){
        privateSpeech=true;queueSpeech(text);
      }}});
    extras=window.XCIntegrations.init({notify:showToast,enabled:()=>preferences.device!==false,
      reset:()=>{turns.interrupt();device?.cancel();},offline:()=>companion.offline()});
    $('#x-local').addEventListener('change',()=>{turns.interrupt();lastCaption='';renderMessages();refreshMode();});
    window.XCVision?.init({ask:sendMessage,say:text=>{privateSpeech=true;queueSpeech(text);},
      record:()=>companion.record('vision'),
      mic:handleMic, resumeMic:()=>{updateMicControl();scheduleListening(0);},
      stopReply:()=>turns.interrupt()});
    void configureSignIn();
    document.body.classList.toggle("in-tray",inTray);
    const soundChoice = $("#reactor-sound");
    soundChoice.value = preferences.reactorSound;
    window.createXCReactor(els.orbStage, soundChoice, value => {
      preferences.reactorSound = value;
      persist(PREFS_KEY, preferences);
    }, preferences.mix, value => {
      preferences.mix = value;
      persist(PREFS_KEY, preferences);
    });
    window.addEventListener("xc-silence", () => { stopSpeech(); refreshMode(); });
    window.xcDesktop?.onShutdown?.(shutdown);
    if (window.xcDesktop?.onTray || window.xcAndroid?.hideApp) {
      const hide = $("#exit-button");
      hide.title = window.xcAndroid ? "Move XC to the background" : "Hide XC in the tray";
      hide.setAttribute("aria-label", hide.title);
      hide.querySelector("span").textContent = "Hide";
    }
    if (window.xcDesktop?.onTray) {
      const setTray = ({hidden,listen}) => {
        inTray = hidden;
        trayVoice = hidden && listen;
        document.body.classList.toggle("in-tray",hidden);
        document.body.classList.toggle("tray-voice",trayVoice);
        if (!voiceInput) return;
        if (hidden) {
          flushMessages();
          if (flying) closeFlight();
          window.XCVision?.close();
          device.cancel();
          if(!trayVoice){clearTimeout(resumeTimer);voiceInput.cancel();}
          reportTray();
        }
        window.XCAudio.update();
        if (!hidden && firstReveal && !$("#startup-screen")) greetOnOpen();
        scheduleListening(0);
      };
      setTray({hidden:inTray,listen:false});
      window.xcDesktop.onTray(setTray);
    }
    window.addEventListener("xc-back", event => {
      if (!flying && !notes.active && !device.pending && document.body.dataset.screen === "voice" &&
          !document.body.matches(".has-chat,.has-clock") && window.xcAndroid) {
        event.preventDefault();
        exitApp();
      }
    }, {capture:true});
    $(".flight-open").addEventListener("click", openFlight);
    $("#flight-exit").addEventListener("click", closeFlight);
    panels = window.XCCommands.install({ openView, formatTime });
    notes = window.createXCNotes(() => scheduleListening(0));
    const controls = $("#device-enabled");
    controls.value = preferences.device === false ? "off" : "on";
    controls.addEventListener("change", () => {
      preferences.device = controls.value === "on";
      device.cancel();
      persist(PREFS_KEY, preferences);
      updateMicControl();
    });
    device = window.XCDevice.create({
      enabled: () => preferences.device !== false,
      preferences: () => openView("settings"),
      expired(action) {
        lastCaption = action==="search" ? "Search cancelled." : "Note cancelled. Say “Take a note” to start again.";
        refreshMode();
      },
      editor(text) {
        notes.open(text);
        clearTimeout(resumeTimer);
        voiceInput.cancel();
      }
    });
    if (window.xcDesktop || window.xcAndroid) {
      $("#device-help").textContent = "Try “Go to Settings”, “Open Notes and type buy milk”, “Open Google” or “Search YouTube for guitar lessons”. Say “Take a note” to dictate next. “Open XC settings” brings you here. " +
        (window.xcDesktop ? "Notes are saved in Documents → XC Notes." : "If no notes app accepts text, save it in XC Notes. Say “Show saved notes” to reopen it.");
    }
    recordings = window.createXCRecordings({ root: $("#recording-settings"), load, persist, showToast });
    els.provider.value = preferences.provider;
    els.callName.value = preferences.callName;
    els.voiceRate.value = preferences.rate;
    els.voiceRateValue.textContent = `${Number(preferences.rate).toFixed(2)}×`;
    els.size.value = preferences.size;
    voiceInput = createVoiceInput();
    if (preferences.voice === "device:default") {
      if (window.xcAndroid) window.xcAndroid.prepareSpeech?.();
    }
    updateMicControl();
    populateVoices();
    resetVoiceForm();
    window.XCHud.start(els.orbStage, mode => {
      if (mode !== "speaking") return micLevel;
      if (!deviceOutput) return Math.max(recordings.level || 0, window.xcNeuralSpeech.level || 0);
      // Device voices provide word timing instead of PCM samples.
      const now = performance.now();
      const pulse = .95 * Math.exp(-(now - lastWord) / 100);
      const t = now / 1000 * (Number(preferences.rate) || 1);
      return Math.max(pulse, .32 + .21 * Math.sin(t * 19) + .1 * Math.sin(t * 11));
    }, () => voiceInput.spectrum);
    updateClock();
    window.setInterval(updateClock, 15_000);
    const cards=new Map([
      [els.voiceChoice.closest(".settings-card"),"voice"],
      [els.provider.closest(".settings-card"),"connection"],
      [els.callName.closest(".settings-card"),"personal"],
      [$("#xc-integrations"),"devices"],
      [$("#memory-choice").closest(".settings-card"),"privacy"]
    ]);
    els.settingsForm.prepend(els.voiceChoice.closest(".settings-card"));
    const filters=$$(".settings-filter button");
    for(const button of filters)button.addEventListener("click",()=>{
      const active=button.dataset.category;
      for(const item of filters)item.setAttribute("aria-pressed",String(item===button));
      els.settingsForm.classList.toggle("filtered",active!=="all");
      for(const card of $$("#settings-form > .settings-card"))
        card.classList.toggle("filtered-out",active!=="all" && active!==(cards.get(card)||"devices"));
    });
    els.settingsForm.addEventListener("invalid",()=>filters[0].click(),true);
    bindEvents();
    applyNameToChrome();
    renderMessages();
    setServiceState();
    startupConnection = checkService().finally(() => {
      startupConnection = null;
      if (!inTray && handsFree && (!ai.ready || ["anthropic","grok"].includes(ai.provider))) window.xcDesktop?.prepareTranscription?.();
    });
    // The visual boot sequence never blocks microphone activation.
    started = true;
    scheduleListening(0);
    const startup = $("#startup-screen");
    if (startup) {
      window.setTimeout(() => {
        if (receivedAtBoot || detecting || speaking || isThinking || inTray || document.hidden || flying) return;
        welcomeLine("Welcome back, " + humanName() + ". System initialization is underway.");
      }, 900);
      window.setTimeout(() => startup.classList.add("is-leaving"), 9650);
      window.setTimeout(() => { startup.remove(); $(".app-shell")?.removeAttribute("inert"); greetOnOpen(); }, 10000);
    } else { $(".app-shell")?.removeAttribute("inert"); greetOnOpen(); }
  }

  initialize();
})();



