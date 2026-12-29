import * as T from './vendor/three.module.js';

// The motion bank stores only transforms. The same skeleton, materials and
// camera are shared by the viewer and gameplay on desktop and mobile.
export function motionPlayer(buffer,model){
  const start=new DataView(buffer).getUint32(0,true);
  const clips=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,start-4)));
  const library=new Map(clips.map(c=>[c.name,c]));
  const q=new T.Quaternion(),v=new T.Vector3();
  function bind([name,width,count,time,value]){
    const node=model.getObjectByName(name);
    if(!node)throw Error('Missing suit joint '+name);
    const Interpolant=width===4?T.QuaternionLinearInterpolant:T.LinearInterpolant;
    const sampler=new Interpolant(new Float32Array(buffer,start+time*4,count),
      new Float32Array(buffer,start+value*4,count*width),width);
    // Keep travel under the pilot controller, including for root-motion previews.
    const mask=name==='Root'?0:/^(Clavicle|Shoulder|Elbow|Pauldron|Forearm)/.test(name)?2:
      /^(Hip|Knee|Toe|Fin)/.test(name)?4:1;
    return {mask,node,width,sampler};
  }
  function pose(name,phase,weight=1,mask=7){
    if(weight<.001)return;
    const clip=library.get(name);
    clip.bound??=clip.tracks.map(bind);
    const seconds=clip.duration*phase;
    for(const track of clip.bound){
      if(!(track.mask&mask))continue;
      const value=track.sampler.evaluate(seconds);
      if(track.width===4)track.node.quaternion.slerp(q.fromArray(value),weight);
      else track.node.position.lerp(v.fromArray(value),weight);
    }
  }
  let landing=0;
  return {
    clips,pose,preview:false,playing:true,phase:0,clip:library.get('Flight_Landing_Superhero'),
    reset(){landing=0;model.getObjectByName('Faceplate').quaternion.identity();},
    land(){landing=.28;},
    apply(dt,p){
      if(this.preview){
        if(this.playing)this.phase=(this.phase+dt/this.clip.duration)%1;
        pose(this.clip.name,this.phase);
        return;
      }
      if(!p.run||p.ragdoll?.active||p.combat?.kick){landing=0;return;}
      if(!p.grounded)landing=0;
      if(landing){
        landing+=dt*(landing<.46?1.6:.76);
        const blend=Math.min(1,(landing-.28)*6,(1-landing)*5)*(1-p.walk);
        pose('Flight_Landing_Superhero',landing,blend);
        if(landing>=1||p.walk>.95)landing=0;
      }
      // Preserve terrain-aware foot placement and live palm aiming.
      if(p.grounded){
        const side=Math.abs(p.strideSide)>Math.abs(p.strideForward);
        const dir=side?(p.strideSide<0?'Left':'Right'):(p.strideForward<0?'Backward':'Forward');
        const weight=p.touch*p.walk*.55;
        pose('Ground_Walk_'+dir,p.gait%1,weight*(1-p.jog),2);
        pose('Ground_Run_'+dir,p.gait%1,weight*p.jog,2);
        pose('Ground_Crouch',p.crouch,p.crouch*.7,2);
      }else{
        pose(p.bank<0?'Flight_Bank_Left':'Flight_Bank_Right',.5,Math.abs(p.bank)*.5,4);
      }
    }
  };
}

export function motionPanel(root,title,motion,on,signal){
  const $=id=>root.querySelector('#motion-'+id);
  const open=$('open'),panel=$('panel'),select=$('select'),seek=$('seek'),play=$('play');
  select.replaceChildren();
  for(const c of motion.clips){
    select.add(new Option(c.name.replace('_',' / ').replaceAll('_',' '),c.name));
  }
  open.textContent='Suit motions · '+motion.clips.length;
  function choose(index){
    const size=motion.clips.length;
    select.selectedIndex=(index+size)%size;
    motion.clip=motion.clips[select.selectedIndex];
    motion.phase=0;
    $('count').textContent=(select.selectedIndex+1)+' / '+size;
  }
  function playback(active){
    motion.playing=active;
    play.textContent=active?'Pause':'Play';
  }
  function toggle(active){
    motion.reset();
    motion.preview=title.hidden=active;
    root.classList.toggle('motion-preview',active);
    panel.hidden=!active;
    if(active){choose(motion.clips.indexOf(motion.clip));playback(true);select.focus();}
    else if(!signal.aborted)open.focus();
  }
  on(open,'click',()=>toggle(true));
  on($('back'),'click',()=>toggle(false));
  on(select,'change',()=>choose(select.selectedIndex));
  on($('prev'),'click',()=>choose(select.selectedIndex-1));
  on($('next'),'click',()=>choose(select.selectedIndex+1));
  on(play,'click',()=>playback(!motion.playing));
  on(seek,'input',()=>{playback(false);motion.phase=seek.valueAsNumber/1000;});
  signal.addEventListener('abort',()=>{toggle(false);open.disabled=true;},{once:true});
  return ()=>{if(motion.preview)seek.value=Math.round(motion.phase*1000);};
}
