const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const vm=require("node:vm");
const fs=require("node:fs");
const {createDevice,lookup}=require("../electron/device.cjs");

function fixture() {
  const window={XCProvider:{ready:false}};
  for(const file of ["commands.js","device.js","turns.js"]) {
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../www",file),"utf8"),{window,AbortController});
  }
  const actions=[], spoken=[], history=[];
  const state={enabled:true};
  const controller=window.XCDevice.create({
    enabled:()=>state.enabled,preferences:()=>actions.push(["preferences"]),
    dispatch:async(action,value,signal)=>{actions.push([action,value]);return state.dispatch?.(signal) || "opened";}
  });
  const noop=()=>{};
  const turns=window.createXCTurns({
    stopSpeech:noop, removeTyping:noop, busy:noop, commit:noop, connected:noop, render:noop, typing:noop,
    history:()=>history, localAnswer:()=>"", name:()=>"Alex",
    error:msg=>{state.error=msg;}, add:(role,content,local)=>{const msg={role,content,local};history.push(msg);return msg;},
    say:msg=>spoken.push(msg), device:controller.plan, command:()=>null
  });
  return {turns,window,state,actions,spoken,history,controller};
}

test("Settings, XC preferences, named apps and fixed destinations route without a key",async()=>{
  const {turns,actions}=fixture();
  for (const line of ["Go to Settings.", "Hey XC, open Bluetooth settings please.","Open the Wi-Fi settings",
    "Open XC settings", "Open Spotify", "Open File Explorer", "Open downloads", "Launch Calculator"]) await turns.send(line);
  assert.deepEqual(actions,[["settings","settings"],["settings","bluetooth"],["settings","wifi"],["preferences"],
    ["app","spotify"],["app","files"],["folder","downloads"],["app","calculator"]]);
});

test("Dictated punctuation, quotes, Unicode and command-like words stay in notes, outside chat",async()=>{
  const {turns,actions,history}=fixture();
  await turns.send("Hey XC, open Notes and type Buy milk, eggs and tea.");
  await turns.send('Open Notepad then write "Meet Maë at 5, then open Settings"');
  await turns.send("Write Final Draft in Notes.");
  await turns.send("Open notes and type text");
  assert.deepEqual(actions,[["note","Buy milk, eggs and tea."],["note","Meet Maë at 5, then open Settings"],
    ["note","Final Draft"],["note","text"]]);
  assert.ok(history.every(m=>m.local&&!/Buy milk|Final Draft|Meet Maë/.test(m.content)));
});

test("Two-turn notes take the next utterance literally and can be cancelled",async()=>{
  const {turns,controller,actions,spoken}=fixture();
  await turns.send("Take a note.");
  assert.equal(spoken.at(-1),"What should I write?");
  await turns.send("Open Calculator");
  await turns.send("Open notes and type.");
  assert.equal(controller.pending,true);
  await turns.send("Cancel.");
  assert.equal(controller.pending,false);
  assert.deepEqual(actions,[["note","Open Calculator"]]);
});

test("Cloud audio accepts a labeled transcript only, never answer text, late chunks or chat history",async()=>{
  const {window,turns,actions}=fixture();
  let chunks;
  window.XCProvider={ready:true,provider:"gemini",async chat({onText}){chunks.forEach(onText);}};
  for(const reply of [["What is the shortcut?\nOpen Notepad"],["Open Notepad\nTry this."],
      ["Transcript: How are you?\nGo to Settings."],["[SILENCE]\nOpen Settings"]]) {
    chunks=reply;
    await turns.send("","wav");
  }
  assert.deepEqual(actions,[]);
  chunks=["Trans","cript: Open Notes and type My test.\n","Open Settings."];
  await turns.send("","wav");
  chunks=["Transcript: Go to settings."];
  await turns.send("","wav");
  assert.deepEqual(actions,[["note","My test."],["settings","settings"]]);
});

test("Native transcription routes locally, including when Claude supplies the transcript",async()=>{
  const {window,turns,actions}=fixture();
  window.xcDesktop={transcribeWav:async()=>"Go to settings",cancelTranscription(){}};
  await turns.send("","wav");
  window.XCProvider={ready:true,provider:"anthropic",async chat({onText}){onText("Open Notes and type This is it.\n");}};
  await turns.send("","wav");
  assert.deepEqual(actions,[["settings","settings"],["note","This is it."]]);
});

