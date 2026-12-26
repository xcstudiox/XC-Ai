// Windows-only integration test. A local voice feeds the real detector and
// recognition engine. Never opens the physical mic, a network request or speakers.
const {speechProcess}=require("../electron/speech.cjs");
const {prepareTranscription,transcribeWav,cancelTranscription}=require("../electron/transcribe.cjs");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");

async function fixture(){
  const script=`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$stream=[IO.MemoryStream]::new()
try {
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $synth.SetOutputToAudioStream($stream,$format)
  $synth.Speak('What time is it?')
  $synth.SetOutputToNull()
  [Console]::OpenStandardOutput().Write($stream.ToArray(),0,$stream.Length)
} finally {$synth.Dispose(); $stream.Dispose()}
`;
  const child=speechProcess(Buffer.from(script,"utf16le").toString("base64"));
  child.stdin.end();
  const chunks=[];
  for await (const chunk of child.stdout) chunks.push(chunk);
  const bytes=Buffer.concat(chunks);
  assert.ok(bytes.length>6400,"The local Windows voice must produce valid PCM");
  return bytes;
}
async function capture(pcm,volume,fan){
  let port,starts=0,t=0,wav,finish,lastVoice=0;
  const stub=()=>{};
  class Context {
    sampleRate=16000; audioWorklet={addModule:stub};resume(){}async close(){}
    createMediaStreamSource(){return {connect:stub};}
    createBiquadFilter(){return {frequency:{},connect:stub};}
    createGain(){return {gain:{},connect:stub};}
  }
  class Node{constructor(){port=this.port={};}connect(n){return n;}disconnect(){}}
  const window={XCProvider:{ready:true},addEventListener:stub};
  const navigator={mediaDevices:{getUserMedia:async()=>({getTracks:()=>[],getAudioTracks:()=>[{}]})}};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../www/voice.js"),"utf8"),{
    window,navigator,AudioContext:Context,AudioWorkletNode:Node,btoa,TextEncoder
  });
  const mic=window.createXCVoiceInput({onStart(){starts++;},onState:stub,onError:assert.fail,
    onAudio(data){wav=data;finish=t;},isSpeaking:()=>false});
  await mic.start();
  let i=0;
  for(let k=-70;k<Math.ceil(pcm.length/640)+36;k++) {
    const data=new Float32Array(320);
    for(let j=0;j<320;j++){
      const pos=(k*320+j)*2;
      const v=pos>=0 && pos+2<=pcm.length ? pcm.readInt16LE(pos)/32768 : 0;
      if(Math.abs(v)>.007)lastVoice=t;
      data[j]=volume*v+fan*Math.sin(i++*2*Math.PI*175/16000);
    }
    port.onmessage({data});
    t+=20;
  }
  mic.cancel();
  assert.ok(wav && finish>=lastVoice && finish-lastVoice<500,"One complete question with a prompt endpoint");
  return {wav,delay:finish-lastVoice,starts};
}
async function run(){
  prepareTranscription();
  try {
    const sample=await fixture();
    for(const [volume,fan] of [[1,0],[.10,0],[1,.008]]){
      const {wav,delay,starts}=await capture(sample,volume,fan);
      const start=performance.now();
      const text=await transcribeWav(wav);
      console.log({volume,fan,starts,delay,recognitionMs:Math.round(performance.now()-start),text});
      assert.match(text,/time/i);
    }
  } finally {cancelTranscription(true);}
}
module.exports={fixture};
if (require.main===module) run().catch(err=>{console.error(err);process.exitCode=1;});
