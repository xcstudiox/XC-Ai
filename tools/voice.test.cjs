const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function source(name, sandbox) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../www",name),"utf8"), sandbox);
}
const stub = () => {};
// Only placeholder credentials and in-memory transports are available in the VM.
const fixtures = {
  gemini: { key:"AIza-placeholder-test-only", host:"generativelanguage.googleapis.com",
    path:"models/gemini-2.5-flash:streamGenerateContent?alt=sse",
    event:text=>({candidates:[{content:{parts:[{text}]}}]}) },
  openai: { key:"sk-proj-placeholder-test-only", host:"api.openai.com", path:"chat/completions",
    event:text=>({choices:[{delta:{content:text}}]}) },
  anthropic: { key:"sk-ant-placeholder-test-only", host:"api.anthropic.com", path:"messages",
    event:text=>({type:"content_block_delta",delta:{type:"text_delta",text}}) }
};
const providers = Object.keys(fixtures);
const models = {models:["gemini-2.5-flash","gemini-2.5-flash-preview-tts"].map(name =>
  ({name:"models/"+name,supportedGenerationMethods:["generateContent"]}))};
const sse = (provider,text) => "data: "+JSON.stringify(fixtures[provider].event(text))+"\r\n\r\n";
function loadProvider(window, fetch) {
  source("providers.js", {window, fetch, AbortSignal, AbortController, DOMException,
    ReadableStream, Response, TextEncoder, TextDecoder});
  return window.XCProvider;
}
function ask(client, options = {}) {
  return client.chat({history:[], name:"Sam", question:"Hello", onText:stub,
    signal:new AbortController().signal, ...options});
}

