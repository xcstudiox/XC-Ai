(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const PREFS_KEY = "xec.preferences.v1";
  const CHAT_KEY = "xec.conversation.v1";
  const defaultPrefs = { callName: "boss", voice: "device:default", rate: 1, size: "large", motion: "full", reactorSound:"quiet" };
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
  let voiceInput = null;
  let speechQueue = [];
  let speaking = false;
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
    return preferences.callName.trim() || "boss";
  }

  function greetingForHour(hour) {
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    if (hour >= 17 && hour < 22) return "Good evening";
    return "Hello";
  }

  function formatTime(date = new Date()) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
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
    return Number.isNaN(date.getTime()) ? formatTime() : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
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

  function setMode(mode) {
    els.orbStage.dataset.mode = mode;
    const states = {
      idle: ["STANDING BY", "Ready when you are"],
      listening: ["LISTENING", "I’m listening"],
      thinking: ["THINKING", heardText || "Processing your question…"],
      speaking: ["SPEAKING", spokenPhrase || (isListening ? "Speak to interrupt" : "Speaking")]
    };
    const [status, caption] = states[mode] || states.idle;
    if (els.voiceStatus.textContent !== status) els.voiceStatus.textContent = status;
    els.orbCaption.textContent = mode === "idle" && lastCaption ? lastCaption : caption;
  }

  function showToast(text) {
    window.XCAudio?.event("notify");
    els.toast.textContent = text;
    els.toast.classList.add("visible");
    clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => els.toast.classList.remove("visible"), 3100);
  }

  function setServiceState(detail = "") {
    const selected = els.provider.value;
    const { title, variable } = ai.providers[selected];
    const active = ai.provider === selected;
    els.serviceDot.className = "status-dot " + (ai.ready ? "online" : "offline");
    els.settingsServiceDot.className = "status-dot " + (active ? "online" : "offline");
    els.serviceState.textContent = ai.ready ? ai.title + " ready" : "Connect AI";
    els.serviceCaption.textContent = ai.ready ? "Connected" : "Open Settings";
    els.settingsServiceCopy.textContent = detail || (active ? "Connected to " + ai.model :
      ai.ready ? ai.title + " is active. Test a key to switch." : "Enter your key to connect.");
    $("#api-key-label").textContent = variable;
    $("#api-key-help").textContent = (selected === "anthropic" ? "CLAUDE_API_KEY also works. " : "") +
      "Paste your " + title + " key, or leave blank to use a saved one. The test sends a short request.";
    els.key.name = variable;
    els.key.placeholder = active ? "Replace key" : "Paste your key";
    els.removeKey.hidden = !ai.persistent && !active;
    $("#setup-link").hidden = ai.ready;
    updateMicControl();
  }

  async function checkService(value = "", test = false) {
    if (els.testKey.disabled) return false;
    const provider = els.provider.value;
    els.testKey.disabled = els.removeKey.disabled = els.provider.disabled = els.key.disabled = true;
    els.settingsServiceCopy.textContent = "Checking " + ai.providers[provider].title + "…";
    try {
      const models = await ai.connect(value, test, provider);
      if (!models) {
        setServiceState(test ? "No saved key. Paste your key first." : "");
        return false;
      }
      connectionFailed = false;
      preferences.provider = provider;
      if (test) persist(PREFS_KEY, preferences);
      els.key.value = "";
      setServiceState(test ? "Test reply received · " + models.chat + (ai.persistent ? "" : " · This session only") : "");
      if (micError.startsWith("Device recognition")) micError = "";
      if (window.xcAndroid && voiceInput.active && !detecting) voiceInput.cancel();
      populateVoices();
      if (started && view === "assistant" && !voiceInput.active) scheduleListening(0);
      return true;
    } catch (error) {
      connectionFailed = !ai.ready && !test;
      const message = error.name === "TimeoutError" ? "Connection timed out. Try again." : error.message;
      setServiceState(message + (ai.ready ? " " + ai.title + " is still active." : ""));
      els.settingsServiceDot.className = "status-dot offline";
      return false;
    } finally {
      els.testKey.disabled = els.removeKey.disabled = els.provider.disabled = els.key.disabled = false;
    }
  }

  function getAvailableVoices() {
    if (!("speechSynthesis" in window)) return [];
    return window.speechSynthesis.getVoices();
  }

  function updateVoiceSettings() {
    const recorded = els.voiceChoice.value === "recordings";
    $("#recording-settings").hidden = !recorded && els.voiceChoice.value !== "device:default";
    els.voiceRate.hidden = recorded;
    $(".slider-row").hidden = recorded;
    $("#voice-help").textContent = recorded
      ? "Only your recordings play. Other answers appear on the orb and in Chat."
      : els.voiceChoice.value === "device:default"
        ? "XC plays your matching recordings first and speaks new answers with the device’s built-in synthesizer."
        : "Synthesized speech. Gemini voices use the network and may take longer.";
  }

  function populateVoices() {
    const voices = window.xcAndroid ? [] : getAvailableVoices();
    els.voiceChoice.replaceChildren(
      new Option("Fast device voice · Synthesized", "device:default"),
      new Option("My recordings only", "recordings")
    );
    if ((ai.provider || preferences.provider) === "gemini") {
      els.voiceChoice.add(new Option("Gemini · Charon (AI)", "gemini:Charon"));
      els.voiceChoice.add(new Option("Gemini · Kore (AI)", "gemini:Kore"));
    }
    for (const voice of voices) els.voiceChoice.add(new Option(voice.name + " · " + voice.lang + " (synthesized)", voice.voiceURI));
    if (![...els.voiceChoice.options].some(option => option.value === preferences.voice)) preferences.voice = "device:default";
    els.voiceChoice.value = preferences.voice;
    updateVoiceSettings();
  }

  function stopSpeech() {
    speechGeneration++;
    deviceOutput = false;
    lastWord = -Infinity;
    recordings?.stop();
    speechQueue = [];
    speaking = false;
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
    setMode(detecting ? "listening" : speaking ? "speaking" : isThinking ? "thinking" : "idle");
    updateMicControl();
  }

  function nextSpeech() {
    if (speaking) return;
    if (!speechQueue.length || detecting || document.hidden) { refreshMode(); return; }
    const text = speechQueue.shift();
    const generation = speechGeneration;
    window.XCAudio?.event("speak");
    speaking = true;
    spokenPhrase = text === "@greeting" ? "" : text;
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
    if (preferences.voice === "recordings" || (preferences.voice === "device:default" && recordings.has(text))) {
      if (!recordings.play(text, done)) done();
      return;
    }
    const voice = /^gemini:(Charon|Kore)$/.exec(preferences.voice)?.[1];
    const fallback = () => {
      if (generation !== speechGeneration) return;
      if (voice && ai.ready && Date.now() - lastVoiceWarning > 60000) {
        lastVoiceWarning = Date.now();
        showToast("Gemini speech unavailable. Using your device voice.");
      }
      speakWithDevice(text, done);
    };
    if (voice && ai.hasSpeech) {
      window.xcNeuralSpeech.play(text, voice, Number(preferences.rate) || .96)
        .then(played => played ? done() : fallback(), fallback);
    } else fallback();
  }

  function mayListen() {
    return started && handsFree && !document.hidden && view === "assistant" && !notes?.active && !flying && !shuttingDown;
  }

  function scheduleListening(delay = retryDelay) {
    clearTimeout(resumeTimer);
    if (!mayListen() || micError || voiceInput.active) return;
    resumeTimer = window.setTimeout(() => {
      if (mayListen() && !micError && !voiceInput.active) void voiceInput.start();
    }, delay);
  }

  function speakWithDevice(text, done) {
    deviceOutput = true;
    const generation = speechGeneration;
    if (window.xcAndroid?.speak) {
      window.__xcNativeSpeechDone = done;
      window.xcAndroid.speak(text, Number(preferences.rate) || 0.96, window.XCAudio.voiceVolume);
      return;
    }
    const nativeVoice = () => {
      if (generation !== speechGeneration) return;
      if (!window.xcDesktop?.speak) { done(); return; }
      window.xcDesktop.speak(text, Number(preferences.rate) || 0.96, window.XCAudio.voiceVolume).then(ok => {
        if (!ok && generation === speechGeneration) showToast("Voice playback failed. Your answer is in Chat.");
        done();
      }, done);
    };
    if (window.xcDesktop?.speak && !getAvailableVoices().length) {
      nativeVoice();
      return;
    }
    if (!("speechSynthesis" in window)) { done(); return; }
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = getAvailableVoices();
    const selected = voices.find(v => v.voiceURI === preferences.voice) || voices
      .filter(v => v.lang?.toLowerCase().startsWith((navigator.language || "en").slice(0, 2).toLowerCase()))
      .sort((a, b) => voiceScore(b) - voiceScore(a))[0];
    if (selected) utterance.voice = selected;
    utterance.rate = Number(preferences.rate) || 0.96;
    utterance.pitch = 1;
    utterance.volume = window.XCAudio.voiceVolume;
    utterance.onboundary = () => { if (generation === speechGeneration) lastWord = performance.now(); };
    let began = false, ended = false;
    const timer = window.setTimeout(() => {
      if (ended || began || generation !== speechGeneration) return;
      ended = true;
      window.speechSynthesis.cancel();
      nativeVoice();
    }, 1300);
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
      else nativeVoice();
    };
    try { window.speechSynthesis.speak(utterance); } catch { utterance.onerror(); }
  }

  function queueSpeech(text) {
    if (!window.XCAudio?.voiceVolume || flying || shuttingDown) return;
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
    let chunk = "";
    for (const word of clean.split(/\s+/)) {
      if (chunk && chunk.length + word.length > 260) { speechQueue.push(chunk); chunk = ""; }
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
      done?.();
    }
  });

  function showAnswer(text) {
    lastCaption = text;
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
    stopSpeech, removeTyping: removeTypingIndicator, typing: addTypingIndicator,
    busy(value) { isThinking = value; if (!value) heardText = ""; refreshMode(); },
    fastVoice: () => preferences.voice !== "recordings" && !preferences.voice.startsWith("gemini:"),
    heard(text) { heardText = "“" + text + "”"; refreshMode(); },
    connecting: () => startupConnection,
    history: () => messages.slice(), add: pushMessage, name: humanName,
    remember: text => memory.isStatement(text)
      ? preferences.memory === false ? "I’ll keep that in mind for this session." : "I’ll remember that."
      : "",
    localAnswer: text => memory.recall(messages, ai.provider || preferences.provider, text) || localTimeAnswer(text),
    command: (text, trusted = true) => {
      if (trusted && isFlightCommand(text)) {
        setTimeout(openFlight,0);
        return "Opening flight.";
      }
      return panels.run(text);
    }, say: queueSpeech, render: renderDelta,
    device: text => !device.pending && (isFlightCommand(text) || window.XCCommands.parse(text)) ? null : device.plan(text),
    commit() { saveMessages(); renderActivity(); }, connected: () => setServiceState(),
    error(message) { lastCaption = message; refreshMode(); showToast(message); }
  });

  function sendMessage(text) {
    if (!text.trim()) return;
    lastCaption = "";
    if (detecting) voiceInput.cancel();
    els.messageInput.value = "";
    void turns.send(text.trim());
  }

  function updateMicControl() {
    const enabled = handsFree && !micError;
    els.micButton.classList.toggle("listening", isListening);
    els.micButton.setAttribute("aria-pressed", String(!!enabled));
    els.micButton.title = enabled ? "Pause automatic listening" : "Enable automatic listening";
    els.micButton.setAttribute("aria-label", els.micButton.title);
    els.micHint.textContent = micError ? "MIC UNAVAILABLE · RETRY" : !handsFree ? "MIC PAUSED" :
      voiceState === "starting" ? "STARTING MICROPHONE" : detecting ? "HEARING YOU" :
      device?.searching ? "SEARCH OR SAY CANCEL" : device?.pending ? "DICTATE OR SAY CANCEL" :
      !isListening ? "RECONNECTING MIC" : noSignal ? "NO SIGNAL · CHECK MIC" :
      !ai.ready && preferences.device !== false && (window.xcAndroid || window.xcDesktop) ? "MIC ON · DEVICE COMMANDS" :
      !ai.ready ? (connectionFailed ? "RETRY IN SETTINGS" : "CONNECT AI IN SETTINGS") :
      "MIC ON";
  }

  function toggleAutomaticListening() {
    device.cancel();
    handsFree = micError ? true : !handsFree;
    micError = "";
    preferences.autoListen = handsFree;
    persist(PREFS_KEY, preferences);
    clearTimeout(resumeTimer);
    if (!handsFree) voiceInput.cancel();
    else scheduleListening(0);
    refreshMode();
  }

  function createVoiceInput() {
    return window.createXCVoiceInput({
      inputLabel: () => preferences.inputLabel || "",
      onLevel(level) {
        micLevel = level;
        const gap = 100 - Math.min(8,Math.ceil(level*10))*12.5 + "%";
        if (els.micHint.style.getPropertyValue("--input-gap") !== gap)
          els.micHint.style.setProperty("--input-gap",gap);
      },
      onQuiet() { detecting = false; refreshMode(); },
      onSilentInput(value) { noSignal = value; updateMicControl(); },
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
        detecting = true;
        lastCaption = "";
        turns.interrupt();
        refreshMode();
      },
      onAudio(audio) {
        receivedAtBoot = true;
        detecting = false;
        retryDelay = 140;
        void turns.send("", audio);
      },
      onPartial(text) { els.orbCaption.textContent = text; },
      onResult(text) {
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
        if (message) showToast(message);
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
    if (previous === "settings") { els.key.value = ""; recordings.stop(); }
    if (valid !== "assistant") {
      device.cancel();
      lastCaption = "";
      clearTimeout(resumeTimer);
      voiceInput.cancel();
      turns.interrupt();
    } else {
      els.key.value = "";
      scheduleListening(0);
    }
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
      els.key.value = "";
    }
    if (valid !== "assistant") {
      const heading = $(".view:not(.hidden) h1");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  function dismissPanel(event) {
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
    const now = new Date();
    const greeting = greetingForHour(now.getHours());
    const greetingText = `${greeting}, ${humanName()}. It’s ${formatTime(now)}. How can I help?`;
    els.welcomeTitle.innerHTML = `${greeting}, ${escapeMarkup(humanName())}<span class="title-dot">.</span>`;
    scheduleListening(0);
    // A question during ignition takes precedence over the spoken welcome.
    if (receivedAtBoot || detecting || isThinking || speaking || flying || shuttingDown) return;
    pushMessage("assistant", greetingText, true);
    if (!document.hidden && view === "assistant" && !detecting && !isThinking) {
      const useClip = preferences.voice === "recordings" ||
        (preferences.voice === "device:default" && recordings.has("@greeting"));
      speak(useClip ? "@greeting" : greetingText);
    }
  }

  function exitApp() {
    if (window.xcDesktop?.exit) {
      window.xcDesktop.exit();
      return;
    }
    if (window.xcAndroid?.exitApp) {
      shutdown();
      setTimeout(() => window.xcAndroid.exitApp(), 970);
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
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        flushMessages();
        device.cancel();
        clearTimeout(resumeTimer);
        if (voiceInput?.active) voiceInput.cancel();
        turns.interrupt();
      } else scheduleListening(0);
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
    els.micButton.addEventListener("click", toggleAutomaticListening);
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
    window.addEventListener("online", () => {
      if (connectionFailed && !ai.ready && !els.key.value && els.provider.value === preferences.provider) void checkService();
    });
    els.provider.addEventListener("change", () => {
      els.key.value = "";
      setServiceState();
    });
    els.testKey.addEventListener("click", () => checkService(els.key.value.trim(), true));
    els.removeKey.addEventListener("click", async () => {
      try {
        turns.interrupt();
        await ai.forget(els.provider.value);
        connectionFailed = false;
        els.key.value = "";
        setServiceState();
        showToast(ai.providers[els.provider.value].title + " key removed.");
      } catch (error) { showToast(error.message); }
    });
    els.settingsForm.addEventListener("submit", async event => {
      event.preventDefault();
      if (els.testKey.disabled) return;
      if ((els.key.value.trim() || els.provider.value !== preferences.provider) && !await checkService(els.key.value.trim(), true)) {
        els.key.focus();
        return;
      }
      preferences.callName = els.callName.value.trim() || "boss";
      preferences.voice = els.voiceChoice.value;
      preferences.voiceSelected = true;
      preferences.rate = Number(els.voiceRate.value) || .96;
      persist(PREFS_KEY, preferences);
      applyNameToChrome();
      els.settingsSaved.textContent = "Preferences saved";
      window.setTimeout(() => { els.settingsSaved.textContent = ""; }, 2600);
      showToast("Preferences saved.");
    });
    els.voiceRate.addEventListener("input", () => { els.voiceRateValue.textContent = Number(els.voiceRate.value).toFixed(2) + "×"; });
    els.voiceChoice.addEventListener("change", () => {
      preferences.voice = els.voiceChoice.value;
      updateVoiceSettings();
      stopSpeech();
      if (preferences.voice !== "recordings") queueSpeech("Hello, " + humanName() + ". How can I help?");
    });
    document.addEventListener("keydown", (event) => {
      if (!started || event.defaultPrevented || event.isComposing) return;
      if ((notes.active || flying) && event.key !== "Escape") return;
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key === "1") { event.preventDefault(); openView("assistant"); }
      if (command && event.key === "2") { event.preventDefault(); openView("activity"); }
      if (command && event.key === "3") { event.preventDefault(); openView("chat"); }
      if (command && event.key === ",") { event.preventDefault(); openView("settings"); }
      if (event.key === "Escape" && !event.repeat && !dismissPanel(event) && isListening) toggleAutomaticListening();
    });
    if ("speechSynthesis" in window) window.speechSynthesis.addEventListener?.("voiceschanged", populateVoices);
  }

  let flying = false, shuttingDown = false, flightSession;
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
    if (flying || shuttingDown) return;
    flying = true;
    suspendAssistant();
    panels.reset();
    document.body.classList.add("in-flight");
    $(".app-shell").inert = true;
    $("#flight").hidden = false;
    $("#flight-exit").focus();
    $("#flight-info").textContent = "Loading flight suit…";
    $("#launch").disabled = true;
    const session = flightSession = new AbortController();
    try {
      const game = await import("./flight.js");
      if (!session.signal.aborted) await game.mount($("#flight"), session.signal);
    } catch (error) {
      if (session.signal.aborted) return;
      console.error(error);
      $("#flight-info").textContent = "Couldn’t start flight. Check that WebGL 2 is enabled and restart XC.";
    }
  }
  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    if (flying) closeFlight();
    suspendAssistant();
    window.XCAudio.shutdown();
    document.body.classList.add("xc-shutdown");
  }

  function initialize() {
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
      else if (!getAvailableVoices().length) window.xcDesktop?.prepareSpeech?.();
    }
    updateMicControl();
    populateVoices();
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
    bindEvents();
    applyNameToChrome();
    renderMessages();
    setServiceState();
    startupConnection = checkService().finally(() => {
      startupConnection = null;
      if (handsFree && (!ai.ready || ai.provider === "anthropic")) window.xcDesktop?.prepareTranscription?.();
    });
    // The visual boot sequence never blocks microphone activation.
    started = true;
    scheduleListening(0);
    const startup = $("#startup-screen");
    if (startup) {
      window.setTimeout(() => startup.classList.add("is-leaving"), 6650);
      window.setTimeout(() => { startup.remove(); $(".app-shell")?.removeAttribute("inert"); greetOnOpen(); }, 7000);
    } else { $(".app-shell")?.removeAttribute("inert"); greetOnOpen(); }
  }

  initialize();
})();



