// Run with Electron. Uses an isolated profile, stubbed network, no real microphone or playback.
const { app, BrowserWindow, session, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "../release/checks");
fs.mkdirSync(dir, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(dir,"profile-")));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
// The default fake device beeps before the JS microphone stub is installed.
// Use silence so an early user interruption doesn't intentionally cancel the greeting.
const silentFile=path.join(app.getPath('userData'),'silence.wav');
const wave=Buffer.alloc(32044);
wave.write('RIFF');wave.writeUInt32LE(32036,4);wave.write('WAVEfmt ',8);
wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
wave.writeUInt32LE(16000,24);wave.writeUInt32LE(32000,28);wave.writeUInt16LE(2,32);
wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(32000,40);
fs.writeFileSync(silentFile,wave);
app.commandLine.appendSwitch("use-file-for-fake-audio-capture",silentFile);
app.commandLine.appendSwitch("mute-audio");
app.commandLine.appendSwitch("force-prefers-reduced-motion");
const assert = require("node:assert/strict");
const log = data => fs.appendFileSync(path.join(dir, "layout.log"), data + "\n");
fs.writeFileSync(path.join(dir,"layout.log"),"");
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
delete process.env.GEMINI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.CLAUDE_API_KEY;
let outage = false, interruptTest = false, webTest = false, talkTest = false;
const apiCalls = [];
const deviceCalls = [];
async function mockGemini(url, options) {
  if(url==="https://api.grok.com/v1/responses") {
    assert.equal(options.headers.Authorization,"Bearer xai-test-only-abcdefghijklmn");
    return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\n');
  }
  if (url==="https://api.fish.audio/v1/tts" || url==="https://api.grok.com/v1/tts" ||
      url==="https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb/stream?output_format=mp3_44100_128") {
    const content=JSON.parse(options.body);
    if (url.includes("fish.audio")) {
      assert.equal(options.headers.Authorization,"Bearer fish-test-only-abcdefghijklmn");
      assert.equal(options.headers.model,"s3-pro");
      assert.equal(content.format,"mp3");
    } else if (url.includes("elevenlabs.io")) {
      assert.equal(options.headers["xi-api-key"],"sk_test-only-abcdefghijklmn");
      assert.equal(content.model_id,"eleven_flash_v2_5");
    } else {
      assert.equal(options.headers.Authorization,"Bearer xai-test-only-abcdefghijklmn");
      assert.equal(content.voice_id,"leo");
    }
    if (content.text === "Stream test") {
      // Silent 128 kbps MPEG-1 layer III frames, cut across network chunks.
      const frames=Buffer.alloc(417*24);
      for (let i=0;i<frames.length;i+=417) frames.writeUInt32BE(0xfffb9064,i);
      return new Response(new ReadableStream({start(controller){
        controller.enqueue(frames.subarray(0,899));
        controller.enqueue(frames.subarray(899));
        controller.close();
      }}));
    }
    assert.equal(content.text,"Hello. XC is ready.");
    return new Response(wave);
  }
  if(url==="https://api.openai.com/v1/chat/completions") {
    assert.equal(options.headers.Authorization,"Bearer sk-proj-test-only-abcdefghijklmn");
    return new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n');
  }
  if(url==="https://api.anthropic.com/v1/messages") {
    assert.equal(options.headers["x-api-key"],"sk-ant-test-only-abcdefghijklmn");
    return new Response('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\n');
  }
  assert.ok(url.startsWith("https://generativelanguage.googleapis.com/v1beta/"));
  assert.match(options.headers["x-goog-api-key"], /^test-only-abcdefghijklmn(?:-000[1-9])?$/);
  apiCalls.push(url);
  if (url.includes("models?")) return Response.json({models:[
    {name:"models/gemini-2.5-flash", supportedGenerationMethods:["generateContent"]}
  ]});
  if (outage) {
    await pause(1900);
    return new Response("{}", {status:503});
  }
  const inline = JSON.parse(options.body).contents.at(-1).parts.at(-1).inlineData;
  const text = talkTest && inline ? "Transcript: What is two plus two?\nFour." : webTest && inline ? "Transcript: Hey XC, search YouTube for ocean sounds.\nOK." : !interruptTest ? "OK" : inline ? "Wait, how many?\nJust two." : "First sentence. This must never play.";
  const mock = {candidates:[{content:{parts:[{text}]}}]};
  return url.includes("streamGenerateContent") ? new Response("data: "+JSON.stringify(mock)+"\n\n") : Response.json(mock);
}