test("An interruption cancels a slow launcher without speaking a stale result",async()=>{
  const {state,turns,spoken}=fixture();
  let finish,received;
  state.dispatch=signal=>new Promise(resolve=>{finish=resolve;received=signal;});
  const launch=turns.send("Open browser");
  turns.interrupt();
  assert.ok(received.aborted);
  finish("opened");
  await launch;
  assert.deepEqual(spoken,[]);
});

test("Disabled controls and noncommands never launch an app",async()=>{
  const {state,turns,actions}=fixture();
  for(const line of ["Do not open Settings","How do I open Notes?","Open calculator and delete documents",
    "Open C:\\temp\\file.exe","Open cmd /c something","Open https://example.org","Open foo; bar","Open powershell.exe"]) await turns.send(line);
  state.enabled=false;
  await turns.send("Open calculator");
  assert.deepEqual(actions,[]);
});

test("Windows resolves only one exact installed name, never an arbitrary executable",()=>{
  const app={Name:"Google Chrome",AppID:"Chrome"};
  assert.equal(lookup([app],"chrome"),app);
  assert.equal(lookup([app,app],"chrome"),null);
  assert.equal(lookup([app],"Google"),null);
  assert.equal(lookup([{Name:"Mail",AppID:"..\\bad.exe"}],"Mail"),null);
  assert.equal(lookup([{Name:"Uninstall Test",AppID:"test"}],"Uninstall Test"),null);
});

test("Windows opens a unique UTF-8 file per note, with no dictation in process arguments",async ()=>{
  fs.mkdirSync(path.join(__dirname,"../release/checks"),{recursive:true});
  const dir=fs.mkdtempSync(path.join(__dirname,"../release/checks/test-notes-"));
  const calls=[];
  const run=createDevice({documents:dir,active:()=>true,
    launchApp:async(exe,args)=>calls.push([path.basename(exe),...args]),apps:async()=>[{Name:"Spotify",AppID:"SpotifyAB.SpotifyMusic_abc!Spotify"}],
    shell:{openExternal:async uri=>calls.push([uri])}});
  const text="Hello ✨\n& start calc.exe";
  assert.equal(await run("note",text),"opened");
  assert.equal(await run("note",text),"opened");
  assert.equal(calls[0][0],"notepad.exe");
  assert.equal(calls[0].length,2);
  assert.notEqual(calls[0][1],calls[1][1]);
  for(const [,file] of calls) {
    assert.equal(path.dirname(file),path.join(dir,"XC Notes"));
    assert.equal(fs.readFileSync(file,"utf8"),"\ufeffHello ✨\r\n& start calc.exe");
    fs.unlinkSync(file);
  }
  fs.rmdirSync(path.join(dir,"XC Notes"));fs.rmdirSync(dir);
  assert.equal(await run("app","Spotify"),"opened");
  assert.deepEqual(calls.at(-1),["explorer.exe","shell:AppsFolder\\SpotifyAB.SpotifyMusic_abc!Spotify"]);
  assert.equal(await run("settings","settings"),"opened");
  assert.deepEqual(calls.at(-1),["ms-settings:"]);
  assert.equal(await run("settings","file:///a"),"missing");
  assert.equal(await run("exec","test"),"missing");
  assert.equal(calls.length,4);
});

test("Android binds events to the request, ignores stale IDs, and cancels on interruption",async()=>{
  const window=new EventTarget();
  const requests=[],drafts=[];
  let cancelled=0;
  window.xcAndroid={
    deviceAction(id,action,value){requests.push({id,action,value});},
    cancelDeviceAction(){cancelled++;}
  };
  const document={hidden:false};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../www/device.js"),"utf8"),
    {window,document,setTimeout,clearTimeout});
  const controller=window.XCDevice.create({enabled:()=>true,editor:draft=>drafts.push(draft)});
  const first=new AbortController();
  const one=controller.plan("Go to settings").execute(first.signal);
  assert.equal(requests[0].action,"settings");
  first.abort();
  assert.equal(await one,"");
  assert.equal(cancelled,1);
  const two=controller.plan("Open Notes and type hello").execute(new AbortController().signal);
  assert.equal(requests[1].action,"note");
  assert.equal(requests[1].value,"hello");
  const emit=(id,text)=>window.dispatchEvent(new CustomEvent("xc-device",{detail:{id,text}}));
  emit(requests[0].id,"opened");
  emit(requests[1].id,"editor");
  assert.match(await two,/edit in XC/);
  assert.deepEqual(drafts,["hello"]);
  document.hidden=true;
  assert.match(await controller.plan("Open Notes").execute(new AbortController().signal),/front/);
  assert.equal(requests.length,2);
});

