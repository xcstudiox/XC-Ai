// Clips stay on this device. Only a supplied recording can be played here.
window.createXCRecordings = function ({ root, load, persist, showToast }) {
  const key = "xc.recordings.v1";
  const limit = 1_800_000;
  const greeting = "@greeting";
  const normalize = text => String(text ?? "").trim().toLowerCase().replace(/[\s\p{P}]+$/u, "");
  const saved = load(key, []);
  let clips = Array.isArray(saved) ? saved.filter(clip =>
    typeof clip?.text === "string" && normalize(clip.text) &&
    typeof clip.data === "string" && clip.data && /^audio\//.test(clip.type)
  ) : [];
  const find = text => clips.find(clip => normalize(clip.text) === normalize(text));
  let current = null, capture = null, pendingClip = null;

  let context;
  function output() { return context ||= window.XCAudio?.context || new AudioContext(); }

  function stop() {
    if (capture) stopCapture(false);
    if (!current) return;
    const { source, button } = current;
    current = null;
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    if (button) button.textContent = "Preview";
  }

  function play(text, done, button) {
    const clip = find(text);
    if (!clip) return false;
    stop();
    const session = current = {clip, button};
    function finish(failed) {
      if (current !== session) return;
      stop();
      if (failed) showToast("This recording couldn’t play. Try a different audio file.");
      done?.();
    }
    async function start() {
      const bytes = Uint8Array.from(atob(clip.data), c => c.charCodeAt(0));
      if (button) button.textContent = "Stop";
      const ctx = output();
      const [,buffer] = await Promise.all([ctx.resume(), ctx.decodeAudioData(bytes.buffer)]);
      if (session !== current) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(window.XCAudio?.voiceBus || ctx.destination);
      session.meter = window.createXCPlaybackMeter?.(ctx, source);
      source.onended = () => finish(false);
      source.start();
      session.source = source;
    }
    start().catch(() => finish(true));
    return true;
  }

  // Let the device verify the selected clip without starting playback.
  async function readClip(file) {
    if (!file.size || !file.type.startsWith("audio/")) throw new Error("Choose an audio file.");
    if (4 * Math.ceil(file.size / 3) > limit) throw new Error("Choose a recording smaller than 1.35 MB.");
    try {
      await output().decodeAudioData(await file.arrayBuffer());
    } catch {
      throw new Error("This file won’t play on this device. Try MP3 or WAV.");
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reader.onabort = () => reject(new Error("Couldn’t read that file. Select it again."));
      reader.readAsDataURL(file);
    });
  }

  root.innerHTML = `
    <div class="about-rule"></div>
    <h3>Voice recordings</h3>
    <p class="field-help">Record a greeting or phrase, or choose a short audio file. XC stores it on this device.</p>
    <label class="field-label size-label" for="recording-kind">Play for</label>
    <select id="recording-kind" class="settings-input">
      <option value="greeting">Startup greeting</option>
      <option value="phrase">Spoken phrase</option>
    </select>
    <div id="recording-phrase-field" hidden>
      <label class="field-label size-label" for="recording-phrase">Exact words in the recording</label>
      <input class="settings-input" type="text" id="recording-phrase" autocomplete="off" placeholder="How can I help?">
    </div>
    <div class="key-actions"><button type="button" class="outline-button" id="recording-capture">Record my voice</button></div>
    <p class="field-help" id="recording-status" role="status"></p>
    <label class="field-label size-label" for="recording-file">Or choose an audio file</label>
    <input id="recording-file" type="file" accept="audio/*" class="settings-input" style="padding:.5rem">
    <p class="field-help" id="recording-space"></p>
    <div class="key-actions"><button type="button" class="save-button" id="recording-save">Add recording</button></div>
    <div id="recording-list" role="list" aria-label="Saved recordings"></div>`;
  const get = id => root.querySelector("#recording-" + id);
  const kind = get("kind"), phrase = get("phrase"), file = get("file");
  const save = get("save"), list = get("list");
  const record = get("capture"), status = get("status");
  record.hidden = !(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
  const target = () => kind.value === "greeting" ? greeting : phrase.value.trim();

  function stopCapture(keep) {
    const session = capture;
    if (!session) return;
    capture = null;
    document.dispatchEvent(new CustomEvent('xc-recording',{detail:false}));
    clearTimeout(session.timer);
    session.keep = keep;
    if (session.recorder?.state === "recording") session.recorder.stop();
    session.stream?.getTracks().forEach(track => track.stop());
    record.textContent = "Record my voice";
    save.disabled = file.disabled = false;
    status.textContent = "";
  }
  record.addEventListener("click", async () => {
    if (capture) return stopCapture(true);
    stop();
    // Cancel any previous playback before publishing this new capture session.
    document.dispatchEvent(new CustomEvent('xc-recording',{detail:true}));
    const session = capture = {};
    save.disabled = file.disabled = true;
    status.textContent = "Starting microphone…";
    record.textContent = "Cancel";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (capture !== session) { stream.getTracks().forEach(t => t.stop()); return; }
      session.stream = stream;
      const options = {audioBitsPerSecond: 64000};
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) options.mimeType = "audio/webm;codecs=opus";
      const recorder = session.recorder = new MediaRecorder(stream, options);
      const parts = [];
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onstop = () => {
        if (capture === session) stopCapture(false);
        if (!session.keep || !parts.length || capture) return;
        pendingClip = new Blob(parts, {type: recorder.mimeType || parts[0].type});
        file.value = "";
        status.textContent = "Recording ready. Save it below.";
      };
      recorder.onerror = () => { if (capture === session) stopCapture(false); };
      recorder.start();
      pendingClip = null;
      record.textContent = "Stop recording";
      status.textContent = "Recording locally · 30 seconds maximum";
      session.timer = setTimeout(() => { if (capture === session) stopCapture(true); }, 30000);
    } catch {
      if (capture === session) {
        stopCapture(false);
        showToast("Check microphone access or choose an audio file.");
      }
    }
  });
  file.addEventListener("change", () => { pendingClip = null; status.textContent = ""; });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if(window.xcDesktop)stopCapture(false);else stop(); } });

  function updateFields() {
    get("phrase-field").hidden = kind.value === "greeting";
    save.textContent = find(target()) ? "Replace recording" : "Add recording";
  }

  function refresh() {
    updateFields();
    const free = Math.floor((limit - JSON.stringify(clips).length) * .75 / 1000);
    get("space").textContent = "About " + Math.max(0, free) + " KB available for recordings on this device.";
    list.replaceChildren();
    for (const clip of clips) {
      const row = document.createElement("div");
      row.setAttribute("role", "listitem");
      row.innerHTML = `
        <div class="about-rule"></div>
        <strong style="overflow-wrap:anywhere"></strong>
        <div class="key-actions">
          <button type="button" class="outline-button">Preview</button>
          <button type="button" class="clear-button">Remove</button>
        </div>`;
      const title = clip.text === greeting ? "Startup greeting" : clip.text;
      row.querySelector("strong").textContent = title;
      const [preview, remove] = row.querySelectorAll("button");
      if (current?.button && current.clip === clip) {
        current.button = preview;
        preview.textContent = "Stop";
      }
      preview.addEventListener("click", () => {
        if (current?.button === preview) stop();
        else play(clip.text, null, preview);
      });
      remove.setAttribute("aria-label", "Remove recording for " + title);
      remove.addEventListener("click", () => {
        if (current?.clip === clip) stop();
        clips = clips.filter(item => item !== clip);
        persist(key, clips);
        refresh();
        save.focus();
        showToast("Recording removed.");
      });
      list.append(row);
    }
  }

  kind.addEventListener("change", updateFields);
  phrase.addEventListener("input", updateFields);
  phrase.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    save.click();
  });
  save.addEventListener("click", async () => {
    const text = target();
    if (!normalize(text) || (kind.value === "phrase" && normalize(text) === greeting)) {
      phrase.focus();
      return showToast("Enter the words spoken in this clip.");
    }
    const selected = pendingClip || file.files[0];
    if (!selected) return showToast("Record your voice or choose an audio file first.");
    save.disabled = file.disabled = kind.disabled = phrase.disabled = record.disabled = true;
    try {
      const data = await readClip(selected);
      const old = find(text);
      const next = clips.filter(clip => clip !== old);
      next.push({ text, type: selected.type, data });
      if (JSON.stringify(next).length > limit) {
        return showToast("There’s too little space. Select a smaller file or remove a recording.");
      }
      if (old && current?.clip === old) stop();
      persist(key, next);
      clips = next;
      pendingClip = null;
      status.textContent = "";
      file.value = phrase.value = "";
      refresh();
      showToast(old ? "Recording replaced." : "Recording added.");
    } catch (error) {
      showToast(error.message || "Couldn’t add this recording.");
    } finally {
      save.disabled = file.disabled = kind.disabled = phrase.disabled = record.disabled = false;
    }
  });
  window.addEventListener("pagehide", stop);
  refresh();
  return { has: text => !!find(text), play, stop, refresh, get level() { return current?.meter?.() ?? 0; } };
};
