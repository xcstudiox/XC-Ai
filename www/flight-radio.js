import {lines,clipName} from './flight-copilot.js';

// Flight is a game character with a fixed collection of audio cues. The only
// source of speech here is the packaged game directory, even in a web view.
export function flightRadio(mixer,signal){
  const ctx=mixer?.context;
  const clips=new Map();
  let active=null;
  const loaded=ctx&&mixer.voiceBus?Promise.all(Object.keys(lines).filter(id=>id!=='mute').map(async id=>{
    try{
      const url=new URL('./assets/copilot/'+clipName(id),import.meta.url);
      const response=await fetch(url,{signal,redirect:'error'});
      if(!response.ok)throw new Error('Missing game audio');
      const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
      if(!signal.aborted)clips.set(id,buffer);
    }catch{
      // A damaged clip must never start online speech or block the game.
      if(!signal.aborted)console.warn('XC Flight caption only for '+id);
    }
  })):Promise.resolve();
  function stop(){
    if(!active)return;
    const {source,level}=active;
    active=null;
    const now=ctx.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(0,now,.005);
    source.stop(now+.024);
  }
  function play(id){
    const buffer=clips.get(id);
    if(!buffer||signal.aborted||document.hidden||!mixer.voiceVolume)return;
    if(ctx.state==='suspended')void ctx.resume().catch(()=>{});
    stop();
    const source=ctx.createBufferSource(),level=ctx.createGain();
    source.buffer=buffer;
    source.connect(level);
    level.connect(mixer.voiceBus);
    const now=ctx.currentTime;
    level.gain.setValueAtTime(0,now);
    level.gain.linearRampToValueAtTime(.92,now+.006);
    level.gain.setTargetAtTime(0,now+Math.max(.01,buffer.duration-.025),.006);
    active={source,level};
    source.onended=()=>{
      if(active?.source===source)active=null;
      source.disconnect();level.disconnect();
    };
    source.start(now);
  }
  signal.addEventListener('abort',()=>{stop();clips.clear();},{once:true});
  window.addEventListener('xc-silence',stop,{signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},{signal});
  return {loaded,play,stop,talking:()=>!!active};
}
