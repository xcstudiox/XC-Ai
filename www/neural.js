// One player for streamed MP3, WAV and 24 kHz PCM. Stop invalidates every async stage.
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
  function route(audio, item, node) {
    node.connect(window.XCAudio?.voiceBus || audio.destination);
    item.meter = window.createXCPlaybackMeter?.(audio,node);
  }

  // Append complete network chunks as they arrive. MediaSource retains partial
  // MP3 frames across chunks. Devices without an MPEG source buffer decode once.
  function streamMp3(audio,item,response,rate) {
    return new Promise((resolve,reject) => {
      const media = new MediaSource(), player = new Audio();
      const url = URL.createObjectURL(media);
      const reader = response.body.getReader();
      let buffer, node, closed=false, started=false;
      let timer=setTimeout(()=>finish(new Error("Voice playback did not start.")),9000);
      function finish(error) {
        if (closed) return;
        closed=true;
        clearTimeout(timer);
        reader.cancel().catch(()=>{});
        player.pause();
        player.removeAttribute("src");
        player.load();
        URL.revokeObjectURL(url);
        node?.disconnect();
        // Avoid replaying the start of a reply if a mid-stream failure occurs.
        if (error && !started) reject(error);
        else resolve(started);
      }
      item.end=()=>finish();
      const failed=()=>finish(new Error("Couldn’t play the voice stream."));
      async function append() {
        try {
          const {done,value} = await reader.read();
          if (closed) return;
          if (done) { media.endOfStream(); return; }
          buffer.appendBuffer(value);
        } catch { failed(); }
      }
      player.onended=()=>finish();
      player.onerror=failed;
      player.onplaying=()=>{
        started=true;
        clearTimeout(timer);
        timer=setTimeout(failed,90000);
      };
      media.addEventListener("sourceopen",()=>{
        if (closed) return;
        try {
          buffer=media.addSourceBuffer("audio/mpeg");
          buffer.addEventListener("error",failed);
          buffer.addEventListener("updateend",append);
          void append();
        } catch { failed(); }
      },{once:true});
      try {
        player.src=url;
        player.playbackRate=rate;
        node=audio.createMediaElementSource(player);
        route(audio,item,node);
        player.play().catch(failed);
      } catch { failed(); }
    });
  }
  async function play(text, voice, rate, voiceId) {
    const audio = unlock();
    const remote=voice.startsWith("cloud:") && voice.slice(6);
    if (!audio || (!remote && !window.XCProvider.hasSpeech)) return false;
    const item = { request: new AbortController() };
    current = item;
    try {
      if (audio.state !== "running") await Promise.race([audio.resume(), new Promise(resolve => setTimeout(resolve, 400))]);
      if (audio.state !== "running" || item !== current) return false;
      let buffer;
      if (remote) {
        const response = await window.XCProvider.voiceStream(remote,text,voiceId,item.request.signal);
        if (item !== current) return false;
        // Match the verified ElevenLabs sample decoder on WebViews with unreliable MP3 SourceBuffers.
        if (remote !== "elevenlabs" && window.MediaSource?.isTypeSupported("audio/mpeg") && audio.createMediaElementSource)
          return await streamMp3(audio,item,response,rate);
        const bytes = await response.arrayBuffer();
        if (item !== current) return false;
        buffer = await audio.decodeAudioData(bytes);
      } else {
        const data = await window.XCProvider.speech(text, voice, rate, item.request.signal);
        if (!data || item !== current) return false;
        const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
        if (bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70) {
          buffer = await audio.decodeAudioData(bytes.buffer);
        } else {
          const samples = new Int16Array(bytes.buffer);
          buffer = audio.createBuffer(1, samples.length, 24000);
          const channel = buffer.getChannelData(0);
          for (let i = 0; i < channel.length; i++) channel[i] = samples[i] / 32768;
        }
      }
      if (item !== current) return false;
      const node = item.node = audio.createBufferSource();
      node.buffer = buffer;
      if (remote) node.playbackRate.value = rate;
      route(audio,item,node);
      await new Promise(resolve => {
        item.end = resolve;
        node.onended = () => { node.disconnect(); resolve(); };
        node.start();
      });
      return true;
    } finally { if (item === current) current = null; }
  }
  function preview(buffer, rate) {
    const audio = unlock();
    if (!audio || !window.XCAudio?.voiceVolume) return;
    stop();
    const node=audio.createBufferSource();
    const item=current={node,request:new AbortController()};
    node.buffer=buffer;
    node.playbackRate.value=rate;
    route(audio,item,node);
    node.onended=()=>{node.disconnect(); if(current===item) current=null;};
    node.start();
  }
  return { play, preview, stop, unlock, get level() { return current?.meter?.() ?? 0; } };
})();

