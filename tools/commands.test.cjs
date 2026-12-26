const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function harness() {
  const window = {};
  for (const file of ["commands.js","turns.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,"..","www",file),"utf8"), {window,AbortController});
  }
  const changes = [], spoken = [], messages = [], errors = [];
  const noop = () => {};
  const turns = window.createXCTurns({
    stopSpeech:noop, removeTyping:noop, busy:noop, commit:noop, connected:noop, render:noop, typing:noop,
    add(role,content){ const message={role,content}; messages.push(message); return message; },
    history:()=>[], localAnswer:()=>"", name:()=>"Sam", error:msg=>errors.push(msg),
    command(text) {
      const result = window.XCCommands.parse(text);
      if (!result) return "";
      changes.push({...result});
      return "Done.";
    },
    say: phrase => spoken.push(phrase)
  });
  return {window,turns,changes,spoken,messages,errors};
}

test("Typed commands update both panels locally, including wake word, compound nouns and punctuation",async()=>{
  const {turns,changes,spoken}=harness();
  await turns.send("Hey XC, open chat and show the clock.");
  await turns.send("Can you please close the clock and chat?");
  await turns.send("Open the clock, then hide the chat panel.");
  await turns.send("Close everything.");
  assert.deepEqual(changes,[{chat:true,clock:true},{clock:false,chat:false},{clock:true,chat:false},{chat:false,clock:false}]);
  assert.equal(spoken.length,4);
});
test("Unknown, negative or conversational phrases are never partially executed",()=>{
  const {window}=harness();
  for(const example of ["Don't close the chat","Close chat and delete the files","What time is it?", "How do I close everything?", "The word clock","open", "open chat and email Joe"])
    assert.equal(window.XCCommands.parse(example),null,example);
});
test("A split audio transcript handles both actions and cancels the ordinary response",async()=>{
  const {window,turns,changes,spoken,errors}=harness();
  let cancelled=false;
  window.XCProvider={ready:true,async chat({onText,signal}){
    onText("Open the chat and ");
    onText("the clock.\nI can't do this.");
    cancelled=signal.aborted;
    onText("Stale response.");
  }};
  await turns.send("","test-utterance");
  assert.ok(cancelled);
  assert.deepEqual(changes,[{chat:true,clock:true}]);
  assert.deepEqual(spoken,["Done."]);
  assert.deepEqual(errors,[]);
});
test("An answer phrased as a command does not operate XC",async()=>{
  const {window,turns,changes,spoken}=harness();
  window.XCProvider={ready:true,async chat({onText}){onText("What should I say?\nOpen chat and clock.");}};
  await turns.send("","test-utterance");
  assert.deepEqual(changes,[]);
  assert.deepEqual(spoken,["Open chat and clock."]);
});
test("Windows local speech can operate the workspace without a provider",async()=>{
  const {window,turns,changes}=harness();
  window.XCProvider={ready:false};
  window.xcDesktop={transcribeWav:async()=>"Show both widgets"};
  await turns.send("","test-utterance");
  assert.deepEqual(changes,[{chat:true,clock:true}]);
});
