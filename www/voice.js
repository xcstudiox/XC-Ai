// Voice detection runs locally throughout each foreground conversation, including playback.
(() => {
  function rms(samples) {
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    return Math.sqrt(energy / samples.length);
  }

  // Map quiet speech through loud peaks onto the orb's range (-54 to -12 dBFS).
  function displayLevel(level) {
    return Math.max(0, Math.min(1, (20 * Math.log10(level) + 54) / 42));
  }

  // Monitor the existing playback node without changing its path to the speakers.
  // Disconnecting the source on stop releases the meter along with it.
  window.createXCPlaybackMeter = function (context, source) {
    if (!context.createAnalyser) return null;
    const analyser = context.createAnalyser();
    if (!analyser.getFloatTimeDomainData) return null;
    analyser.fftSize = 2048;
    const samples = new Float32Array(analyser.fftSize);
    source.connect(analyser);
    return () => {
      if (context.state !== "running") return 0;
      analyser.getFloatTimeDomainData(samples);
      return displayLevel(rms(samples));
    };
  };

  // A soft downward expander cleans the pre-roll and pauses without moving
  // the speech trigger. Look ahead one frame to preserve weak consonants.
  function clean(frames, sampleRate, noise) {
    const levels=frames.map(rms);
    let gain=.2;
    for(let i=0;i<frames.length;i++){
      const level=Math.max(levels[i],levels[i+1]||0);
      const ratio=level/Math.max(.0002,noise);
      const target=.18+.82*Math.max(0,Math.min(1,(ratio-1.1)/1.5));
      const step=1-Math.exp(-1/(sampleRate*(target>gain?.002:.075)));
      for(let j=0;j<frames[i].length;j++){
        gain+=(target-gain)*step;
        frames[i][j]*=gain;
      }
    }
  }
  function wav(frames, sampleRate) {
    const length = frames.reduce((n, frame) => n + frame.length, 0);
    const bytes = new Uint8Array(44 + length * 2);
    const view = new DataView(bytes.buffer);
    const text = (offset, str) => bytes.set(new TextEncoder().encode(str), offset);
    const u32 = (offset, n) => view.setUint32(offset, n, true);
    const u16 = (offset, n) => view.setUint16(offset, n, true);
    text(0, "RIFF"); u32(4, bytes.length - 8); text(8, "WAVEfmt ");
    u32(16, 16); u16(20, 1); u16(22, 1); u32(24, sampleRate);
    u32(28, sampleRate * 2); u16(32, 2); u16(34, 16); text(36, "data"); u32(40, length * 2);
    // Boost a quiet utterance only after detection, without raising the
    // ambient noise gate or clipping the loudest sample.
    let peak = 0;
    for (const frame of frames) for (const sample of frame) peak = Math.max(peak, Math.abs(sample));
    const gain = Math.min(10, Math.max(1, .72 / (peak || 1)));
    let pos = 44;
    for (const frame of frames) for (const sample of frame) {
      view.setInt16(pos, Math.max(-32768, Math.min(32767, Math.round(sample * gain * 32768))), true);
      pos += 2;
    }
    let binary = "";
    for (let i = 0; i < bytes.length; i += 16384)
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(binary);
  }

  // Suppress a narrow, sustained low-frequency hum without cutting the whole
  // bass range from voices. Fit a tone only while waiting for speech and retain
  // it through a question. A changing pitch or complex waveform is left alone.
  function humFilter(rate) {
    let lastHz=0, model=null, hold=0;
    function tone(samples) {
      let start=-1, last=-1, periods=0;
      for (let i=1;i<samples.length;i++) {
        if (samples[i-1] < 0 && samples[i] >= 0) {
          last=i-samples[i]/(samples[i]-samples[i-1]);
          if (start<0) start=last;
          else periods++;
        }
      }
      if (!periods) return 0;
      const hz=periods*rate/(last-start);
      if (hz<55 || hz>260) return 0;
      const step=2*Math.PI*hz/rate;
      let fit=0, energy=0, reference=0;
      for(let i=0;i<samples.length;i++) {
        const value=samples[i], model=Math.sin(step*(i-start));
        fit+=value*model;
        reference+=model*model;
        energy+=value*value;
      }
      if (fit*fit <= .96*reference*energy) return null;
      return { hz, step, phase:-step*start, amplitude:fit/reference };
    }
    return (samples,recording)=>{
      const estimate=tone(samples);
      if (estimate && (Math.abs(lastHz-estimate.hz)<2 ||
          (model && Math.abs(model.hz-estimate.hz)<2))) {
        // Subtract the measured periodic component, preserving nearby speech
        // harmonics. Refit between words and expire predictions on a change.
        if (!recording || model && Math.abs(model.hz-estimate.hz)<2) {
          model=estimate;
          hold=rate*2;
        }
      }
      lastHz=estimate?.hz || 0;
      if (!model) return;
      if (hold<=0 || rms(samples)<model.amplitude*.35) { model=null; return; }
      for(let i=0;i<samples.length;i++) samples[i]-=model.amplitude*Math.sin(model.phase+model.step*i);
      model.phase=(model.phase+model.step*samples.length)%(Math.PI*2);
      hold-=samples.length;
    };
  }

  // Keep a short lead-in so the consonant before a vowel survives the gate.
  // Learn a steady noise floor even if a fan starts in the middle of a turn.
  function detector(sampleRate, { onStart, onAudio, onLevel, onQuiet, isSpeaking, protectedReply }) {
    const filterHum = humFilter(sampleRate);
    let floor = .00095, speech = 0, quiet = 0, duration = 0, peak = 0;
    let recovering = 0, recording = false, frames = [], preRoll = [], recent = [];
    function finish(discard = false) {
      const utterance = frames;
      frames = [];
      recording = false;
      quiet = speech = duration = peak = 0;
      recent = [];
      if (discard) onQuiet?.();
      else { clean(utterance,sampleRate,floor);onAudio(wav(utterance, sampleRate)); }
    }
    return frame => {
      const ms = frame.length * 1000 / sampleRate;
      // Keep the device warm, but discard the entire playback interval, including
      // pre-roll. No breath, echo or unfinished syllable can become a new turn.
      if (protectedReply?.()) {
        if (!recovering) {
          preRoll = [];
          if (recording) finish(true);
          speech = peak = 0;
          onLevel?.(0);
        }
        recovering = 80;
        return;
      }
      if (recovering > 0) { recovering = Math.max(0,recovering-ms); return; }
      filterHum(frame,recording);
      const level = rms(frame), playback = isSpeaking();
      onLevel?.(level > floor * 1.35 ? displayLevel(level) : 0);
      const threshold = Math.max(playback ? .010 : .0024, floor * (playback ? 3.6 : 2.2));
      if (!recording) {
        preRoll.push(frame);
        if (preRoll.length > Math.ceil(300 / ms)) preRoll.shift();
        if (level < threshold) {
          if (!playback) floor += .05 * (level - floor);
          speech = Math.max(0, speech - ms);
          if (!speech) peak = 0;
          return;
        }
        peak = Math.max(peak, level);
        speech += ms;
        if (speech < (playback ? 100 : 60)) return;
        recording = true;
        frames = preRoll;
        preRoll = [];
        duration = speech;
        quiet = speech = 0;
        onStart();
        return;
      }
      frames.push(frame);
      duration += ms;
      peak = Math.max(peak, level);
      quiet = level > threshold * .78 ? 0 : quiet + ms;
      // A longer grace period for very short words keeps a pause after
      // "Hey XC" from being treated as a complete question.
      const spokenMs = duration - quiet;
      const silenceMs = spokenMs < 420 ? 300 : spokenMs < 1000 ? 220 : 180;
      if (quiet >= silenceMs || duration >= 40000) {
        finish();
        return;
      }
      recent.push(level);
      const count = Math.ceil(320 / ms);
      if (recent.length > count) recent.shift();
      if (recent.length === count) {
        const lo = Math.min(...recent), hi = Math.max(...recent);
        if (lo > .001 && hi < lo*1.55) {
          if (peak > hi*1.8) {
            floor = (hi+lo)/2;
            finish();
          } else if (duration >= 1000 && peak < hi*1.3) {
            // An unchanging drone can otherwise monopolize the mic for 40s.
            floor = (hi+lo)/2;
            finish(true);
          }
        }
      }
    };
  }

  window.createXCVoiceInput = function (callbacks) {
    const { onState, onStart, onPartial, onResult, onError, onLevel } = callbacks;
    let session, nativeSession, preferLegacy = false;
    const native = window.xcAndroid;
    function cancel() {
      const old = session;
      session = null;
      if (!old) return;
      if (old === nativeSession) {
        nativeSession = null;
        native.cancelListening();
      }
      if (old.guard) window.clearInterval(old.guard);
      old.stream?.getTracks().forEach(track => track.stop());
      old.node?.disconnect();
      old.analyser?.disconnect();
      if (old.context) void old.context.close().catch(() => {});
      onLevel?.(0);
      callbacks.onSilentInput?.(false);
      onState("idle");
    }
    function fail(message, retry = false) {
      onError(message, retry);
      cancel();
    }
    window.addEventListener("xec-speech", event => {
      if (!nativeSession || nativeSession !== session || callbacks.protectedReply?.()) return;
      const { type, text, error } = event.detail;
      if (type === "level") {
        onLevel?.(Math.max(0, Math.min(1, Number(text) || 0)));
        return;
      }
      if (type === "ready" || type === "begin" || type === "partial") session.lastActivity = Date.now();
      if (type === "ready") onState("listening");
      if (type === "begin" || (type === "partial" && text)) {
        if (!session.started) { session.started = true; onStart(); }
        if (text) onPartial(text);
      }
      if (type === "final" || type === "error" || type === "end") {
        if (session.guard) window.clearInterval(session.guard);
        nativeSession = session = null;
        onLevel?.(0);
        if (type === "error" && !["no_match", "speech_timeout"].includes(error)) {
          onError(error === "permission_denied" ? "Allow microphone access in device settings." :
            "Device recognition is unavailable. Check microphone access.", ["network","busy","audio"].includes(error));
        }
        onState("idle");
        if (type === "final" && text?.trim()) onResult(text.trim());
      }
    });

    async function start() {
      if (session) return;
      const current = session = {};
      onState("starting");
      try {
        if (native?.startListening && (!navigator.mediaDevices?.getUserMedia || !window.XCProvider.ready ||
            ["anthropic","grok"].includes(window.XCProvider.provider))) {
          nativeSession = current;
          current.lastActivity=Date.now();
          current.guard=window.setInterval?.(()=>{
            if(current===session && Date.now()-current.lastActivity>(current.started ? 45000 : 15000))
              fail("Restarting speech recognition…",true);
          },2000);
          native.startListening();
          return;
        }
        const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
        if(navigator.mediaDevices?.getSupportedConstraints?.().voiceIsolation)
          audio.voiceIsolation={ideal:true};
        // Electron's local URL gets a new port at launch. Resolve the saved
        // microphone label to this origin's device id each time capture starts.
        const label = callbacks.inputLabel?.();
        if (label && navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
          if (current !== session) return;
          const input = devices.find(d=>d.kind==="audioinput" && d.label===label);
          if (input?.deviceId) audio.deviceId = { ideal:input.deviceId };
        }
        const stream = await navigator.mediaDevices.getUserMedia({audio});
        if (current !== session) { stream.getTracks().forEach(t => t.stop()); return; }
        current.stream = stream;
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState==="ended") return fail("Microphone disconnected. Reconnecting…",true);
        callbacks.onIsolation?.(track.getSettings?.().voiceIsolation===true);
        if (track.getCapabilities?.().echoCancellation?.includes?.("all")) {
          await track.applyConstraints({ echoCancellation: "all", noiseSuppression: true, autoGainControl: true }).catch(() => {});
          if (current !== session) return;
        }
        track.onended = () => {
          if (current === session) fail("Microphone disconnected. Reconnecting…", true);
        };
        let ctx;
        try { ctx = new AudioContext({ sampleRate: 16000 }); }
        catch { ctx = new AudioContext(); }
        current.context = ctx;
        let lastFrame = Date.now(), live = false, zeroMs = 0;
        // Some drivers keep a live track after unplug or sleep but stop
        // delivering data. Detect a stalled stream, never normal silence.
        current.guard = window.setInterval?.(() => {
          if (current !== session) return;
          if (ctx.state === "suspended") void ctx.resume().catch(()=>{});
          if (Date.now()-lastFrame > 3500) {
            if (!live && current.node?.port) preferLegacy = true;
            fail("Microphone stalled. Reconnecting…",true);
          }
        },1000);
        await ctx.resume();
        if (current !== session) return;
        const source = ctx.createMediaStreamSource(stream);
        const filter = ctx.createBiquadFilter();
        filter.type = "highpass"; filter.frequency.value = 90;
        source.connect(filter);
        // The HUD taps the same echo-cancelled, high-pass signal as detection.
        // Keep this optional so older WebViews can still capture speech.
        const analyser = ctx.createAnalyser?.();
        if (analyser?.getByteFrequencyData) {
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = .67;
          filter.connect(analyser);
          current.analyser = analyser;
          current.bins = new Uint8Array(analyser.frequencyBinCount);
        }
        const detect = detector(ctx.sampleRate, callbacks);
        function process(samples) {
          if (current !== session || track.muted || !samples?.length) return;
          lastFrame = Date.now();
          if (!live) {
            live = true;
            onState("listening");
          }
          // Some muted endpoints deliver an uninterrupted stream of zeros.
          // Keep capture open so unmuting immediately restores listening.
          if (samples.some(v=>v!==0)) {
            if (zeroMs>=6000) callbacks.onSilentInput?.(false);
            zeroMs=0;
          } else {
            const elapsed=samples.length*1000/ctx.sampleRate;
            zeroMs+=elapsed;
            if (zeroMs>=6000 && zeroMs-elapsed<6000) callbacks.onSilentInput?.(true);
          }
          detect(samples);
        }
        // The old Android WebView fallback keeps recording and playback independent.
        try {
          if (preferLegacy) throw new Error("Use fallback capture");
          await ctx.audioWorklet.addModule("./mic-worklet.js");
          if (current !== session) return;
          current.node = new AudioWorkletNode(ctx, "xc-microphone");
          current.node.port.onmessage = event => process(event.data);
          current.node.onprocessorerror = () => {
            if (current !== session) return;
            preferLegacy = true;
            fail("Restarting the microphone…",true);
          };
        } catch {
          if (current !== session) return;
          current.node = ctx.createScriptProcessor(ctx.sampleRate > 24000 ? 1024 : 512, 1, 1);
          current.node.onaudioprocess = event => {
            if (current === session) process(event.inputBuffer.getChannelData(0).slice());
          };
        }
        filter.connect(current.node);
        const mute = ctx.createGain();
        mute.gain.value = 0;
        current.node.connect(mute).connect(ctx.destination);
      } catch (error) {
        if (current !== session) return;
        fail(error.name === "NotAllowedError" ? "Allow microphone access, then enable the mic again." :
          "Couldn’t start the microphone. Check your input device.",
          ["AbortError","NotReadableError","NotFoundError"].includes(error.name));
      }
    }
    return {
      get active() { return !!session; },
      get nativeActive() { return !!nativeSession; },
      get spectrum() {
        if (!session?.analyser) return null;
        session.analyser.getByteFrequencyData(session.bins);
        return session.bins;
      },
      start, cancel
    };
  };
})();
