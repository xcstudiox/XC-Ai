// One player for Gemini WAV and 24 kHz PCM. Stop invalidates every async stage.
window.xcNeuralSpeech = (() => {
  let context, current;
  function unlock() {
    try {
      context ||= window.XCAudio?.context || new AudioContext();
      if (context.state === "suspended") void context.resume().catch(() => {});
      return context;
    } catch { return null; }
  }
  function stop() {
    const old = current;
    current = null;
    if (!old) return;
    old.request.abort();
    if (old.node) {
      old.node.stop();
      old.node.disconnect();
    }
    old.end?.();
  }
  async function play(text, voice, rate) {
    const audio = unlock();
    if (!audio || !window.XCProvider.hasSpeech) return false;
    const item = { request: new AbortController() };
    current = item;
    try {
      if (audio.state !== "running") await Promise.race([audio.resume(), new Promise(resolve => setTimeout(resolve, 400))]);
      if (audio.state !== "running" || item !== current) return false;
      const data = await window.XCProvider.speech(text, voice, rate, item.request.signal);
      if (!data || item !== current) return false;
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      let buffer;
      if (bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70) {
        buffer = await audio.decodeAudioData(bytes.buffer);
      } else {
        const samples = new Int16Array(bytes.buffer);
        buffer = audio.createBuffer(1, samples.length, 24000);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < channel.length; i++) channel[i] = samples[i] / 32768;
      }
      if (item !== current) return false;
      const node = item.node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(window.XCAudio?.voiceBus || audio.destination);
      item.meter = window.createXCPlaybackMeter?.(audio, node);
      await new Promise(resolve => {
        item.end = resolve;
        node.onended = () => { node.disconnect(); resolve(); };
        node.start();
      });
      return true;
    } finally { if (item === current) current = null; }
  }
  return { play, stop, unlock, get level() { return current?.meter?.() ?? 0; } };
})();