for (const provider of providers) {
  test(provider+" browser uses only its own authentication and streams split UTF-8", async () => {
    const {key, host, path} = fixtures[provider];
    const requests = [];
    const client = loadProvider({}, async (url, options) => {
      requests.push({url,options});
      if (url.includes("models?")) return Response.json(models);
      const events = sse(provider,"Hello, ")+sse(provider,"世界!")+"data: [DONE]\n\n";
      return new Response(new ReadableStream({start(controller) {
        for (const byte of new TextEncoder().encode(events)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      }}));
    });
    await client.connect(key,true,provider);
    const chunks = [];
    await ask(client,{onText:text=>chunks.push(text)});
    assert.deepEqual(chunks,["Hello, ","世界!"]);
    assert.equal(requests.filter(r=>r.url.endsWith("/"+path)).length,2);
    for (const {url,options} of requests) {
      assert.equal(new URL(url).origin,"https://"+host);
      assert.ok(!url.includes(key) && !options.body?.includes(key));
      assert.equal(options.redirect,"error");
      const headers = new Headers(options.headers);
      assert.equal(headers.get("authorization"),provider==="openai" ? "Bearer "+key : null);
      assert.equal(headers.get("x-api-key"),provider==="anthropic" ? key : null);
      assert.equal(headers.get("x-goog-api-key"),provider==="gemini" ? key : null);
    }
  });
}

function mockNative(platform) {
  const saved = new Map(), calls = [], cancelled = [];
  let deliver;
  const bridge = {
    readApiKey:provider=>saved.get(provider),
    saveApiKey(provider,key) { saved.set(provider,key); return true; },
    cancelGeminiRequest:id=>cancelled.push(id),
    aiRequest(id,provider,path,key,body) {
      const send = (type,fields)=>deliver({id,type,...fields});
      const call = {id,provider,path,key,body:body && JSON.parse(body),
        data:text=>send("data",{text}), end:()=>send("end")};
      calls.push(call);
      if (path.startsWith("models?")) {
        send("headers",{status:200});
        call.data(JSON.stringify(models));
        return call.end();
      }
      send("headers",{status:state.status});
      if (state.status!==200) {
        call.data(JSON.stringify({error:{message:"Invalid "+key}}));
        return call.end();
      }
      if (state.hold) return;
      const event = sse(provider,"OK");
      call.data(event.slice(0,9));
      call.data(event.slice(9));
      call.end();
    }
  };
  const state = {bridge, calls, cancelled, saved, status:200, hold:false};
  const window = {[platform]:bridge};
  if (platform==="xcDesktop") bridge.onGeminiEvent = route=>{deliver=route;};
  else window.addEventListener = (name,route)=>{
    assert.equal(name,"xc-gemini");
    deliver = detail=>route({detail});
  };
  state.client = loadProvider(window);
  return state;
}

for (const platform of ["xcDesktop","xcAndroid"]) {
  test(platform+" verifies each provider through its chat stream and isolates credentials and history", async () => {
    const {client,saved,calls} = mockNative(platform);
    const history = providers.map(provider=>({role:"user",provider,content:"private-"+provider}));
    history.push({role:"user",content:"local-only",local:true});
    for (const provider of providers) {
      const {key,path} = fixtures[provider];
      await client.connect('export '+provider.toUpperCase()+'_API_KEY="'+key+'"',true,provider);
      assert.equal(client.provider,provider);
      assert.equal(client.hasSpeech,provider==="gemini");
      assert.equal(saved.get(provider),key);
      assert.equal(calls.at(-1).path,path);
      assert.ok(JSON.stringify(calls.at(-1).body).includes("Reply with only OK."));
      const chunks = [];
      await ask(client,{history,onText:text=>chunks.push(text)});
      assert.deepEqual(chunks,["OK"]);
      const call = calls.at(-1);
      assert.equal(call.path,path);
      const payload = JSON.stringify(call.body);
      for (const id of providers) assert.equal(payload.includes("private-"+id),id===provider);
      assert.ok(!payload.includes("local-only"));
      if (provider!=="gemini") assert.equal(call.body.stream,true);
      if (provider!=="anthropic") {
        await ask(client,{question:"",audio:"mock-input"});
        const body = calls.at(-1).body;
        if (provider==="gemini") {
          assert.deepEqual(body.contents.at(-1).parts[0].inlineData,{mimeType:"audio/wav",data:"mock-input"});
        } else {
          assert.deepEqual(body.messages.at(-1).content[0].input_audio,{format:"wav",data:"mock-input"});
        }
      }
    }
    await client.connect("",true,"openai");
    assert.equal(calls.at(-1).key,fixtures.openai.key);
    await client.forget("gemini");
    assert.equal(saved.get("gemini"),"");
    assert.equal(client.provider,"openai");
    await client.forget();
    assert.equal(client.ready,false);
    assert.equal(saved.get("anthropic"),fixtures.anthropic.key);
    for (const {provider,key,path,body} of calls) {
      assert.equal(key,fixtures[provider].key);
      assert.ok(!path.includes(key) && !JSON.stringify(body).includes(key));
    }
  });

  test(platform+" cancels malformed SSE and interrupted streams and ignores late chunks", async () => {
    const state = mockNative(platform);
    const {client,calls,cancelled} = state;
    await client.connect(fixtures.openai.key,true,"openai");
    state.hold = true;
    const malformed = ask(client);
    const badCall = calls.at(-1);
    badCall.data("data: {broken-private-body}\n\n");
    await assert.rejects(malformed,/reply was interrupted/);
    assert.deepEqual(cancelled,[badCall.id]);
    const chunks = [];
    const controller = new AbortController();
    const pending = ask(client,{signal:controller.signal,onText:text=>chunks.push(text)});
    const current = calls.at(-1);
    current.data(sse("openai","First"));
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(chunks,["First"]);
    controller.abort();
    await assert.rejects(pending,{name:"AbortError"});
    assert.deepEqual(cancelled,[badCall.id,current.id]);
    state.hold = false;
    const next = ask(client,{onText:text=>chunks.push(text)});
    current.data(sse("openai","Should never arrive"));
    current.end();
    await next;
    assert.deepEqual(chunks,["First","OK"]);
  });
}

test("Claude uses the local transcript and never sends cancelled speech or raw audio", async () => {
  const {bridge,client,calls} = mockNative("xcDesktop");
  await client.connect(fixtures.anthropic.key,true,"anthropic");
  const output = [];
  const options = {audio:"mock-voice-input", question:"", onText:text=>output.push(text)};
  bridge.transcribeWav = async input => {
    assert.equal(input,options.audio);
    return "Hello XC";
  };
  await ask(client,options);
  assert.deepEqual(output,["Hello XC\n","OK"]);
  assert.equal(calls.at(-1).body.messages.at(-1).content,"Hello XC");
  assert.ok(!JSON.stringify(calls.at(-1)).includes(options.audio));
  const count = calls.length;
  const controller = new AbortController();
  let finish, cancelled = false;
  bridge.transcribeWav = () => new Promise(resolve=>{finish=resolve;});
  bridge.cancelTranscription = () => {cancelled=true;};
  const pending = ask(client,{...options,signal:controller.signal});
  controller.abort();
  finish("Late transcript");
  await pending;
  assert.ok(cancelled);
  assert.equal(calls.length,count);
  assert.deepEqual(output,["Hello XC\n","OK"]);

  const phone = mockNative("xcAndroid");
  await phone.client.connect(fixtures.anthropic.key,true,"anthropic");
  const before = phone.calls.length;
  await assert.rejects(ask(phone.client,options),/speech recognition/);
  assert.equal(phone.calls.length,before);
});

test("Wrong pasted credentials never leave the client and a failed test preserves the active key", async () => {
  const state = mockNative("xcDesktop");
  const {client,saved,calls} = state;
  await assert.rejects(client.connect("bad",true),/full key/);
  await assert.rejects(client.connect("OPENAI_API_KEY="+fixtures.openai.key,true,"gemini"),/provider/);
  for (const provider of providers) {
    for (const other of providers.filter(id=>id!==provider)) {
      await assert.rejects(client.connect(fixtures[other].key,true,provider),/provider/);
    }
  }
  assert.equal(calls.length,0);
  await client.connect("CLAUDE_API_KEY="+fixtures.anthropic.key,true,"anthropic");
  state.status = 403;
  await assert.rejects(client.connect("sk-ant-test-invalid-replacement",true,"anthropic"),err=>
    /rejected/.test(err.message) && !err.message.includes("sk-ant-"));
  state.status = 429;
  await assert.rejects(client.connect(fixtures.openai.key,true,"openai"),/quota/);
  assert.equal(saved.size,1);
  assert.equal(saved.get("anthropic"),fixtures.anthropic.key);
  assert.equal(client.provider,"anthropic");
  state.status = 200;
  await ask(client);
  assert.equal(calls.at(-1).key,fixtures.anthropic.key);
});
test("Echo-cancelled input stays active during playback and includes the beginning of the interruption", async () => {
  let port, starts = 0, audio, enabled = true, stopped = false, streamOptions;
  const levels = [];
  class FakeContext {
    sampleRate = 16000;
    audioWorklet = {addModule: async () => {}};
    resume() {} async close() {}
    createMediaStreamSource() {return {connect:stub};}
    createBiquadFilter() {return {frequency:{},connect:stub};}
    createGain() {return {gain:{},connect:stub};}
  }
  class Input { constructor() {port = this.port={};} connect(node){return node;} disconnect() {} }
  const window = { addEventListener:stub, XCProvider:{ready:true,provider:"gemini"} };
  const navigator = {mediaDevices:{getUserMedia:async opts => {
    streamOptions = opts;
    return {getAudioTracks:()=>[{}],getTracks:()=>[{stop:()=>{stopped=true;}}]};
  }}};
  source("voice.js",{window,navigator,AudioContext:FakeContext,AudioWorkletNode:Input,TextEncoder,btoa});
  const input=window.createXCVoiceInput({isSpeaking:()=>enabled, onState:stub, onError:assert.fail,
    onLevel:level=>levels.push(level),
    onStart:()=>{starts++;enabled=false;},onAudio:value=>audio=Buffer.from(value,"base64")});
  await input.start();
  assert.ok(streamOptions.audio.echoCancellation);
  const frame = level => port.onmessage({data:new Float32Array(320).fill(level)});
  for(let i=0;i<100;i++)frame(.0003);
  assert.equal(levels.at(-1),0);
  frame(.1);
  const loud = levels.at(-1);
  for(let i=0;i<30;i++)frame(.0003);
  assert.equal(starts,0);
  for(let i=0;i<4;i++)frame(.04);
  assert.equal(starts,0);
  frame(.04); // Five 20 ms frames interrupt playback.
  assert.ok(0 < levels.at(-1) && levels.at(-1) < loud && loud <= 1);
  assert.equal(starts,1);
  assert.ok(input.active);
  for(let i=0;i<15;i++)frame(0);
  assert.equal(audio,undefined);
  frame(0); // A very short interruption retains 320 ms of silence.
  assert.equal(audio.toString("ascii",0,4),"RIFF");
  assert.equal(audio.readUInt32LE(24),16000);
  assert.equal(audio.readUInt32LE(40),audio.length-44);
  assert.ok(audio.readInt16LE(audio.length-21*640)>1000);
  assert.equal(levels.at(-1),0);
  frame(.08);
  assert.ok(levels.at(-1)>0);
  input.cancel();
  frame(.08);
  assert.equal(levels.at(-1),0);
  assert.ok(stopped);
  assert.equal(input.active,false);
});

test("Android recognition clears its level on completion and ignores late events", async () => {
  let emit;
  const levels = [];
  const window = {xcAndroid:{startListening:stub,cancelListening:stub},
    addEventListener(name,callback) { if(name==="xec-speech") emit=detail=>callback({detail}); }};
  source("voice.js",{window,navigator:{}});
  const input = window.createXCVoiceInput({onLevel:v=>levels.push(v),onState:stub,onError:assert.fail});
  await input.start();
  emit({type:"level",text:"0.75"});
  emit({type:"end"});
  emit({type:"level",text:"0.5"});
  assert.deepEqual(levels,[.75,0]);
});

for (const kind of ["Gemini","recording"]) {
  test(kind+" playback level follows the source and resets on stop or completion", async () => {
    let amplitude = 0, active, disconnected = 0;
    const output = {};
    class Context {
      state = "running";
      destination = output;
      resume() {}
      decodeAudioData() {return {};}
      createBuffer() {return {getChannelData:()=>new Float32Array(1)};}
      createAnalyser() {return {getFloatTimeDomainData:samples=>samples.fill(amplitude)};}
      createBufferSource() {
        return active = {outputs:[],start:stub,stop:stub,connect(node){this.outputs.push(node);},
          disconnect(){disconnected++;}};
      }
    }
    const window = {addEventListener:stub,XCProvider:{hasSpeech:true,speech:async()=>"AAA="}};
    const element = () => ({value:"",append:stub,replaceChildren:stub,addEventListener:stub,
      setAttribute:stub,querySelector:element,querySelectorAll:()=>[element(),element()]});
    const document = {createElement:element,addEventListener:stub};
    const sandbox = {window,document,AudioContext:Context,AbortController,atob};
    source("voice.js",sandbox);
    source(kind==="Gemini" ? "neural.js" : "recordings.js",sandbox);
    const player = window.xcNeuralSpeech || window.createXCRecordings({
      root:element(),showToast:assert.fail,load:()=>[{text:"clip",type:"audio/wav",data:"AAA="}]
    });
    const play = () => kind==="Gemini" ? player.play("clip","Kore",1) : player.play("clip",stub);
    assert.equal(player.level,0);
    const first = play();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(active.outputs[0],output);
    assert.ok(active.outputs[1].getFloatTimeDomainData);
    assert.equal(player.level,0);
    amplitude = .03;
    const quiet = player.level;
    amplitude = .14;
    assert.ok(quiet>0 && quiet<player.level && player.level<1);
    amplitude = .8;
    assert.equal(player.level,1);
    player.stop();
    await first;
    assert.equal(player.level,0);
    const second = play();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(player.level,1);
    active.onended();
    await second;
    assert.equal(player.level,0);
    assert.equal(disconnected,2);
  });
}
test("New speech aborts the old stream, discards stale chunks, and answers only the new turn",async()=>{
  const messages=[],spoken=[],requests=[];
  const window={XCProvider:{ready:true,provider:"gemini",chat:options=>new Promise(resolve=>requests.push({...options, resolve}))}};
  source("turns.js",{window,AbortController});
  const turns=window.createXCTurns({stopSpeech:()=>{spoken.length=0;},removeTyping:stub,busy:stub,commit:stub,
    history:()=>messages.slice(),localAnswer:()=>"",add:(role,content)=>{let m={role,content};messages.push(m);return m;},
    typing:stub,render:stub,say:t=>spoken.push(t),error:assert.fail,name:()=>"Sam",connected:stub});
  const first=turns.send("Tell me a story");
  requests[0].onText("Once upon a time. ");
  assert.equal(spoken.length,1);
  turns.interrupt();
  assert.ok(requests[0].signal.aborted);
  assert.equal(spoken.length,0);
  const second=turns.send("","voice-data");
  requests[0].onText("This must never play.");
  requests[0].resolve();
  await first;
  requests[1].onText("What's two ");
  requests[1].onText("plus two?\nFour.");
  requests[1].resolve();
  await second;
  assert.deepEqual(spoken,["Four."]);
  assert.deepEqual(messages.slice(-2).map(m=>m.content),["What's two plus two?","Four."]);
});
test("Stopping Gemini playback releases the queued audio and prevents late output", async () => {
  let resolveAudio, started = 0, stopped = 0;
  class Context {
    state="running";
    createBuffer(){return {getChannelData:()=>new Float32Array(1)};}
    createBufferSource(){return {connect:stub,disconnect:stub,start:()=>started++,stop:()=>stopped++};}
  }
  const window = {XCProvider:{hasSpeech:true,speech:()=>new Promise(r=>{resolveAudio=r;})}};
  source("neural.js",{window,AudioContext:Context,AbortController,atob});
  const player=window.xcNeuralSpeech;
  const first=player.play("first","Kore",1);
  player.stop();
  resolveAudio("AAA=");
  await first;
  assert.equal(started,0);
  const second=player.play("second","Kore",1);
  resolveAudio("AAA=");
  await new Promise(resolve=>setImmediate(resolve));
  player.stop();
  await second;
  assert.deepEqual([started,stopped],[1,1]);
});

test("Input goes live only on audio frames, retries a stalled driver and falls back to the system mic",async()=>{
  let guard, port, stopped=0, now=1000, id, retry=0;
  const states=[];
  const window={XCProvider:{ready:true},addEventListener:stub,setInterval:fn=>{guard=fn;return 12;},
    clearInterval:()=>{guard=null;}};
  const navigator={mediaDevices:{enumerateDevices:async()=>[],
    getUserMedia:async ({audio})=>{
      id=audio.deviceId;
      const track={stop(){stopped++;}};
      return {getTracks:()=>[track],getAudioTracks:()=>[track]};
    }}};
  class Context {
    sampleRate=16000;audioWorklet={addModule:stub};resume(){}async close(){}
    createMediaStreamSource(){return {connect:stub};}
    createBiquadFilter(){return {frequency:{},connect:stub};}
    createGain(){return {gain:{},connect:stub};}
  }
  class Node {constructor(){port=this.port={};}connect(node){return node;}disconnect(){}}
  source("voice.js",{window,navigator,AudioContext:Context,AudioWorkletNode:Node,Date:{now:()=>now}});
  const input=window.createXCVoiceInput({onState:s=>states.push(s),isSpeaking:()=>false,
    inputLabel:()=>"Unplugged mic",onError:(message,canRetry)=>{if(canRetry)retry++;}});
  await input.start();
  assert.equal(id,undefined);
  assert.deepEqual(states,["starting"]);
  for(let i=0;i<8;i++){
    now+=1000;
    port.onmessage({data:new Float32Array(320)});
    guard();
  }
  assert.deepEqual(states,["starting","listening"]);
  assert.equal(stopped,0);
  now+=4000;
  guard();
  assert.equal(guard,null);
  assert.equal(stopped,1);
  assert.equal(retry,1);
  assert.equal(input.active,false);
  await input.start();
  port.onmessage({data:new Float32Array(320)});
  assert.equal(states.at(-1),"listening");
  input.cancel();
  assert.equal(guard,null);
});

test("Bundled reactor has an aligned loop, ducks during speech, and mutes outside voice mode",async()=>{
  const wav=fs.readFileSync(path.join(__dirname,"../www/assets/reactor.wav"));
  assert.equal(wav.toString("ascii",8,12),"WAVE");
  assert.equal(wav.readUInt32LE(24),24000);
  assert.equal(wav.readUInt32LE(40),wav.length-44);
  assert.ok(Math.abs(wav.readInt16LE(44+24000*2*3)-wav.readInt16LE(wav.length-2))<180);
  const mute={addEventListener(_,fn){this.commit=fn;}};
  const input={dataset:{mix:"voice"},nextElementSibling:{},addEventListener(_,fn){this.commit=fn;}};
  const stage={dataset:{mode:"idle"}},document={body:{dataset:{screen:"voice"}},addEventListener:stub,
    querySelectorAll:()=>[input],querySelector:()=>mute};
  let observer,change,saved,muted=false;
  const sources=[],gains=[];
  const param=()=>({setTargetAtTime(v){this.value=v;},setValueAtTime:stub,linearRampToValueAtTime:stub,
    exponentialRampToValueAtTime:stub,cancelScheduledValues:stub});
  class Context {
    state="running";currentTime=0;sampleRate=24000;decodeAudioData(){return wav;}
    createGain(){const gain=param();gains.push(gain);return {gain,connect:stub};}
    createOscillator(){return this.createBufferSource();}
    createBiquadFilter(){return {frequency:param(),Q:param(),connect:stub};}
    createBuffer(){return {getChannelData:()=>new Float32Array(128)};}
    createBufferSource(){
      const n={start:stub,stop:stub,connect:stub,playbackRate:param(),frequency:param()};
      sources.push(n);return n;
    }
  }
  const window={dispatchEvent:()=>muted=true},choice={value:"quiet",addEventListener:(_,fn)=>{change=fn;}};
  source("reactor.js",{window,document,Event,AudioContext:Context,fetch:async()=>({ok:true,arrayBuffer:async()=>wav}),
    MutationObserver:class {constructor(fn){observer=fn;}observe(){}},setTimeout:stub,clearTimeout:stub});
  const api=window.createXCReactor(stage,choice,v=>{saved=v;});
  await api.ready;
  assert.equal(sources.filter(s=>s.loop && s.loopStart===3).length,1);
  const [master,arc,air,ui,notify,voice]=gains,idle=arc.value;
  assert.ok(idle>0 && idle<1 && air.value>0);
  api.event("spark");
  const count=sources.length;
  api.event("spark");
  assert.equal(sources.length,count);
  for(const mode of ["speaking","listening"]) {
    stage.dataset.mode=mode;observer();
    assert.ok(arc.value<idle*.1 && air.value<idle*.1);
    assert.equal(voice.value,1);
  }
  stage.dataset.mode="thinking";observer();
  assert.ok(sources.length>count);
  document.hidden=true;observer();
  assert.equal(master.value,0);
  document.hidden=false;stage.dataset.mode="idle";observer();
  assert.equal(arc.value,idle);
  choice.value="off";change();
  assert.equal(saved,"off");
  assert.equal(air.value,0);
  assert.equal(arc.value,0);
  assert.ok(ui.value>0 && notify.value>0);
  input.value=50;input.commit();
  assert.equal(api.voiceVolume,.46);
  mute.checked=true;mute.commit();
  assert.ok(muted && !master.value && !api.voiceVolume);
});

test("First question waits for an in-flight saved connection, then speaks a clause before the stream ends",async()=>{
  const spoken=[],messages=[],requests=[],errors=[];
  let ready;
  const connected=new Promise(resolve=>{ready=resolve;});
  const window={XCProvider:{ready:false,provider:"gemini",chat:args=>new Promise(resolve=>requests.push({...args,resolve}))}};
  source("turns.js",{window,AbortController});
  const turns=window.createXCTurns({stopSpeech:stub,removeTyping:stub,busy:stub,commit:stub,
    connecting:()=>connected,history:()=>[],fastVoice:()=>true,localAnswer:()=>"",
    add:(role,content)=>{const item={role,content};messages.push(item);return item;},
    typing:stub,render:stub,say:t=>spoken.push(t),error:t=>errors.push(t),name:()=>"Alex",connected:stub});
  const first=turns.send("","audio");
  assert.equal(requests.length,0);
  window.XCProvider.ready=true;
  ready();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,1);
  requests[0].onText("Trans");
  requests[0].onText("cript: How do stars work?\nInside every star, ");
  assert.deepEqual(spoken,["Inside every star,"]);
  requests[0].onText("gravity compresses hot gas.");
  requests[0].resolve();
  await first;
  assert.deepEqual(spoken,["Inside every star,","gravity compresses hot gas."]);
  assert.deepEqual(messages.map(m=>m.content),["How do stars work?","Inside every star, gravity compresses hot gas."]);
  assert.deepEqual(errors,[]);
});

