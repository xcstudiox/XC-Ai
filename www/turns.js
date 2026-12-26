// Each spoken or typed turn owns its network stream. Late data from a cancelled turn is ignored.
window.createXCTurns = function (ui) {
  let current = null;
  function interrupt() {
    const old = current;
    current = null;
    old?.abort();
    ui.stopSpeech();
    ui.removeTyping();
    ui.busy(false);
    if (old) ui.commit();
  }
  function device(text) {
    const task = ui.device?.(text);
    if (!task) return null;
    const old = current;
    const turn = current = new AbortController();
    old?.abort();
    ui.removeTyping();
    ui.add("user", task.label, true);
    ui.busy(true);
    return (async () => {
      try {
        const result = await task.execute(turn.signal);
        if (current !== turn || !result) return;
        ui.add("assistant", result, true);
        ui.say(result);
      } catch {
        if (current === turn) ui.error("XC couldn’t open that on this device.");
      } finally {
        if (current === turn) {
          current = null;
          ui.busy(false);
          ui.commit();
        }
      }
    })();
  }
  async function send(question, audio) {
    if (!audio && !question.trim()) return;
    interrupt();
    const action = !audio && device(question);
    if (action) return action;
    const privateWarning = "I won’t save credentials in chat. Enter API keys in Settings.";
    if (!audio && window.XCMemory?.sensitive(question)) {
      ui.error(privateWarning);
      return;
    }
    const history = ui.history();
    const saved = !audio && ui.remember?.(question);
    const localAnswer = !audio && (saved || ui.command?.(question) || ui.localAnswer(question));
    if (!audio) ui.add("user", question, !!localAnswer && !saved);
    if (localAnswer) {
      ui.add("assistant", localAnswer, true);
      ui.say(localAnswer);
      return;
    }
    // A slow model list at launch used to drop the first question into
    // offline recognition even when an API key was already set.
    const connecting = !window.XCProvider.ready && ui.connecting?.();
    if (connecting) {
      const start = current = new AbortController();
      ui.busy(true);
      await connecting;
      if (current !== start) return;
      current = null;
      ui.busy(false);
    }
    if (!window.XCProvider.ready) {
      // The installed Windows recognizer also works without a provider.
      if (audio && window.xcDesktop?.transcribeWav) {
        const local = current = new AbortController();
        local.signal.addEventListener("abort", () => window.xcDesktop.cancelTranscription(), {once:true});
        ui.busy(true);
        let words;
        try { words = await window.xcDesktop.transcribeWav(audio); }
        catch { words = ""; }
        if (current !== local) return;
        current = null;
        ui.busy(false);
        if (words?.trim()) return send(words.trim());
        ui.error("Windows couldn’t hear that. Check your microphone and speech language in Settings.");
        return;
      }
      ui.error("Connect an AI provider in Settings to ask XC questions.");
      return;
    }
    const turn = current = new AbortController();
    ui.busy(true);
    ui.typing();
    let transcript = "", heard = !audio, answer = "", pending = "", assistant, deviceTask, recognized;
    // Start device speech at a natural boundary while the rest is still streaming.
    // Short answers keep their original phrasing. A long opening sentence doesn't
    // need to finish before playback begins.
    let firstPhrase = true;
    function speakAvailable() {
      while (pending) {
        const sentence = pending.match(/^([\s\S]*?[.!?。！？](?:["'”’])?)(?:\s+|$)/);
        let boundary = sentence?.[0].length;
        if (firstPhrase && ui.fastVoice?.()) {
          const clause = pending.match(/^(.{15,74}?[,;:—，])(?:\s+|$)/);
          if (clause && (!boundary || clause[0].length < boundary)) boundary = clause[0].length;
          if (!boundary && pending.length >= 72) {
            const space = pending.lastIndexOf(" ",72);
            if (space >= 36) boundary = space+1;
          }
        }
        if (!boundary) break;
        const phrase = pending.slice(0,boundary).trim();
        pending = pending.slice(boundary);
        if (phrase) {
          firstPhrase = false;
          ui.say(phrase);
        }
      }
    }
    function receive(delta) {
      if (turn !== current) return;
      if (!heard) {
        transcript = (transcript + delta).trimStart();
        const line = transcript.indexOf("\n");
        if (line < 0) return;
        const first = transcript.slice(0, line).trim();
        const labeled = /^(?:\*\*)?transcript(?:\*\*)?:(?:\*\*)?\s*/i;
        const text = first.replace(labeled, "").trim();
        if (!text || /^\[silence\]/i.test(text)) return;
        // Native Claude transcription is local. For cloud audio require the
        // labeled transcript, never an unlabeled answer or subsequent lines.
        if (labeled.test(first) || window.XCProvider.provider === "anthropic") {
          recognized = text;
          deviceTask = device(text);
          if (deviceTask) return;
        }
        // Only the transcript can operate the UI. Provider answers are never commands.
        if (window.XCMemory?.sensitive(text)) {
          current = null;
          turn.abort();
          ui.removeTyping();
          ui.busy(false);
          ui.error(privateWarning);
          return;
        }
        const saved = recognized && ui.remember?.(text);
        const result = saved || ui.command?.(text, !!recognized) || (recognized && ui.localAnswer(text));
        ui.add("user", text, !!result && !saved);
        if (result) {
          current = null;
          turn.abort();
          ui.removeTyping();
          ui.busy(false);
          ui.add("assistant", result, true);
          ui.say(result);
          ui.commit();
          return;
        }
        heard = true;
        if (recognized) ui.heard?.(recognized);
        delta = transcript.slice(line + 1);
      }
      if (!answer) delta = delta.trimStart().replace(/^(?:answer|xc):\s*/i, "");
      if (!delta) return;
      if (!assistant) {
        ui.removeTyping();
        assistant = ui.add("assistant", delta);
      }
      answer += delta;
      assistant.content = answer;
      ui.render();
      pending += delta;
      speakAvailable();
    }
    try {
      await window.XCProvider.chat({ history, question, audio, name: ui.name(), signal: turn.signal, onText: receive });
      if (turn !== current) return;
      if (!heard) {
        const first = transcript.split("\n",1)[0].replace(/^transcript:\s*/i,"").trim();
        if (!first || /^\[silence\]/i.test(first)) {
          ui.error("I couldn’t hear that clearly. Please try again.");
          return;
        }
        if (/^transcript:\s*/i.test(transcript.trim())) {
          const only = transcript.trim().replace(/^transcript:\s*/i, "");
          if (only && only !== "[SILENCE]") {
            deviceTask = device(only);
            if (deviceTask) return;
            // Some audio models return the transcription alone. Ask once as text
            // instead of reading a transcript label aloud.
            return send(only);
          }
        }
        if (transcript.trim() && !transcript.trim().startsWith("[SILENCE]")) {
          // If the model skipped transcription, keep the single-line answer.
          ui.add("user", "Voice message", true);
          ui.add("assistant", transcript.trim());
          ui.say(transcript.trim());
        }
        return;
      }
      if (!answer.trim() && recognized && turn === current) {
        // A provider can end cleanly immediately after its transcript. Retry
        // the actual question once as text without repeating the audio upload.
        await window.XCProvider.chat({ history, question:recognized, name:ui.name(), signal:turn.signal, onText:receive });
        if (turn !== current) return;
      }
      if (!answer.trim()) throw new Error("No answer received. Try again.");
      if (pending.trim()) ui.say(pending);
      ui.connected();
    } catch (error) {
      // If the provider failed before a transcript arrived, an installed
      // Windows recognizer can still handle a local action from this same clip.
      if (turn === current && error.name !== "TimeoutError" && audio && !heard && !transcript.trim() &&
          window.XCProvider.provider !== "anthropic" && window.xcDesktop?.transcribeWav) {
        turn.signal.addEventListener("abort", () => window.xcDesktop.cancelTranscription(), {once:true});
        let words;
        try { words = await window.xcDesktop.transcribeWav(audio); } catch {}
        if (turn !== current) return;
        if (words?.trim()) {
          deviceTask = device(words.trim());
          if (deviceTask) return;
        }
      }
      if (turn === current) ui.error(error.name === "TimeoutError" ? "The reply timed out. Try again." : error.message);
    } finally {
      if (deviceTask) await deviceTask;
      if (turn === current) {
        current = null;
        ui.removeTyping();
        ui.commit();
        ui.busy(false);
      }
    }
  }
  return { send, interrupt };
};
