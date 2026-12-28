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
  grok: {key:"xai-placeholder-test-only", host:"api.grok.com",path:"responses",
    event:delta=>({type:"response.output_text.delta",delta})},
  anthropic: { key:"sk-ant-placeholder-test-only", host:"api.anthropic.com", path:"messages",
    event:text=>({type:"content_block_delta",delta:{type:"text_delta",text}}) }
};
const providers = Object.keys(fixtures);
const models = {models:["gemini-2.5-flash","gemini-2.5-flash-preview-tts"].map(name =>
  ({name:"models/"+name,supportedGenerationMethods:["generateContent"]}))};
const sse = (provider,text) => "data: "+JSON.stringify(fixtures[provider].event(text))+"\r\n\r\n";
function loadProvider(window, fetch) {
  source("providers.js", {window, fetch, AbortSignal, AbortController, DOMException,
    ReadableStream, Response, TextEncoder, TextDecoder, atob});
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
      assert.equal(headers.get("authorization"),["openai","grok"].includes(provider) ? "Bearer "+key : null);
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
      if (provider==="grok") {
        assert.equal(call.body.store,false);
        assert.equal(call.body.reasoning.effort,"none");
        assert.equal(call.body.input.at(-1).content,"Hello");
        assert.ok(!call.body.modalities);
      }
      if (!["anthropic","grok"].includes(provider)) {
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
  for(let i=0;i<14;i++)frame(0);
  assert.ok(audio===undefined);
  frame(0); // A very short interruption retains 300 ms of silence.
  assert.equal(audio.toString("ascii",0,4),"RIFF");
  assert.equal(audio.readUInt32LE(24),16000);
  assert.equal(audio.readUInt32LE(40),audio.length-44);
  assert.ok(audio.readInt16LE(audio.length-20*640)>1000);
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

test("Device speech starts on complete words before punctuation and preserves the streamed answer",async()=>{
  const spoken=[],messages=[];
  let finish;
  const window={XCProvider:{ready:true,chat:({onText})=>new Promise(resolve=>{
    onText('Solar panels convert sunlight into electrical ener');
    assert.deepEqual(spoken,['Solar panels convert sunlight into electrical']);
    onText('gy using semiconductors.');
    onText(' An example voltage is 3.');
    assert.equal(spoken.length,2);
    onText('75 volts.');
    finish=resolve;
  })}};
  source('turns.js',{window,AbortController});
  const turns=window.createXCTurns({stopSpeech:stub,removeTyping:stub,busy:stub,commit:stub,
    history:()=>[],fastVoice:()=>true,localAnswer:()=>'',
    add:(role,content)=>{const m={role,content};messages.push(m);return m;},
    typing:stub,render:stub,say:s=>spoken.push(s),error:assert.fail,name:()=>'Alex',connected:stub});
  const stream=turns.send('Explain solar panels');
  finish();
  await stream;
  assert.equal(spoken.join(' '),messages.at(-1).content);
  assert.equal(spoken[1],'energy using semiconductors.');
  assert.equal(spoken.at(-1),'An example voltage is 3.75 volts.');
});

test("Grok sends locally recognized text, omits audio and only forwards text delta events",async()=>{
  const state=mockNative("xcDesktop");
  await state.client.connect("XAI_API_KEY="+fixtures.grok.key,true,"grok");
  state.bridge.transcribeWav=async()=>"What is a parsec?";
  const answer=[];
  await ask(state.client,{question:"",audio:"never-send-audio",onText:t=>answer.push(t)});
  const payload=state.calls.at(-1).body;
  assert.equal(payload.input.at(-1).content,"What is a parsec?");
  assert.ok(!JSON.stringify(payload).includes("never-send-audio"));
  assert.deepEqual(answer,["What is a parsec?\n","OK"]);
});

for (const [name,key,host,header] of [
  ["grok","XAI_API_KEY=xai-12345678901234567890","api.grok.com","authorization"],
  ["elevenlabs","ELEVENLABS_API_KEY=sk_12345678901234567890","api.elevenlabs.io","xi-api-key"],
  ["fish","FISH_API_KEY=fish12345678901234567890","api.fish.audio","authorization"]
]) {
  test(name+" voice keeps its key isolated, protects failed replacements and validates voice IDs",async()=>{
    const calls=[],stored=new Map();
    const client=loadProvider({xcDesktop:{
      saveApiKey:(provider,value)=>{stored.set(provider,value);return true;},
      readApiKey:provider=>stored.get(provider)
    }},async(url,opts)=>{
      calls.push({url,opts});
      return new Response(Uint8Array.of(0,128,255,77));
    });
    const signal=new AbortController().signal;
    const expected=key.split("=")[1], test=k=>client.testVoice(name,k,"",signal,async bytes=>{
      assert.deepEqual([...new Uint8Array(bytes)],[0,128,255,77]);
      return {duration:1};
    });
    await test(key);
    assert.equal(stored.get(name),expected);
    await assert.rejects(test("GEMINI_API_KEY="+fixtures.gemini.key),/provider/);
    await assert.rejects(client.voiceStream(name,"text","../../other",signal),/voice ID/);
    assert.equal(calls.length,1);
    await assert.rejects(client.testVoice(name,key+"X","",signal,async()=>null),/playable/);
    assert.equal(stored.get(name),expected);
    assert.equal(client.ready,false);
    const response=await client.voiceStream(name,"Sample text","",signal);
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[0,128,255,77]);
    const {url,opts}=calls.at(-1);
    assert.equal(new URL(url).host,host);
    assert.equal(new Headers(opts.headers).get(header),(header==="authorization"?"Bearer ":"")+expected);
    assert.equal(JSON.parse(opts.body).text,"Sample text");
    assert.equal(opts.redirect,"error");
    assert.ok(!url.includes(expected) && !opts.body.includes(expected));
    await client.forget(name);
    await assert.rejects(client.voiceStream(name,"text","",signal),/settings/);
    assert.equal(stored.get(name),"");
  });
}

test("Finish replies ignores breaths and drops their pre-roll, then captures the next question",async()=>{
  let port,locked=true,starts=0,clip;
  class Context{
    sampleRate=16000;
    audioWorklet={addModule:async()=>{}};
    resume=async()=>{};close=async()=>{};
    createMediaStreamSource(){return {connect:stub};}
    createBiquadFilter(){return {frequency:{},connect:stub};}
    createGain(){return {gain:{},connect:stub};}
  }
  class Input{constructor(){port=this.port={}} connect(node){return node;} disconnect=stub;}
  const window={addEventListener:stub,XCProvider:{ready:true,provider:"gemini"}};
  const navigator={mediaDevices:{getUserMedia:async()=>({getAudioTracks:()=>[{}],getTracks:()=>[]})}};
  source("voice.js",{window,navigator,AudioContext:Context,AudioWorkletNode:Input,TextEncoder,btoa});
  const mic=window.createXCVoiceInput({isSpeaking:()=>locked,protectedReply:()=>locked,onState:stub,
    onStart:()=>starts++,onError:assert.fail,onAudio:audio=>clip=Buffer.from(audio,"base64")});
  await mic.start();
  const frame=v=>port.onmessage({data:new Float32Array(320).fill(v)});
  for(let i=0;i<48;i++)frame(.13*Math.sin(i*Math.PI/48));
  for(let i=0;i<18;i++)frame(0);
  assert.equal(starts,0);
  locked=false;
  for(let i=0;i<6;i++)frame(0);
  for(let i=0;i<25;i++)frame(.027);
  for(let i=0;i<18;i++)frame(0);
  assert.equal(starts,1);
  assert.ok(clip?.length>44);
  assert.equal(clip.readInt16LE(44),0);
  mic.cancel();
});

for (const platform of ["xcDesktop","xcAndroid"]) {
  test(platform+" retains ten Gemini slots and sends only the selected credential", async()=>{
    const state=mockNative(platform),{client,calls,saved}=state;
    const keys=Array.from({length:10},(_,i)=>fixtures.gemini.key+"-000"+i);
    saved.set("gemini",keys[0]); // previous release
    await client.connect("",false,"gemini");
    const progress=[];
    await client.connect(keys.slice(1).map(k=>"GEMINI_API_KEY="+k).join("\r\n"),true,"gemini",undefined,
      (i,n)=>progress.push([i,n]));
    assert.deepEqual(progress.at(-1),[9,9]);
    const info=await client.keyInfo("gemini");
    assert.equal(info.entries.length,10);
    assert.equal(info.selected,2);
    assert.ok(!JSON.stringify(info).includes("placeholder"));
    await client.connect("",true,"gemini",10);
    await ask(client,{question:"What is gold?"});
    assert.equal(calls.at(-1).key,keys[9]);
    assert.ok(!JSON.stringify(calls.at(-1).body).includes("placeholder"));
    const previous=saved.get("gemini"), count=calls.length;
    await assert.rejects(client.connect("AIza-extra-placeholder-key",true),/10 keys/);
    await assert.rejects(client.connect([keys[2],keys[2]].join("\n"),true),/twice/);
    await assert.rejects(client.connect(keys[2]+"\nOPENAI_API_KEY="+fixtures.openai.key,true),/provider/);
    assert.equal(calls.length,count);
    assert.equal(previous,saved.get("gemini"));
    const restored=mockNative(platform);
    restored.saved.set("gemini",previous);
    await restored.client.connect("",false);
    assert.equal(restored.calls.at(-1).key,keys[9]);
    assert.equal(await restored.client.forget("gemini",3),false);
    assert.equal(restored.client.ready,true);
    assert.equal((await restored.client.keyInfo("gemini")).entries.length,9);
    assert.equal(await restored.client.forget("gemini",10),true);
    assert.equal(restored.client.ready,false);
    assert.equal(await restored.client.connect("",false),null);
    await restored.client.connect("",true,"gemini",1);
    assert.equal(restored.calls.at(-1).key,keys[0]);
    assert.ok(calls.every(c=>keys.includes(c.key)));
  });
}
test("A rejected final key or unsuccessful write preserves the previous working key",async()=>{
  const {client,bridge,calls,saved}=mockNative("xcDesktop");
  const original=fixtures.openai.key;
  await client.connect(original,true,"openai");
  const stateKey=original+"-invalid";
  const rejected=mockNative("xcDesktop");
  await rejected.client.connect(original,true,"openai");
  const send=rejected.bridge.aiRequest;
  rejected.bridge.aiRequest=(...args)=>{
    rejected.status=args[3]===stateKey?401:200;
    send(...args);
  };
  await assert.rejects(rejected.client.connect(original+"-other\n"+stateKey,true,"openai"),
    e=>/Key 2 of 2/.test(e.message) && !e.message.includes(original));
  assert.equal(rejected.saved.get("openai"),original);
  await ask(rejected.client);
  assert.equal(rejected.calls.at(-1).key,original);
  bridge.saveApiKey=()=>false;
  await assert.rejects(client.connect(original+"-next",true,"openai"),/unchanged/);
  await ask(client);
  assert.equal(calls.at(-1).key,original);
  assert.equal(saved.get("openai"),original);
});
test("Grok speech reuses only the selected chat key after a restart",async()=>{
  const storage=new Map(),calls=[];
  const bridge={readApiKey:p=>storage.get(p),saveApiKey:(p,v)=>{storage.set(p,v);return true;}};
  const service=()=>loadProvider({xcDesktop:bridge},async(url,opts)=>{
    calls.push(opts.headers.Authorization);
    return url.endsWith("/tts") ? new Response(Uint8Array.of(1,2,3)) : new Response(sse("grok","OK"));
  });
  const a=fixtures.grok.key,b=a+"-other";
  const first=service();
  await first.connect(a+"\n"+b,true,"grok");
  await first.connect("",true,"grok",2);
  const restored=service(),signal=new AbortController().signal;
  await restored.voiceStream("grok","Test","",signal);
  assert.equal(calls.at(-1),"Bearer "+b);
  await restored.testVoice("grok",b,"",signal,async()=>({duration:1}));
  assert.equal((await restored.keyInfo("grok")).entries.length,2);
  await restored.forget("grok");
  assert.equal((await restored.keyInfo("grok")).entries.length,1);
  await assert.rejects(restored.voiceStream("grok","Test","",signal),/settings/);
});
test("Browser keys remain session-only and each provider gets the detail instruction",async()=>{
  const calls=[];
  const client=loadProvider({},async(url,opts)=>{
    if (url.includes("models?"))return Response.json(models);
    const provider=providers.find(p=>fixtures[p].host===new URL(url).host);
    calls.push(JSON.parse(opts.body));
    return new Response(sse(provider,"OK"));
  });
  for (const p of providers) {
    await client.connect(fixtures[p].key+"\n"+fixtures[p].key+"-two",true,p);
    await client.connect("",true,p,2);
    assert.equal((await client.keyInfo(p)).selected,2);
    await ask(client,{question:"What is gold?"});
    const payload=JSON.stringify(calls.at(-1));
    assert.match(payload,/thorough explanation by default/);
    assert.match(payload,/concrete everyday examples/);
    assert.match(payload,/explicit requests for a short answer/);
    assert.doesNotMatch(payload,/Give details when asked/);
  }
  assert.equal(client.persistent,false);
  assert.equal((await loadProvider({}).keyInfo("gemini")).entries.length,0);
});
test("A multi-paragraph gold explanation starts speaking before completion and reaches the final sentence", async()=>{
  const spoken=[],messages=[];
  const answer=[
    "Gold is a metallic element with the chemical symbol Au and atomic number 79. Its distinctive yellow color makes it easy to recognize.",
    "Pure gold is soft and easy to shape. A goldsmith can turn a small piece into a thin sheet of gold leaf or draw it out into a fine wire.",
    "Gold resists corrosion. That is why manufacturers use thin gold coatings on some electrical contacts, where a reliable connection matters over time.",
    "Gold purity is measured in karats. An 18 karat ring contains 75 percent gold by mass. The other metals can make the ring harder and change its color."
  ].join("\n\n");
  const window={XCProvider:{ready:true,chat:async({onText})=>{
    for (let i=0;i<answer.length;i+=17){
      onText(answer.slice(i,i+17));
      if(i===102)assert.ok(spoken.length);
    }
  }}};
  source("turns.js",{window,AbortController});
  const turns=window.createXCTurns({stopSpeech:stub,removeTyping:stub,busy:stub,commit:stub,
    history:()=>[],fastVoice:()=>true,localAnswer:()=>'',
    add:(role,content)=>{const m={role,content};messages.push(m);return m;},
    typing:stub,render:stub,say:s=>spoken.push(s),error:assert.fail,name:()=>'Alex',connected:stub});
  await turns.send("What is gold?");
  assert.equal(messages.at(-1).content,answer);
  assert.equal(spoken.join(" ").replace(/\s+/g," "),answer.replace(/\s+/g," "));
});

for(const id of providers)test(id+" shares one approved still only with the selected provider",async()=>{
  const image="ZXhhbXBsZS1qaXBlZw==",payload=JSON.stringify({answer:"One label",objects:[]});
  let images=0;
  const ai=loadProvider({},async(url,opts)=>{
    if(url.includes('models?'))return Response.json(models);
    if(opts.body.includes(image)){
      images++;assert.equal(new URL(url).host,fixtures[id].host);
      assert.ok(opts.body.includes('Read the label'));
      assert.ok(!opts.body.includes(fixtures[id].key));
      if(id==='gemini')return Response.json(fixtures[id].event(payload));
      return new Response(sse(id,payload));
    }
    return new Response(sse(id,'OK'));
  });
  await ai.connect(fixtures[id].key,true,id);
  const signal=new AbortController().signal;
  await assert.rejects(ai.visionFrame(image,'Read the label','',signal,'other'));
  assert.equal(images,0);
  const result=await ai.visionFrame(image,'Read the label','',signal,id);
  assert.equal(result.answer,'One label');assert.equal(images,1);
});
