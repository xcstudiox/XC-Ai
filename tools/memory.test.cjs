const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const path = require("node:path");
const fs = require("node:fs");
function source(name, window, extra={}) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../www", name), "utf8"), {
    window, AbortSignal, AbortController, DOMException, TextEncoder, TextDecoder, Response, ...extra
  });
}
const env = {};
source("memory.js",env);
const memory = env.XCMemory;
const item = (content, role="user", provider="gemini", local=false) =>
  ({role, provider, content, local, at:"2026-02-02T01:00:00.000Z"});
function history() {
  const messages = [
    item("Remember that my dog is named Pepper."),item("I’ll remember that.","assistant","gemini",true),
    item("My dog is named Rufus.","user","openai"),item("OK","assistant","openai"),
    item("Open Notes and type a private dictation","user","gemini",true),
    item("OPENAI_API_KEY=sk-placeholder-not-an-api-key"),item("Credential reply","assistant"),
    item("What did we decide to call the jet?"),item("We chose Starwing.","assistant")
  ];
  for (let i=0;i<75;i++) messages.push(item("Count to "+i),item("Result "+i,"assistant"));
  return messages;
}

test("A restart preserves explicit memories beyond the last 40 messages and isolates providers",()=>{
  const reloaded = JSON.parse(JSON.stringify(memory.snapshot(history())));
  assert.equal(reloaded.length,history().length-2);
  assert.doesNotMatch(JSON.stringify(reloaded), /sk-placeholder|Credential reply/);
  assert.equal(memory.recall(reloaded,"gemini","Hey XC, what did I tell you about my dog?"),"You said “my dog is named Pepper.”");
  assert.match(memory.recall(reloaded,"openai","What do you remember about me?"),/Rufus/);
  assert.match(memory.recall(reloaded,"gemini","What’s my dog’s name?"),/Pepper/);
  assert.equal(memory.recall(reloaded,"gemini","What is my cat’s name?"),"");
  assert.match(memory.recall(reloaded,"gemini","What did I ask last time?"),/Count to 74/);
  assert.equal(memory.recall([],"gemini","What did I tell you about my dog?"),"");
  assert.equal(memory.recall(reloaded,"gemini","What did we discuss about dictation?"),"");
});

test("Memory stays within the desktop state limit and retains newer corrections",()=>{
  const old = Array.from({length:2000},()=>item("\n".repeat(1000)));
  const messages = old.concat(history(),item("Remember that my dog is named Peppercorn now."));
  messages.push(item("My dog is named Atlas."));
  const saved = memory.snapshot(messages);
  assert.ok(saved.length <= 1200 && JSON.stringify(saved).length < 2000000);
  assert.match(memory.recall(saved,"gemini","What did I say about my dog?"),/Atlas/);
});

test("Cloud audio and typed requests include compact, unprivileged context in a single stream",async()=>{
  const calls=[];
  const window = {XCMemory:memory};
  source("providers.js",window,{fetch:async(url,options)=>{
    if (url.includes("models?")) return Response.json({models:[
      {name:"gemini-3.5-flash-lite",supportedGenerationMethods:["generateContent"]}]});
    calls.push(JSON.parse(options.body));
    return new Response("data: [DONE]\n");
  }});
  const api=window.XCProvider;
  await api.connect("AIza-placeholder-test-only", false, "gemini");
  for (const audio of [null,"wav"]) {
    await api.chat({history:history(),question:audio?"":"What did you suggest for the jet?",audio,
      name:"Boss",signal:new AbortController().signal,onText:()=>{}});
    const body=calls.at(-1);
    assert.equal(body.contents[0].role,"user");
    assert.doesNotMatch(JSON.stringify(body.systemInstruction),/Pepper|Starwing/);
    assert.doesNotMatch(JSON.stringify(body),/Rufus|private dictation|Credential reply|sk-placeholder/);
    assert.match(JSON.stringify(body.contents),audio?/Pepper/:/Starwing/);
    assert.ok(JSON.stringify(body.contents).length < 13000);
  }
  assert.equal(calls.length,2);
});

test("A spoken memory lookup can answer from the transcript and cancel the rest of the stream",async()=>{
  const spoken = [], errors = [], messages = history();
  const stub = ()=>{};
  let calls = 0;
  const window = {XCMemory:memory,XCProvider:{ready:true,provider:"gemini",async chat({signal,onText}){
    calls++;
    onText("Transcript: What did I ask you about my dog?\n");
    assert.ok(signal.aborted);
    onText("Wrong answer");
  }}};
  source("turns.js",window);
  const turns=window.createXCTurns({stopSpeech:stub,removeTyping:stub,busy:stub,commit:stub,typing:stub,
    name:()=>"Boss",history:()=>messages.slice(),add:(role,text,local)=>messages.push(item(text,role,"gemini",local)),
    remember:text=>memory.isStatement(text)?"Saved.":"",
    localAnswer:text=>memory.recall(messages,"gemini",text),say:text=>spoken.push(text),error:e=>errors.push(e)});
  await turns.send("Remember that my dog is named Marble.");
  await turns.send("","wav");
  await turns.send("my password is placeholder");
  assert.equal(calls,1);
  assert.deepEqual(spoken,["Saved.","You said “my dog is named Marble.”"]);
  assert.match(errors[0],/credentials/);
});

test("The HUD analyser uses the existing input and stops with the mic",async()=>{
  let captures=0;
  const stub=()=>{};
  class Context {
    sampleRate = 16000;
    audioWorklet = {addModule:stub};
    resume() {} async close() {}
    createMediaStreamSource(){return {connect:stub};}
    createBiquadFilter(){return {frequency:{},connect:stub};}
    createAnalyser(){return {frequencyBinCount:256,getByteFrequencyData:data=>data.fill(42),disconnect:stub};}
    createGain(){return {gain:{},connect:stub};}
  }
  class Node {constructor(){this.port={};}connect(node){return node;}disconnect(){}}
  const window={XCProvider:{ready:true},addEventListener:stub};
  const navigator={mediaDevices:{getUserMedia:async()=>{
    captures++;
    return {getAudioTracks:()=>[{}],getTracks:()=>[]};
  }}};
  source("voice.js",window,{navigator,AudioContext:Context,AudioWorkletNode:Node});
  const input=window.createXCVoiceInput({onState:stub,onError:assert.fail});
  assert.equal(input.spectrum,null);
  await input.start();
  const bins=input.spectrum;
  assert.equal(bins[31],42);
  assert.equal(bins,input.spectrum);
  assert.equal(captures,1);
  input.cancel();
  assert.equal(input.spectrum,null);
});