test("A transcript with no answer makes one text-only retry and never speaks the question",async()=>{
  const requests=[],spoken=[];
  const window={XCProvider:{ready:true,provider:"gemini",async chat(args) {
    requests.push(args);
    args.onText(args.audio ? "Transcript: Two plus two?\n":"Four.");
  }}};
  source("turns.js",{window,AbortController});
  const turns=window.createXCTurns({stopSpeech:stub,removeTyping:stub,busy:stub,commit:stub,
    history:()=>[],fastVoice:()=>true,localAnswer:()=>"",add:()=>({}),
    typing:stub,render:stub,say:t=>spoken.push(t),error:assert.fail,name:()=>"Alex",connected:stub});
  await turns.send("","wav");
  assert.deepEqual(spoken,["Four."]);
  assert.equal(requests.length,2);
  assert.equal(requests[1].question,"Two plus two?");
  assert.equal(requests[1].audio,undefined);
});

test("Voice uses advertised low-latency Gemini settings and keeps uploads short",async()=>{
  let body;
  const api=loadProvider({setTimeout,clearTimeout},async (url,options)=>{
    if(url.includes("models?"))return Response.json({models:["gemini-3.8-flash","gemini-3.5-flash-lite"].map(name=>({name,supportedGenerationMethods:["generateContent"]}))});
    body=JSON.parse(options.body);
    return new Response(sse("gemini","Transcript: Hello.\nHi!"));
  });
  await api.connect(fixtures.gemini.key,false,"gemini");
  const history=Array.from({length:16},(_,i)=>({provider:"gemini",role:i%2?"assistant":"user",content:"H".repeat(8000)}));
  await ask(api,{audio:"wav",history});
  assert.equal(api.model,"gemini-3.5-flash-lite");
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel,"MINIMAL");
  assert.ok(JSON.stringify(body.contents).length<13000);
});

test("A stalled provider before the first token times out and cancels the native request",async()=>{
  let timer,cleared=0,cancelled=0,deliver;
  const window={setTimeout(fn,ms){timer={fn,ms};return 1;},clearTimeout(){cleared++;},
    xcDesktop:{onGeminiEvent:fn=>{deliver=fn;},aiRequest:id=>deliver({id,type:"headers",status:200}),cancelGeminiRequest:()=>{cancelled++;}}};
  const api=loadProvider(window);
  await api.connect(fixtures.openai.key,false,"openai");
  const first=ask(api,{audio:"wav"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(timer.ms,15000);
  timer.fn();
  await assert.rejects(first,{name:"TimeoutError"});
  assert.equal(cancelled,1);
  assert.ok(cleared);
});
