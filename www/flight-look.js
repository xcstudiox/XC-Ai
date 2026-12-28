import {MathUtils} from './vendor/three.module.js';
const {clamp,damp}=MathUtils,wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export class ChaseLook{
  constructor(){this.reset();}
  reset(){this.yaw=this.pitch=this.aim=this.tilt=0;this.free=false;this.cool=0;}
  move(dx,dy,sensitivity=.0031){
    this.aim=wrap(this.aim-dx*sensitivity);
    this.tilt=clamp(this.tilt-dy*sensitivity,-1.04,.93);
    this.cool=.23;
  }
  center(){this.aim=this.tilt=0;}
  update(dt,input,pilot){
    this.cool=Math.max(0,this.cool-dt);
    this.yaw=wrap(this.yaw+wrap(this.aim-this.yaw)*(1-Math.exp(-22*dt)));
    this.pitch=damp(this.pitch,this.tilt,21,dt);
    this.follow=pilot.free&&input.forward>0&&!this.free&&!input.turn;
    if(this.follow){
      input.turn=clamp(-this.yaw*1.82,-1,1);
      input.lookLift=clamp(this.pitch*1.65,-1,1);
    }
  }
  followTurn(angle){
    if(this.follow){
      this.yaw=wrap(this.yaw-angle);this.aim=wrap(this.aim-angle);
      if(this.cool<=0&&Math.abs(this.aim)<.055)this.aim=0;
    }
  }
}

export function mouseLook(canvas,root,on,signal,playing){
  const view=new ChaseLook();
  let pointer=null,prevX=0,prevY=0,escUntil=0,right=false,alt=false;
  const locked=()=>document.pointerLockElement===canvas;
  function release(){
    if(locked())document.exitPointerLock();
    root.classList.remove('mouse-look');
    right=alt=view.free=false;
    pointer=null;
  }
  function request(e){
    if(!e?.isTrusted||e.pointerType==='touch'||!playing()||locked()||!canvas.requestPointerLock||
      !matchMedia('(any-pointer:fine)').matches)return;
    // A denied lock still leaves click-drag and touch-look available.
    try{canvas.requestPointerLock()?.catch(()=>{});}catch{}
  }
  function lockChange(){
    if(!locked()&&root.classList.contains('mouse-look')){escUntil=performance.now()+220;right=alt=view.free=false;}
    root.classList.toggle('mouse-look',locked());
    if(!playing()&&locked())release();
  }
  on(document,'pointerlockchange',lockChange);
  on(canvas,'contextmenu',e=>e.preventDefault());
  on(canvas,'click',e=>{if(e.detail<2)request(e);});
  on(canvas,'dblclick',()=>view.center());
  on(canvas,'pointerdown',e=>{
    if(!playing()||locked()||pointer!==null)return;
    pointer=e.pointerId;prevX=e.clientX;prevY=e.clientY;
    canvas.setPointerCapture(pointer);
  });
  on(canvas,'pointermove',e=>{
    if(!playing()||locked()||pointer!==e.pointerId)return;
    view.move(e.clientX-prevX,e.clientY-prevY,e.pointerType==='touch'?.006:.004);
    prevX=e.clientX;prevY=e.clientY;
  });
  on(canvas,'lostpointercapture',e=>{if(e.pointerId===pointer)pointer=null;});
  on(document,'mousemove',e=>{
    if(playing()&&locked()&&Math.abs(e.movementX)<1600&&Math.abs(e.movementY)<1600)view.move(e.movementX,e.movementY);
  });
  on(canvas,'mousedown',e=>{if(e.button===2){right=true;view.free=true;}});
  on(document,'mouseup',e=>{if(e.button===2){right=false;view.free=alt;}});
  on(document,'keydown',e=>{
    if(!playing())return;
    if(e.key==='Alt'){alt=true;view.free=true;}
    if(e.code==='KeyF'&&!e.repeat)view.center();
    if(e.code==='Tab'&&locked()){e.preventDefault();release();}
  });
  on(document,'keyup',e=>{if(e.key==='Alt'){alt=false;view.free=right;}});
  const escape=e=>{
    if(e.key!=='Escape'||(!locked()&&performance.now()>escUntil))return;
    e.stopPropagation();release();
  };
  document.addEventListener('keydown',escape,{signal,capture:true});
  on(window,'blur',release);
  signal.addEventListener('abort',()=>{release();root.classList.remove('mouse-look');},{once:true});
  return {view,request,release};
}