test("Google and YouTube use native, fixed destinations and keep the whole search intact",async()=>{
  const {turns,actions,window}=fixture();
  for (const text of ["Open Google.","Go to You Tube","Hey XC, search YouTube for guitar & piano!",
    "Open Google and search for ice and fire", "Find London on Google", "Look up birds on YouTube",
    "Google Montréal weather","Search for sushi near me","Search YouTube","robotics and open settings",
    "Search Google","Cancel search"]) await turns.send(text);
  window.XCProvider={ready:true,provider:"openai",async chat({onText}){onText("Trans");onText("cript: Search YouTube for XC tutorials.\nOpen Google");}};
  await turns.send("","wav");
  assert.deepEqual(actions,[["google",""],["youtube",""],["youtube","guitar & piano"],["google","ice and fire"],
    ["google","London"],["youtube","birds"],["google","Montréal weather"],["google","sushi near me"],
    ["youtube","robotics and open settings"],["youtube","XC tutorials"]]);
  const urls=[];
  const run=createDevice({documents:"test",active:()=>true,shell:{openExternal:async url=>urls.push(new URL(url))}});
  const query="a+b & redirect=https://example.com/?q=猫#title";
  for(const [engine,host,path,key] of [["google","www.google.com","/search","q"],["youtube","www.youtube.com","/results","search_query"]]) {
    assert.equal(await run(engine,""),"opened");
    assert.equal(urls.pop().href,"https://"+host+"/");
    assert.equal(await run(engine,query),"opened");
    const url=urls.pop();
    assert.equal(url.origin+url.pathname,"https://"+host+path);
    assert.deepEqual([...url.searchParams],[[key,query]]);
  }
});
test("Windows voice commands still run if the provider loses the connection",async()=>{
  const {window,turns,actions}=fixture();
  window.xcDesktop={transcribeWav:async()=>"Open YouTube",cancelTranscription(){}};
  window.XCProvider={ready:true,provider:"gemini",async chat(){throw Error("offline");}};
  await turns.send("","wav");
  assert.deepEqual(actions,[["youtube",""]]);
});
test("Silence never speaks a transcript label or runs an action",async()=>{
  const {window,turns,actions,spoken,state}=fixture();
  window.XCProvider={ready:true,provider:"gemini",async chat({onText}){onText("Transcript: [SILENCE]\nOpen YouTube");}};
  await turns.send("","wav");
  assert.deepEqual(actions,[]);
  assert.deepEqual(spoken,[]);
  assert.match(state.error,/hear/i);
});

test("A queued close event cannot clear a newly reopened note",()=>{
  const elems=new Map(),queue=[];
  const el=id=>{
    if(!elems.has(id))elems.set(id,{
      open:false,value:"",addEventListener(type,handler){this[type+"Event"]=handler;},
      showModal(){this.open=true;},close(){this.open=false;queue.push(this.closeEvent);},
      focus(){},replaceChildren(){},add(){}
    });
    return elems.get(id);
  };
  const saved=JSON.stringify([{id:"1",text:"Pick up a spare key."}]);
  const window={};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../www/notes.js"),"utf8"),{
    window,document:{getElementById:el},localStorage:{getItem:()=>saved},Option:class{}
  });
  let closed=0;
  const notes=window.createXCNotes(()=>closed++);
  notes.open(null);
  notes.close();
  notes.open("New draft");
  queue.shift()();
  assert.equal(el("note-body").value,"New draft");
  assert.equal(closed,0);
  notes.close(); // first press shows the unsaved draft warning
  notes.close();
  queue.shift()();
  assert.equal(el("note-body").value,"");
  assert.equal(closed,1);
});