BrowserWindow.prototype.show = function () {};
app.on("browser-window-created", (_, win) => {
  const page = win.webContents;
  page.setAudioMuted(true);
  page.setBackgroundThrottling(false);
  page.on("console-message", (details) => { if (details.level === "error") log(details.message); });
  // Production enters full screen on ready-to-show. This can follow load on
  // slower machines. Resize after that transition to exercise real phone widths.
  win.once("ready-to-show", () => setImmediate(()=>{
    if(!win.isDestroyed() && win.isFullScreen()) {
      observedFullScreen=true;
      win.setFullScreen(false);
      win.setContentSize(1366,768);
    }
  }));
  let observedFullScreen=win.isFullScreen();
  page.once("did-finish-load", async () => {
    const js = async code => { try { return await page.executeJavaScript(code); } catch (e) { log(code.slice(0, 70)); throw e; } };
    async function waitFor(predicate, message, ms=16000) {
      const end = Date.now() + ms;
      do {
        if(await predicate()) return;
        await pause(80);
      } while (Date.now()<end);
      assert.fail(message);
    }
    const until = code => waitFor(() => js(code),code);
    try {
      assert.ok(observedFullScreen || win.isFullScreen());
      win.setFullScreen(false);
      win.setMinimumSize(300,400);
      win.setContentSize(1366,768);
      await js(`(() => {
        Object.defineProperty(document,"hidden",{get:()=>!!window.testHidden});
        const delay=window.setTimeout.bind(window);
        window.setTimeout=(fn,ms,...args)=>{
          if(ms===60000) window.checkMinute=fn;
          return delay(fn,ms,...args);
        };
        window.speechSynthesis.getVoices = () => [{name:"Test",lang:"xx",voiceURI:"mock",localService:true}];
        window.speechSynthesis.speak = u => { window.lastSpeech = u.text; window.spokenAt = performance.now(); u.onstart?.(); u.onend?.(); };
        window.testSpeechStream = window.xcNeuralSpeech.play;
        window.xcNeuralSpeech.play = async () => true;
        navigator.mediaDevices.enumerateDevices = async () => [{kind:"audioinput",label:"Test headset",deviceId:"example"}];
        navigator.mediaDevices.getUserMedia = async ({audio}) => {
          window.inputId=audio.deviceId?.ideal;
          const ctx = window.inputTest ||= new AudioContext();
          await ctx.resume();
          const dest = ctx.createMediaStreamDestination();
          const silent = ctx.createBufferSource();
          silent.buffer = ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
          silent.loop = true;
          silent.connect(dest);
          silent.start();
          window.simulateVoice=(level=.007)=>{
            const wave=ctx.createOscillator(), gain=ctx.createGain();
            wave.frequency.value=320;
            gain.gain.value=level;
            wave.connect(gain).connect(dest);
            window.signalEnd=performance.now()+550;
            wave.start();wave.stop(ctx.currentTime+.55);
          };
          const track=dest.stream.getAudioTracks()[0];
          const stop=track.stop.bind(track);
          track.stop=()=>{silent.stop();silent.disconnect();stop();};
          return dest.stream;
        };
        const RealRecorder = window.MediaRecorder;
        window.MediaRecorder = class extends RealRecorder {
          constructor(...args) {
            super(...args);
            this.addEventListener("dataavailable",event=>window.recordInfo=[event.data.type,event.data.size]);
          }
        };
        const Node = window.AudioWorkletNode;
        window.AudioWorkletNode = class extends Node {
          constructor(...args) {super(...args);window.micNode = this;}
        };
      })()`);
      await js("document.dispatchEvent(new Event('visibilitychange'))");
      const emblem = await js('document.querySelector(".startup-emblem img")?.naturalWidth');
      if (emblem==null) {
        assert.ok(await js('(()=>{ const logo = document.querySelector(".brand-mark img");return logo.decode().then(()=>logo.naturalWidth>0); })()'));
      } else {
        assert.ok(emblem>0,"Startup image did not decode");
        await pause(1400);
        fs.writeFileSync(path.join(dir,"startup-070.png"),(await page.capturePage()).toPNG());
      }
      const stored = await js('window.xcDesktop.saveGeminiKey("test-only-abcdefghijklmn")');
      assert.ok(stored);
      assert.ok(await js('window.xcDesktop.readGeminiKey().then(v => v === "test-only-abcdefghijklmn")'));
      await js('window.xcDesktop.saveGeminiKey("")');
      await js('window.xcDesktop.writeState("xec.preferences.v1",JSON.stringify({size:"large"}))');
      assert.ok(await js('window.xcDesktop.readState("xec.preferences.v1") !== null'));
      log("Private key storage and settings round trip passed");
      await until('performance.now()>6400');
      assert.ok(await js('!!document.querySelector("#startup-screen")'));
      fs.writeFileSync(path.join(dir,"startup-core.png"),(await page.capturePage()).toPNG());
      await until('!document.querySelector("#startup-screen")');
      assert.ok(await js('performance.now()>=9900'));
      await js("document.dispatchEvent(new Event('visibilitychange'))");
      assert.ok(await js('!document.querySelector("#startup-screen") && !document.querySelector(".app-shell").inert'));
      await until('!!window.micNode && document.querySelector("#mic-button").classList.contains("listening")');
      assert.ok(await js('document.body.dataset.screen==="voice" && document.querySelector(".voice-card").offsetWidth===innerWidth && document.querySelector(".voice-card").offsetHeight===innerHeight'));
      assert.ok(await js('![...document.querySelectorAll(".conversation-card,.sidebar,.welcome-row,.mobile-nav,.quick-prompts")].some(n=>n.offsetWidth)'));
      log("Full-screen launch with only the voice session passed");
      fs.writeFileSync(path.join(dir,"idle-now.png"),(await page.capturePage()).toPNG());
      await until('document.querySelector(".orb-stage").dataset.mode==="offline"');
      await js('window.checkMinute()');
      await pause(480);
      assert.equal(await js('document.querySelector(".orb-stage").dataset.mode'),"resting");
      fs.writeFileSync(path.join(dir,"idle-minute.png"),(await page.capturePage()).toPNG());
      log("Ten-second startup, disconnected mode and one minute quiet timer passed");
      const checkHud = () => js(`(() => {
        const issues=[];
        const bright = selector => {
          const canvas=document.querySelector(selector);
          const context=canvas.getContext("2d");
          if (!canvas.clientWidth || !context) return issues.push("Unavailable "+selector);
          const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
          for(let i=0;i<pixels.length;i+=16) if(pixels[i+2]>180 && pixels[i+3]>150) return true;
          issues.push("Unpainted "+selector);
        };
        const traces=[...document.querySelectorAll(".trace")].filter(el=>el.offsetWidth);
        const dial=document.querySelector(".ring-one").getBoundingClientRect();
        if((innerWidth<700 && traces.length) || (innerWidth>=1300 && traces.length!==2))
          issues.push("Trace count "+traces.length);
        for (const el of traces) {
          const box=el.getBoundingClientRect();
          if(box.left<0 || box.right>innerWidth || (box.right>dial.left && box.left<dial.right))
            issues.push("Trace overlaps dial or edge "+[box.left,box.right]);
        }
        const selectors=[".ring-one",".rotor",".iris",".scanner",".collector",".plasma",...traces.map(el=>"#"+el.querySelector("canvas").id)];
        selectors.forEach(bright);
        return issues;
      })()`);
      assert.deepEqual(await checkHud(),[]);
      log("HUD scale, rotor, plasma and signal traces rendered");
      const click = selector => js("document.querySelector(" + JSON.stringify(selector) + ").click()");
      const selectMotion = async value => {
        await click('.voice-controls [data-go-settings]');
        await js('(()=>{const field=document.querySelector("#hud-motion");field.value="'+value+'";field.dispatchEvent(new Event("change"));})()');
        assert.equal(await js('JSON.parse(window.xcDesktop.readState("xec.preferences.v1")).motion'),value);
        await click('[data-nav="assistant"]');
        await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
      };
      const dialState = () => js(`(()=>{
        const rotation = name => parseFloat(document.querySelector(name).style.transform.slice(7));
        const pixels = document.querySelector(".plasma").getContext("2d").getImageData(0,0,180,180).data;
        let light=0;
        for(let i=2;i<pixels.length;i+=16)light+=pixels[i]*pixels[i+1];
        return [rotation(".rotor"),rotation(".iris"),light];
      })()`);
      const scan = () => js('getComputedStyle(document.querySelector(".scanner")).transform');
      assert.ok(await js('document.documentElement.dataset.motion==="full"'));
      const fresh = await dialState(), firstScan = await scan();
      await pause(700);
      const idle = await dialState();
      assert.ok(idle[0]>fresh[0] && idle[1]<fresh[1] && idle[2]!==fresh[2],"Idle motion at first launch");
      assert.notEqual(await scan(),firstScan,"Travelling light in standby");
      log("Idle core, scanner and opposing rings in motion. OS reduced = "+await js('matchMedia("(prefers-reduced-motion: reduce)").matches'));
      await selectMotion("reduced");
      await pause(180);
      const stopped = await scan();
      const resting = await dialState();
      await pause(250);
      assert.deepEqual(await dialState(),resting);
      assert.equal(await scan(),stopped);
      await selectMotion("full");
      await pause(650);
      const a=await dialState();
      await pause(400);
      const b=await dialState();
      assert.ok(b[0]>a[0] && b[1]<a[1] && b[2]!==a[2],"Opposing rings and moving particles");
      log("Reduced motion, saved preferences, independent rings and moving core passed");
      await click('.voice-controls [data-nav="activity"]');
      assert.equal(await js("document.body.dataset.screen"),"activity");
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",cancelable:true}))');
      assert.ok(await js('document.body.dataset.screen==="voice" && document.activeElement.matches(\'.voice-controls [data-nav="activity"]\')'));
      const select = value => js('(()=>{const el=document.querySelector("#text-size");el.value="'+value+'";el.dispatchEvent(new Event("change"))})()');
      await click('.voice-controls [data-go-settings]');
      assert.equal(await js('document.querySelector("#voice-choice").value'),"device:default");
      assert.ok(await js('window.lastSpeech?.toLowerCase().includes("systems are online")'));
      await until('document.querySelector("#input-choice").options.length===2');
      const change = (id,value) => js('(()=>{const el=document.getElementById("'+id+'");el.value="'+value+'";el.dispatchEvent(new Event("change"));})()');
      await change("input-choice","Test headset");
      await change("reactor-sound","off");
      assert.equal(await js('JSON.parse(window.xcDesktop.readState("xec.preferences.v1")).reactorSound'),"off");
      await change("reactor-sound","quiet");
      await click('#recording-capture');
      await until('document.querySelector("#recording-status").textContent.includes("Recording locally")');
      await js('window.simulateVoice(.035);window.captureStart=window.inputTest.currentTime;void 0');
      await until("window.inputTest.currentTime-window.captureStart>=1.4");
      await click('#recording-capture');
      for(let i=0;i<25 && !await js('document.querySelector("#recording-status").textContent.includes("ready")');i++) await pause(100);
      log(await js('document.querySelector("#recording-status").textContent'));
      log(JSON.stringify(await js('window.recordInfo')));
      await click('#recording-save');
      for(let i=0;i<60 && await js('document.querySelector("#recording-save").disabled');i++) await pause(200);
      log(await js('document.querySelector("#toast").textContent'));
      assert.ok(await js('document.querySelector("#recording-list").textContent.includes("Startup greeting")'));
      assert.ok(await js('window.xcDesktop.readState("xc.recordings.v1")?.includes("@greeting")'));
      await click('#recording-list .clear-button');
      assert.equal(await js('window.xcDesktop.readState("xc.recordings.v1")'),"[]");
      log("Local recording, storage and removal passed with a virtual microphone");
      for(const [provider, key] of [["grok","GROK_API_KEY=xai-test-only-abcdefghijklmn"],["openai","OPENAI_API_KEY=sk-proj-test-only-abcdefghijklmn"],["anthropic","CLAUDE_API_KEY=sk-ant-test-only-abcdefghijklmn"],["openai",""],["gemini",null]]) {
        await js('(()=>{const p=document.querySelector("#ai-provider");p.value="'+provider+'";p.dispatchEvent(new Event("change"));})()');
        if(key === null) break;
        await js('document.querySelector("#gemini-key").value="'+key+'"');
        await click('#test-key');
        await until('document.querySelector("#settings-service-copy").textContent.includes("Test reply received") && !document.querySelector("#test-key").disabled');
        assert.equal(await js('window.XCProvider.provider'),provider);
        assert.ok(await js('document.querySelector("#settings-service-copy").textContent.includes("Test reply received")'));
      }
      log("Grok, OpenAI and Claude test keys saved independently and reused via native IPC");
      for (const [service,key] of [["grok",""],["elevenlabs","ELEVENLABS_API_KEY=sk_test-only-abcdefghijklmn"],["fish","FISH_AUDIO_API_KEY=fish-test-only-abcdefghijklmn"]]) {
        await change("voice-choice","cloud:"+service);
        await js('document.querySelector("#speech-key").value='+JSON.stringify(key));
        await click("#speech-test");
        await until('!document.querySelector("#speech-test").disabled');
        const status=await js('document.querySelector("#speech-status").textContent');
        assert.ok(status.includes("voice ready"),status);
        assert.ok(await js('!document.querySelector("#speech-key").value && !window.xcDesktop.readState("xec.preferences.v1").includes("test-only")'));
        assert.equal(await js('window.XCProvider.provider'),"openai");
        if(service==="fish"){
          assert.ok(await js('testSpeechStream("Stream test","cloud:fish",1)'));
          log("Streamed MP3 through XC's live player and mixer");
          await js('document.querySelector("#cloud-voice").scrollIntoView({block:"center",behavior:"instant"})');
          await pause(320);
          fs.writeFileSync(path.join(dir,"voice-providers.png"),(await page.capturePage()).toPNG());
        }
      }
      await click("#speech-remove");
      await until('document.querySelector("#speech-status").textContent.includes("removed")');
      await change("voice-choice","device:default");
      log("Cloud voice tests, binary audio decode, separate settings, and key removal passed");
      await js('document.querySelector("#gemini-key").value="GEMINI_API_KEY=test-only-abcdefghijklmn"');
      await click('#test-key');
      await until('document.querySelector("#settings-service-copy").textContent.includes("Test reply received") && !document.querySelector("#test-key").disabled');
      assert.ok(await js('document.querySelector("#settings-service-copy").textContent.includes("Test reply received")'));
      assert.ok(await js('!document.querySelector("#gemini-key").value && !JSON.stringify(localStorage).includes("test-only")'));
      await js(`(()=>{
        const clip=new DataTransfer();
        clip.setData("text/plain",Array.from({length:9},(_,i)=>"GEMINI_API_KEY=test-only-abcdefghijklmn-000"+(i+1)).join("\\n"));
        document.querySelector("#gemini-key").dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:clip}));
      })()`);
      assert.equal(await js('document.querySelectorAll("#key-inputs input[type=password]").length'),9);
      await click("#test-key");
      await until('document.querySelector("#key-slot").options.length===10 && !document.querySelector("#test-key").disabled');
      assert.ok(await js('document.querySelector("#key-inputs").hidden && document.querySelector("#key-slot").value==="2"'));
      await change("key-slot","10");
      await click("#test-key");
      await until('document.querySelector("#key-slot").selectedOptions[0].textContent.includes("0009 · Active") && !document.querySelector("#test-key").disabled');
      await js('document.querySelector(".service-settings").scrollIntoView({block:"start",behavior:"instant"})');
      await until('document.querySelector("#key-slot").getBoundingClientRect().top>0 && document.querySelector("#key-slot").getBoundingClientRect().bottom<innerHeight');
      page.invalidate();
      await page.capturePage();
      await pause(380);
      fs.writeFileSync(path.join(dir,"ten-keys.png"),(await page.capturePage()).toPNG());
      assert.ok(await js('!document.querySelector(".service-settings").textContent.includes("test-only") && !window.xcDesktop.readState("xec.preferences.v1").includes("test-only")'));
      await change("key-slot","3");
      await click("#remove-key");
      await click("#remove-key");
      await until('document.querySelector("#key-slot").options.length===9 && !document.querySelector("#test-key").disabled');
      assert.equal(await js('document.querySelector("#key-slot").value'),"10");
      await change("key-slot","1");
      await click("#test-key");
      await until('document.querySelector("#key-slot").selectedOptions[0].textContent.includes("lmn · Active") && !document.querySelector("#test-key").disabled');
      log("Pasted 9 masked keys, saved 10 in encrypted storage, switched to 10, removed only 3 and switched to 1");
      await click('[data-nav="assistant"]');
      await click('#chat-toggle');
      assert.ok(await js('document.body.classList.contains("has-chat") && document.querySelector(".conversation-card").offsetWidth > 0'));
      const send = value => js('(()=>{document.querySelector("#message-input").value='+JSON.stringify(value)+';document.querySelector("#composer").requestSubmit();})()');
      await until('window.inputId==="example" && document.querySelector("#mic-button").classList.contains("listening")');
      outage=true;
      await click('#chat-toggle');
      await send("Describe a seaport");
      await until('document.querySelector(".orb-stage").dataset.mode==="thinking"');
      await pause(460);
      fs.writeFileSync(path.join(dir,"thinking-now.png"),(await page.capturePage()).toPNG());
      await until('document.querySelector("#voice-status").textContent==="AI UNAVAILABLE"');
      outage=false;
      await send("Describe a seaport again");
      await until('document.querySelector(".orb-stage").dataset.mode==="idle"');
      log("Thinking, failed provider and successful retry without resetting the key passed");
      await click('#chat-toggle');
      talkTest=true;
      await js("window.simulateVoice(.035)");
      await until('window.lastSpeech==="Four."');
      const latency=await js('Math.round(window.spokenAt-window.signalEnd)');
      assert.ok(latency>=0);
      log("Virtual microphone to device speech with a mock reply, after signal ended: "+latency+" ms");
      talkTest=false;
      webTest=true;
      await js("window.simulateVoice()");
      await until('document.querySelector("#voice-status").textContent==="LISTENING"');
      assert.ok(await js('parseFloat(document.querySelector("#mic-hint").style.getPropertyValue("--input-gap"))<100'));
      await waitFor(()=>deviceCalls.length>0,"Quiet input → worklet → mock transcript → YouTube");
      webTest=false;
      assert.deepEqual(deviceCalls.shift(),["youtube","ocean sounds"]);
      await send("Open Google");
      await waitFor(()=>deviceCalls.length>0,"Google");
      assert.deepEqual(deviceCalls.shift(),["google",""]);
      log("Selected input, measured level, quiet microphone signal, voice search and Google passed");
      const panelCalls = apiCalls.length;
      await send("Go to settings");
      await until('document.querySelector("#messages").textContent.includes("Opening settings.")');
      await send("Open notes and type Buy one apple and a pear.");
      await until('document.querySelector("#xc-notes").open');
      assert.equal(await js('document.querySelector("#note-body").value'),"Buy one apple and a pear.");
      assert.equal(await js('document.querySelector("#messages").textContent.includes("apple")'),false);
      await click("#save-note");
      await click("#dismiss-notes");
      await send("Show saved notes");
      await until('document.querySelector("#xc-notes").open');
      assert.equal(await js('document.querySelector("#note-body").value'),"Buy one apple and a pear.");
      await click("#dismiss-notes");
      assert.deepEqual(deviceCalls,[["settings","settings"],["note","Buy one apple and a pear."],["notes",""]]);
      assert.equal(apiCalls.length,panelCalls);
      log("Device IPC, dictation, chat privacy and local note editor passed, native launches mocked");
      await send("Hey XC, open chat and show the clock.");
      await pause(560);
      assert.equal(apiCalls.length,panelCalls);
      assert.ok(await js('document.body.classList.contains("has-chat") && document.querySelector("#clock-panel").offsetWidth>0'));
      for(const w of [1366,850,390,320]) {
        win.setContentSize(w,w>400 ? 768 : 844);
        await pause(620);
        const bounds = await js(`(()=>{
          const box = tag => document.querySelector(tag).getBoundingClientRect();
          const chat=box("#chat-panel"),clock=box("#clock-panel"),mic=box("#mic-button"),send=box(".send-button");
          const fits = a=>a.x>=0 && a.right<=innerWidth+1 && a.y>=0 && a.bottom<=innerHeight+1;
          return {width:innerWidth, fit:[chat,clock,send].every(fits),apart:(chat.right<=clock.x+1||clock.bottom<=chat.y+1) && chat.bottom<=mic.top+2, readable:send.width>24 && send.bottom<=chat.bottom && box("#messages").height>60};
        })()`);
        log(JSON.stringify(bounds));
        await page.capturePage();
        await pause(260);
        fs.writeFileSync(path.join(dir,"panels-"+w+".png"),(await page.capturePage()).toPNG());
        assert.ok(bounds.fit && bounds.apart && bounds.readable);
      }
      win.setContentSize(1366,768);
      await send("Close the chat and the clock.");
      assert.ok(await js('!document.body.classList.contains("has-chat") && document.querySelector("#clock-panel").hidden'));
      assert.equal(apiCalls.length,panelCalls);
      log("Chained controls and shared chat passed");
      await click('#chat-toggle');
      await click('[data-nav="chat"]');
      assert.ok(await js('document.activeElement===document.querySelector("#message-input")'));
      await click('[data-prompt]');
      await until('document.querySelector("#messages").textContent.includes("OK")');
      assert.ok(apiCalls.length >= 3);
      await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",cancelable:true}))');
      assert.ok(await js('document.body.dataset.screen==="voice" && document.querySelector("#mic-button").getAttribute("aria-pressed")==="true"'));
      await click('.voice-controls [data-go-settings]');
      assert.equal(await js('window.dispatchEvent(new Event("xc-back",{cancelable:true}))'),false);
      assert.ok(await js('document.body.dataset.screen==="voice"'));
      log("Key form, native IPC with mock Gemini, streamed reply and panel dismissal passed");
      interruptTest = true;
      await js(`(() => {
        window.testPlays = [];
        Object.defineProperty(window.XCProvider,"hasSpeech",{get:()=>true});
        const voice = document.querySelector("#voice-choice");
        voice.value="gemini:Charon";
        voice.dispatchEvent(new Event("change"));
        window.xcNeuralSpeech.play = async t => { testPlays.push(t); return new Promise(() => {}); };
        window.xcNeuralSpeech.stop = () => { if(testPlays.length) window.cancelled = true; };
      })()`);
      await click('[data-nav="chat"]');
      await click('[data-prompt]');
      await click('[data-nav="assistant"]');
      await until('document.querySelector("#voice-status").textContent==="SPEAKING"');
      await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
      await until('document.querySelector(".voice-card").offsetWidth===innerWidth && document.querySelector(".voice-card").offsetHeight===innerHeight && document.querySelector("#orb-stage").dataset.mode==="speaking"');
      page.invalidate();
      await page.capturePage();
      await pause(420);
      fs.writeFileSync(path.join(dir,"speaking.png"),(await page.capturePage()).toPNG());
      await until('document.querySelector("#mic-button").classList.contains("listening")');
      assert.equal(await js('document.querySelector("#interrupt-mode").value'),"finish");
      await click('[data-nav="settings"]');
      await js("window.testHidden=true;document.dispatchEvent(new Event('visibilitychange'));void 0");
      await pause(340);
      assert.ok(await js('!window.cancelled && testPlays.length===1 && document.querySelector("#mic-button").classList.contains("listening")'));
      await js("window.testHidden=false;document.dispatchEvent(new Event('visibilitychange'));void 0");
      await click('[data-nav="assistant"]');
      log('Speech survived Settings and a simulated hidden desktop renderer with listening active');
      const beforeSigh = apiCalls.length;
      await js("window.simulateVoice(.055)");
      await pause(1050);
      assert.ok(await js('!window.cancelled && document.querySelector("#voice-status").textContent==="SPEAKING"'));
      assert.equal(apiCalls.length,beforeSigh);
      assert.deepEqual(await js("testPlays"),["First sentence."]);
      log("Finish replies protected speech throughout a 550 ms microphone burst");
      await change("interrupt-mode","interrupt");
      log("Interrupting a spoken answer via a virtual microphone");
      await js("window.simulateVoice(.055)");
      await until('document.querySelector("#voice-status").textContent==="LISTENING"');
      await until('window.testPlays.length>=2');
      assert.ok(await js('window.cancelled === true'));
      assert.deepEqual(await js('window.testPlays'),["First sentence.", "Just two."]);
      log("AudioWorklet, interruption, queued playback cancellation and follow-up answer passed");
      await click('[data-nav="settings"]');
      await change("interrupt-mode","finish");
      await change("voice-choice","cloud:elevenlabs");
      await js('document.querySelector("#toast").classList.remove("visible"); void 0;');
      const problems = [];
      for (const width of [1366,1024,850,390,320]) {
        win.setFullScreen(false);
        win.setContentSize(width, width > 400 ? 768 : 844);
        await until("innerWidth==="+width);
        await pause(320);
        for (const size of ["large","xl"]) {
          await select(size);
          for (const view of ["assistant","chat","settings","activity"]) {
            await click('[data-nav="'+view+'"]');
            // Allow the hidden compositor to paint the new viewport, including its entry animation.
            await js('document.body.offsetHeight');
            await js('Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))).then(()=>true)');
            await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
            await pause(150);
            const stats = await js('(()=>{const visible=[...document.querySelectorAll("body *")].filter(e=>e.offsetWidth && e.offsetHeight && e.matches("input,button,select,.content-scroll,.view,.app-shell,.voice-card,.conversation-card,.settings-card,.mobile-nav,.topbar,.welcome-row,.conversation-heading,.orb-stage,.sidebar,.activity-panel,.settings-grid"));return {w:innerWidth,view:document.querySelector(".view:not(.hidden)").dataset.view,overflow:visible.filter(e=>e.scrollWidth>e.clientWidth+2 && !e.matches("input,select")).map(e=>e.className+":"+e.scrollWidth+"/"+e.clientWidth),font:getComputedStyle(document.querySelector(".message-bubble")).fontSize}})()');
            if (view==="assistant") {
              const issues=await checkHud();
              if(issues.length) {
                log(JSON.stringify({width,size,issues}));
                fs.writeFileSync(path.join(dir,"hud-"+width+"-"+size+".png"),(await page.capturePage()).toPNG());
                problems.push([view,width,size,issues]);
              }
              stats.orb = await js(`(()=>{
                const box = selector=>document.querySelector(selector).getBoundingClientRect();
                const ring = box('.ring-one'), mic = box('#mic-button'), caption = box('.orb-caption');
                const bounds = ['.voice-card','.voice-card-top','.orb-stage','.ring-one','.orb-caption','.voice-controls','#mic-button'].map(tag=>[tag, box(tag).top,box(tag).bottom]);
                return {dial:ring.width, center:ring.x+ring.width/2, bounds, innerHeight,
                  fits:ring.top>=0 && ring.bottom<=caption.top+1 && caption.bottom<=mic.top+2 && mic.bottom<=innerHeight &&
                    box('.voice-card').height===innerHeight && box('.voice-card').width===innerWidth &&
                    !box('.conversation-card').width};
              })()`);
            }
            log(view+" "+size+" "+JSON.stringify(stats));
            if(stats.overflow.length) problems.push([view,width,size,stats.overflow]);
            if ([1366,390,320].includes(width) && (size==="large" || width===320) && view!=="activity") {
              page.invalidate();
              await page.capturePage();
              await pause(300);
              const image = await page.capturePage();
              fs.writeFileSync(path.join(dir,view+"-"+width+"-"+size+".png"),image.toPNG());
            }
            if (stats.orb) {
              if(!stats.orb.fits || stats.orb.dial<=150 || Math.abs(stats.orb.center-stats.w/2)>=2)
                problems.push([view,width,size,"orb"]);
            }
          }
        }
      }
      assert.deepEqual(problems,[]);
      log("PASS");
      app.exit(0);
    } catch(error) {log(error.stack);app.exit(1);}
  });
});
app.whenReady().then(() => {
  session.defaultSession.fetch = mockGemini;
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({cancel: !/^(blob:)?http:\/\/127\.0\.0\.1:/.test(details.url)}));
});
setTimeout(() => {log("Timeout");app.exit(1);},400000);
require("../electron/main.cjs");
// Leave the native launcher out of the hidden UI test. No external applications
// or real notes should be opened while exercising the preload and web UI.
ipcMain.removeHandler("xc:device");
ipcMain.handle("xc:device", (_,action,value) => {
  deviceCalls.push([action,value]);
  return ["settings","google","youtube"].includes(action) ? "opened" : "editor";
});


