import {extent,ground} from './flight-region.js';
// Pilot velocities are in metres per second. The same state feeds the rig,
// engine, camera and displays, including on low frame rate mobile devices.
import {Vector3,MathUtils} from './vendor/three.module.js';
const {damp,clamp}=MathUtils;
export const course=[[0,38,-70],[-12,45,-152],[11,55,-250],[23,40,-346],[-5,32,-452],
  [-23,46,-553],[-8,66,-644],[18,57,-751],[6,36,-856],[0,42,-955]];
// Long waves shared with the channel shader, in metres above mean sea level.
export function seaHeight(x,z,t){
  return .104*Math.sin(.21*x+.38*z+t*1.78)+.058*Math.sin(-.52*x+.24*z-t*2.16)
    +.028*Math.sin(.87*x+.13*z+t*2.81);
}
export class Pilot {
  constructor(){
    this.pos=new Vector3();this.vel=new Vector3();this.forward=new Vector3();
    this.home();
  }
  resetWater(){
    this.diving=this.descent=this.submerged=false;
    this.diveTime=this.water=this.skim=this.wave=0;
  }
  home(free=false,onFoot=false) {
    this.tideEpoch=0;this.resetWater();
    this.free=free;
    this.index=this.elapsed=this.yaw=this.bank=this.drive=this.lift=this.boost=this.speed=0;
    this.roll=this.rollDirection=this.hit=this.distance=0;
    this.grounded=this.supersonic=false;
    this.touch=this.burst=this.impact=this.runup=0;
    this.gait=this.walk=this.jog=this.turn=this.acceleration=0;
    this.strideSign=1;
    this.strafe=this.crouch=this.dodge=this.jumpVelocity=this.airStep=this.reverse=this.slide=0;
    this.jumping=false;this.jumpHeld=false;this.strideForward=1;this.strideSide=0;
    this.motion={};
    this.brake=false;
    this.pos.set(0,38,0);this.vel.set(0,0,0);
    this.forward.set(0,0,-1);
    if(free && onFoot){
      this.pos.set(50.06,3.96,-33);
      this.touch=1;this.grounded=true;
    }
  }
  maneuver(direction) {
    if(this.grounded&&this.free&&!this.dodge){
      this.dodge=.48;this.dodgeSide=direction;return true;
    }
    if (this.grounded || this.roll || this.speed<8)return false;
    this.roll=.001;this.rollDirection=direction;return true;
  }
  move(dt,input,collision,sound,floor=()=>0,react){
    const steps=Math.ceil(dt*(this.speed>145?300:100));
    for(let n=0;n<steps;n++){
      const result=this.integrate(dt/steps,input,collision,sound,floor,react);
      if(result==='crash')return;
      if(result)return result;
    }
  }
  parameters(){
    const f=this.vel.dot(this.forward),s=this.vel.x*Math.cos(this.yaw)-this.vel.z*Math.sin(this.yaw);
    const airborne=!this.grounded&&!this.jumping;
    return Object.assign(this.motion,{
      MovementSpeed:this.speed,ForwardSpeed:f,StrafeSpeed:s,VerticalSpeed:this.vel.y,
      FlightSpeed:airborne?this.speed:0,FlightPitch:this.drive*1.4-this.lift*.33-this.reverse*.42,
      FlightRoll:this.bank*.84+this.strafe*.4,BankingAmount:this.bank,LeanAmount:this.strafe,
      Acceleration:this.acceleration,IsGrounded:this.grounded,IsWalking:this.grounded&&this.speed>.1&&this.speed<2.2,
      IsRunning:this.grounded&&this.speed>=2.2&&this.speed<3.9,IsSprinting:this.grounded&&this.speed>=3.9,
      IsFlying:airborne,IsHovering:airborne&&this.speed<1,IsAscending:airborne&&this.vel.y>1,
      IsDescending:airborne&&this.vel.y< -1,IsBraking:this.brake,IsLanding:this.impact>.02
    });
  }
  walkStep(dt,forward,turn,boost,collision,sound,floor,react,strafe,crouch){
    const p=this.pos,v=this.vel;
    this.turn=damp(this.turn,turn,14,dt);
    this.yaw-=this.turn*dt*2.5;
    this.forward.set(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    this.touch=damp(this.touch,1,14,dt);
    this.jog=damp(this.jog,boost && (forward||strafe)&&!crouch?1:0,8,dt);
    this.crouch=damp(this.crouch,crouch?1:0,12,dt);
    this.dodge=Math.max(0,this.dodge-dt);
    this.slide=Math.sin(Math.PI*this.dodge/.48)*(this.dodgeSide||0);
    this.boost=this.bank=this.lift=this.drive=this.runup=this.roll=this.acceleration=0;
    this.brake=false;
    const scale=(1-.6*this.crouch)/Math.max(1,Math.hypot(forward,strafe));
    const target=forward*scale*(forward>0?1.9+this.jog*2.35:1.32+this.jog*1.45);
    const across=damp(v.x*Math.cos(this.yaw)-v.z*Math.sin(this.yaw),
      strafe*scale*(1.58+this.jog*1.72)+this.slide*7.6,19,dt);
    const pace=damp(v.dot(this.forward),target,forward?10:18,dt);
    const x=p.x,y=p.y,z=p.z;
    // Walk up curbs and ramps. Only a deliberate sprint carries us over a ledge.
    for(const axis of ['x','z']){
      const from=p[axis],height=p.y;
      p[axis]+=(this.forward[axis]*pace+(axis==='x'?Math.cos(this.yaw):-Math.sin(this.yaw))*across)*dt;
      const ground=floor(p);
      if(react&&this.jog>.55&&forward>0&&height-ground>2.1&&!collision(p)){
        v.copy(this.forward).multiplyScalar(Math.max(3.3,pace));
        if(react('fall',p))return 'crash';
      }
      p.y=ground+1.24;
      if(!ground || Math.abs(p.y-height)>.31 || collision(p)){
        const sprint=react&&this.speed>2&&this.jog>.68&&forward>0&&ground&&Math.abs(p.y-height)<.4&&Math.abs(this.forward[axis])>.55;
        p[axis]=from;p.y=height;
        if(sprint&&react('sprint',p))return 'crash';
      }
    }
    v.set((p.x-x)/dt,(p.y-y)/dt,(p.z-z)/dt);
    const distance=Math.hypot(p.x-x,p.z-z);
    this.speed=distance/dt;
    this.distance+=distance;
    if(this.speed>.08){
      this.strideForward=clamp(v.dot(this.forward)/this.speed,-1,1);
      this.strideSide=clamp((v.x*Math.cos(this.yaw)-v.z*Math.sin(this.yaw))/this.speed,-1,1);
      this.strideSign=Math.sign(pace);
    }
    this.walk=damp(this.walk,clamp(this.speed/1.24,0,1),15,dt);
    const prev=Math.floor(this.gait*2);
    this.gait+=distance/(1.64+.62*this.jog);
    if(Math.floor(this.gait*2)!==prev)sound('footstep');
  }
  integrate(dt,{forward,turn,lift,boost,lookLift=0,strafe=0,crouch=false,jump=false,stop=false},collision,sound,floor,react){
    this.elapsed+=dt;
    this.hit=Math.max(0,this.hit-dt);
    if(this.roll>0){
      this.roll+=dt/.79;
      if(this.roll>=1)this.roll=0;
    }
    if(!this.free)strafe=jump=stop=0;
    if(stop){forward=strafe=lift=0;boost=false;}
    if(this.grounded&&jump&&!this.jumpHeld&&!lift){
      this.jumpVelocity=6.85;this.jumping=true;this.grounded=false;sound('footstep');
    }
    this.jumpHeld=jump;
    if(this.jumping&&(lift||!floor(this.pos)))this.jumping=false;
    this.airStep=damp(this.airStep,this.jumping?1:0,12,dt);
    this.strafe=damp(this.strafe,strafe,8,dt);
    this.reverse=damp(this.reverse,!this.grounded&&forward<0&&this.vel.dot(this.forward)<0?1:0,6,dt);
    const braking=stop||forward<0&&this.vel.dot(this.forward)>0;
    this.brake=braking && this.speed>9;
    this.boost=damp(this.boost,boost && forward>0?1:0,6,dt);
    this.bank=damp(this.bank,turn,5.9,dt);

    this.burst=Math.max(0,this.burst-dt*1.63);
    this.impact=Math.max(0,this.impact-dt*3.4);
    if(this.grounded && lift<=0 && floor(this.pos)>0){
      return this.walkStep(dt,forward,turn,boost,collision,sound,floor,react,strafe,crouch);
    }
    this.crouch=damp(this.crouch,0,10,dt);this.slide=this.dodge=0;
    if(this.grounded){
      this.grounded=false;
      this.vel.y=lift>0?5:0;
      if(lift>0)sound('launch');
    }
    this.turn=0;
    this.walk=damp(this.walk,0,12,dt);
    this.jog=damp(this.jog,0,12,dt);
    const descending=lift<0;
    if(!lift&&this.free&&forward>0)lift=lookLift;
    this.lift=damp(this.lift,lift,6.8,dt);
    const straight=this.free && !this.diving && forward>0 && boost && Math.abs(this.bank)<.23 && !this.hit;
    this.runup=straight?Math.min(5,this.runup+dt):Math.max(0,this.runup-dt*4);
    const afterburner=MathUtils.smoothstep(this.runup,1.65,4.45);
    if(this.free)this.yaw-=this.bank*dt*(1.94-.55*this.boost-.45*afterburner);
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw);
    this.forward.set(-s,0,-c);
    const p=this.pos,v=this.vel;
    // Land is sampled before moving, so a facade never snaps us onto its roof.
    const surface=this.free?floor(p):0;
    const sea=this.free&&!surface&&p.y<9;
    const bed=sea?ground(p.x,p.z)+1.24:0;
    this.wave=sea?seaHeight(p.x,p.z,this.tideEpoch+this.elapsed):0;
    const skimHeight=this.wave+1.16;
    if(!sea){
      this.resetWater();
    }else if(!this.diving){
      // A short descent settles into a low pass. Holding down commits to
      // a dive, distinct from an uncontrolled pitch into the surface.
      this.diveTime=descending&&p.y<skimHeight+.16&&bed<-.7?this.diveTime+dt:0;
      if(this.diveTime>=.38)this.diving=true;
    }
    this.descent=descending;
    const wet=this.diving?1-MathUtils.smoothstep(p.y-this.wave,-.72,1.17):0;
    this.water=wet;
    let thrust=forward>0?(this.free?72:31)+this.boost*(this.free?84:31):forward*13;
    if(this.free && forward>0){
      thrust=(thrust+afterburner*274-9*this.lift)*(1-.17*this.bank**2);
    }
    if(!this.free){
      const [x,y,z]=course[this.index];
      if(Math.hypot(x-p.x,y-p.y)>6.6)thrust=Math.min(thrust,Math.max(0,(p.z-z-6)*2.6));
    }
    thrust*=1-.53*wet;
    // Bleed approach speed close to a usable deck to carry a run through touchdown.
    const approach=surface>0&&descending&&!boost&&forward>0&&p.y-surface<6&&v.length()<33;
    if(approach)thrust=4.22;
    const side=this.free?strafe*(this.jumping?2.6:boost?46:26):turn*20;
    if(this.jumping)thrust=forward*(boost?4.25:2.1);
    const airClimb=approach?-5:lift*(28+(boost?24:0));
    // Hydrostatic lift produces a gentle drift when the jets are neutral.
    const liquidClimb=lift*(7.8+this.boost*2.4)+(forward?.12:.64);
    const climb=this.free?airClimb+(liquidClimb-airClimb)*wet:lift*16;
    const response=this.free?(approach?16:braking?10.2:forward>0?4.2-1.28*afterburner:3.25)
      :(braking?9:forward>0?4.7:5.5);
    const steering=this.free?response+1.95*Math.abs(this.bank):response;
    v.x=damp(v.x,-s*thrust+c*side,this.free?steering:8,dt);
    v.y=this.jumping?(this.jumpVelocity-=19.5*dt):damp(v.y,climb,stop?14:7.5,dt);
    v.z=damp(v.z,-c*thrust-s*side,steering,dt);
    if(wet){
      // Quadratic drag is integrated analytically to remain stable during
      // high-speed entry. The suit remains steerable below the surface.
      const drag=wet*dt*v.length();
      v.x/=1+.068*drag;v.z/=1+.068*drag;v.y/=1+.04*drag;
      if(!lift&&p.y>this.wave-.32&&!this.submerged)v.y=Math.max(v.y,1.7);
    }
    const x=p.x,y=p.y,z=p.z;
    const limit=surface?surface+1.24:!sea?2.8:Math.max(bed,this.diving?-14:skimHeight);
    p.addScaledVector(v,dt);
    if(this.free&&react&&(surface||sea&&!this.diving&&!this.descent)&&p.y<=limit&&v.y< -12&&(-v.y>34||Math.hypot(v.x,v.z)>24)){
      p.set(x,y,z);
      // Classify the actual surface at the swept contact height. The last
      // safe position may be a full simulation step above a thin road deck.
      if(react(surface?'dive':'water',new Vector3(x,limit,z)))return 'crash';
      p.addScaledVector(v,dt);
    }
    p.y=clamp(p.y,limit,this.free?700:108);
    if(collision(p) || Math.abs(p.x)>extent.x || p.z>extent.south || p.z<extent.north){
      if(react&&this.free&&v.lengthSq()>49&&collision(p)){
        const attempted=p.clone();p.set(x,y,z);
        if(react('collision',attempted))return 'crash';
      }
      p.set(x,y,z);
      if(this.hit===0 && this.speed>9){sound('impact');this.hit=.55;}
      // Resolve axes separately to slide past a wall, climb, or back away.
      for(const axis of ['y','x','z']){
        const before=p[axis];
        p[axis]+=v[axis]*dt;
        if(collision(p) || Math.abs(p.x)>extent.x || p.z>extent.south || p.z<extent.north){
          p[axis]=before;v[axis]=0;
        }
      }
      p.y=clamp(p.y,limit,this.free?700:108);
    }
    if(!this.free){
      p.x=clamp(p.x,-41,41);p.z=Math.min(15,p.z);
      const [gx,gy,gz]=course[this.index];
      if(p.z<gz+3 && Math.hypot(p.x-gx,p.y-gy)>7.15){p.z=gz+3;v.z=0;}
      if(p.z<=gz){
        this.index++;sound('gate');
        if(this.index===course.length)return 'win';
      }
      if(this.elapsed>=85)return 'timeout';
    }
    if(sea){
      const level=seaHeight(p.x,p.z,this.tideEpoch+this.elapsed);
      const height=p.y-level;
      if(this.diving&&height<-.14&&!this.submerged){
        this.submerged=true;sound('splash');
      }else if(this.submerged&&height>.14){
        this.submerged=false;sound('breach');
      }
      if(this.diving&&height>=1.06&&!this.descent){
        this.resetWater();
      }
      this.wave=level;
      this.skim=(1-MathUtils.smoothstep(height,1.1,4.8))*MathUtils.smoothstep(height,-2.7,-.18);
    }
    const contact=this.free && surface>0 && p.y<=limit+.04 && lift<=0 && v.y<=0 && (this.jumping||approach&&v.length()<14||(!forward&&!strafe||this.touch>.6)&&Math.hypot(v.x,v.z)<5);
    if(contact && !this.grounded){
      this.jumping=false;
      this.impact=clamp(-v.y/22,0,1);sound('touchdown');
    }
    if(p.y<=limit && v.y<0)v.y=0;
    this.grounded=contact;
    this.touch=damp(this.touch,contact?1:0,11,dt);
    this.distance+=Math.hypot(p.x-x,p.y-y,p.z-z);
    this.acceleration=damp(this.acceleration,clamp((v.length()-this.speed)/(dt*220),-1,1),6,dt);
    this.speed=v.length();
    if(!this.supersonic && this.speed>=343){
      this.supersonic=true;this.burst=1;sound('sonic');
    }else if(this.speed<295)this.supersonic=false;
    this.drive=damp(this.drive,clamp(v.dot(this.forward)/31,0,1),braking?7.3:4.5,dt);
  }
}
