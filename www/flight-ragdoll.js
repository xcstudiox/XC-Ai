import {Vector3,Quaternion,Matrix4,MathUtils,Euler} from './vendor/three.module.js';
import {extent} from './flight-region.js';

const step=1/120;
const {clamp,smoothstep}=MathUtils;
const up=new Vector3(0,1,0);
const sides=['L','R'];
const profiles={
  building:[.31,.45,6.2],tree:[.17,.72,9.1],highway:[.24,.68,4.6],
  bridge:[.25,.54,7.4],terrain:[.09,.66,4],rock:[.19,.55,5.7],
  street:[.13,.47,4.8],water:[0,.78,4.1],fall:[0,1,2.35]
};

// A 120 Hz position-based skeleton. The constrained particles start on the
// animated joints, including when a collision happens in the middle of a roll.
export class SuitRagdoll {
  constructor(model,world,notify){
    this.model=model;this.world=world;this.notify=notify;
    this.joints={};this.bars=[];
    this.particles=[];
    const node=(name,r,mass)=>{
      const p={bone:model.getObjectByName(name),radius:r,inv:1/mass,
        x:new Vector3(),old:new Vector3(),velocity:new Vector3(),normal:new Vector3()};
      this.joints[name]=p;this.particles.push(p);
    };
    node('Pelvis',.2,12);node('Chest',.245,16);node('Helmet',.18,5);
    for(const s of sides){
      node('Shoulder'+s,.125,4);node('Elbow'+s,.114,2);node('Wrist'+s,.095,1.2);
      node('Hip'+s,.133,5);node('Knee'+s,.13,4);node('Boot'+s,.145,2.5);
    }
    this.delta=new Vector3();this.axis=new Vector3();this.target=new Vector3();
    this.up=new Vector3();this.side=new Vector3();this.front=new Vector3();
    this.basis=new Matrix4();this.q=new Quaternion();this.local=new Quaternion();
    this.swing=new Quaternion();this.hinge=new Euler();
    this.reference=new Vector3();this.plane=new Vector3();this.cross=new Vector3();
    this.frame=new Quaternion();this.seed=new Vector3();this.recoveryOrigin=new Vector3();
    this.reset();
  }
  reset(){
    this.active=false;this.weight=this.age=this.acc=this.cooldown=this.blend=0;
    this.wet=false;this.groundTime=0;this.kind='';this.lastHit=-1;
  }
  start(pilot,kind,normal){
    if(this.active||this.cooldown>0||!profiles[kind])return false;
    this.reset();this.active=true;this.weight=1;this.kind=kind;
    this.model.updateWorldMatrix(true,true);
    const j=this.joints;
    for(const p of this.particles)p.bone.getWorldPosition(p.x);
    this.bars.length=0;
    const link=(a,b,stiff=1,range=null)=>{
      a=j[a];b=j[b];const d=a.x.distanceTo(b.x);
      this.bars.push({a,b,stiff,min:range?.[0]??d,max:range?.[1]??d});
    };
    link('HipR','HipL');link('ShoulderR','ShoulderL');
    link('Pelvis','Chest');link('Chest','Helmet',.85,[.395,.472]);
    link('Pelvis','Helmet',.48,[.71,.87]);
    for(const s of sides){
      const hip='Hip'+s,knee='Knee'+s,foot='Boot'+s,shoulder='Shoulder'+s;
      const elbow='Elbow'+s,wrist='Wrist'+s;
      link(hip,'Pelvis');link(hip,'Chest',.93);
      link(shoulder,'Chest');link(shoulder,'Pelvis',.92);
      link(hip,shoulder,.78);link(hip,'Shoulder'+(s==='L'?'R':'L'),.79);
      link(shoulder,'Helmet',.4,[.31,.46]);
      link(hip,knee);link(knee,foot);link(hip,foot,.95,[.42,1.069]);
      link(shoulder,elbow);link(elbow,wrist);link(shoulder,wrist,.86,[.245,.608]);
      link('Chest',knee,.65,[.48,.996]);link('Pelvis',elbow,.42,[.34,1.1]);
      link('Chest',wrist,.8,[.315,1.15]);link('Pelvis',wrist,.65,[.25,1.4]);
    }
    link('KneeR','KneeL',.87,[.26,.99]);link('BootR','BootL',.72,[.26,1.45]);
    const [bounce,slide,spin]=profiles[kind];
    const v=this.seed.copy(pilot.vel).clampLength(0,24);
    const toward=Math.min(0,v.dot(normal));
    v.addScaledVector(normal,-toward).multiplyScalar(slide);
    if(kind!=='fall')v.addScaledVector(normal,Math.max(kind==='water'?0:2.1,-toward*bounce));
    if(kind==='water')v.y=-7;
    if(kind==='fall')v.y=-1.4;
    const sign=pilot.bank<0?-1:1;
    this.axis.crossVectors(pilot.forward,up);
    if(kind==='tree')this.axis.copy(up).multiplyScalar(sign);
    else if(kind==='bridge')this.axis.copy(pilot.forward).multiplyScalar(sign);
    else if(kind==='building')this.axis.addScaledVector(up,sign*.9);
    this.axis.normalize().multiplyScalar(spin);
    for(const p of this.particles){
      this.delta.subVectors(p.x,j.Pelvis.x);
      p.velocity.crossVectors(this.axis,this.delta).add(v);
      if(p.inv>.45)p.velocity.y+=(p===j.WristR?3:-1.7);
      p.old.copy(p.x);
    }
    pilot.acceleration=pilot.roll=pilot.bank=pilot.drive=pilot.runup=pilot.boost=pilot.lift=pilot.walk=pilot.jog=pilot.burst=0;
    pilot.grounded=pilot.supersonic=pilot.brake=false;
    if(pilot.submerged)this.wet=true;
    pilot.resetWater();
    pilot.touch=pilot.impact=0;pilot.hit=.45;
    this.notify(kind,j.Pelvis.x,normal);
    return true;
  }
  solve(){
    for(const {a,b,stiff,min,max} of this.bars){
      const delta=this.delta.subVectors(b.x,a.x),d=delta.length();
      if(d<1e-6||d>=min&&d<=max)continue;
      const k=stiff*(d-clamp(d,min,max))/(d*(a.inv+b.inv));
      a.x.addScaledVector(delta,k*a.inv);b.x.addScaledVector(delta,-k*b.inv);
    }
  }
  step(){
    this.age+=step;
    let contact=false,water=false;
    for(const p of this.particles){
      p.old.copy(p.x);p.normal.set(0,0,0);
      const immersed=p.x.y<.15;
      p.velocity.y+=step*(-9.81+(immersed?clamp((.18-p.x.y)*68,0,29):0));
      p.velocity.multiplyScalar(immersed?.96:.9984);
      p.x.addScaledVector(p.velocity,step);
    }
    for(let n=0;n<7;n++){
      this.solve();
      if(n!==0&&n!==3&&n!==6)continue;
      for(const p of this.particles){
        const h=this.world.contact(p.x,p.radius);
        if(!h)continue;
        const {normal,depth}=h;
        p.x.addScaledVector(normal,Math.min(.55,depth+.0001));p.normal.copy(normal);
        if(normal.y>.48)contact=true;
        if(this.age-this.lastHit>.48&&p.velocity.dot(normal)<-6){
          this.notify('bounce',p.x,normal);this.lastHit=this.age;
        }
      }
    }
    for(const p of this.particles){
      p.velocity.subVectors(p.x,p.old).multiplyScalar(1/step);
      const n=p.normal;
      if(n.lengthSq()){
        const vn=p.velocity.dot(n);
        p.velocity.addScaledVector(n,-vn).multiplyScalar(n.y>.5?.76:.88)
          .addScaledVector(n,clamp(vn,0,1.6));
      }
      p.velocity.clampLength(0,27);
      if(p.x.y<.05)water=true;
    }
    if(water&&!this.wet){
      this.wet=true;
      this.notify('splash',this.joints.Pelvis.x,up);
    }
    if(water||contact)this.groundTime+=step;
    else this.groundTime=Math.max(0,this.groundTime-step*.32);
  }
  recover(pilot){
    // Search for a valid upright capsule, including under the bridge deck.
    const center=this.joints.Pelvis.x,pos=pilot.pos,probe=this.target;
    this.recoveryOrigin.copy(center);
    let ok=false;
    for(const radius of [0,1.5,3,5,9,15]){
      for(let i=0;i<(radius?12:1);i++){
        const a=i*Math.PI/6;
        const x=clamp(center.x+radius*Math.cos(a),-extent.x+1,extent.x-1);
        const z=clamp(center.z+radius*Math.sin(a),extent.north+1,extent.south-1);
        probe.set(x,center.y+1.3,z);
        const h=this.world.floor(probe);
        probe.y=Math.max(h?h+1.24:2.8,center.y+.3);
        if(!this.world.collision(probe)&&!this.world.contact(probe,.68)){
          this.seed.copy(probe);ok=true;break;
        }
      }
      if(ok)break;
    }
    if(!ok){
      this.seed.copy(center);this.seed.y=Math.max(3,center.y);
      while(this.seed.y<700&&this.world.collision(this.seed))this.seed.y+=1;
    }
    this.blend=.001;this.notify('recover',pos,up);
  }
  advance(dt,pilot,lift){
    this.cooldown=Math.max(0,this.cooldown-dt);
    if(!this.active)return;
    pilot.elapsed+=dt;pilot.hit=Math.max(0,pilot.hit-dt);
    if(!this.blend){
      this.acc+=Math.min(.1,dt);
      while(this.acc>=step){this.acc-=step;this.step();}
      const root=this.joints.Pelvis;
      pilot.distance+=pilot.pos.distanceTo(root.x);
      pilot.pos.copy(root.x);pilot.vel.copy(root.velocity);pilot.speed=pilot.vel.length();
      if(this.age>.48&&lift||this.groundTime>1.12||this.age>6.4)this.recover(pilot);
    }
    if(this.blend){
      this.blend=Math.min(1,this.blend+dt/.7);
      this.weight=1-smoothstep(this.blend,0,1);
      pilot.pos.lerpVectors(this.recoveryOrigin,this.seed,1-this.weight);
      pilot.vel.set(0,0,0);pilot.speed=0;
      if(this.blend===1){
        this.active=false;this.cooldown=.85;
        const h=this.world.floor(pilot.pos);
        pilot.grounded=!!h&&pilot.pos.y<=h+1.29&&!lift;
        pilot.touch=pilot.grounded?1:0;
      }
    }
  }
  pose(){
    if(!this.active)return;
    const j=this.joints,weight=this.weight,hip=j.Pelvis.bone;
    // Fit the pelvis frame to the physical torso, then solve each limb in
    // parent space. Bind lengths stay intact even during a hard contact.
    this.up.subVectors(j.Chest.x,j.Pelvis.x).normalize();
    this.side.subVectors(j.HipL.x,j.HipR.x).normalize();
    this.front.crossVectors(this.side,this.up).normalize();
    this.side.crossVectors(this.up,this.front).normalize();
    this.frame.setFromRotationMatrix(this.basis.makeBasis(this.side,this.up,this.front));
    hip.parent.getWorldQuaternion(this.local);
    hip.quaternion.slerp(this.local.invert().multiply(this.frame),weight);
    hip.position.lerp(hip.parent.worldToLocal(this.target.copy(j.Pelvis.x)),weight);
    const aim=(bone,dir,from,to,limit,end=null,flex=0)=>{
      const v=this.target.subVectors(j[to].x,j[from].x).normalize();
      bone.parent.getWorldQuaternion(this.local);
      v.applyQuaternion(this.local.invert());
      this.q.setFromUnitVectors(this.axis.copy(dir).normalize(),v);
      const angle=2*Math.acos(clamp(this.q.w,-1,1));
      if(angle>limit)this.q.slerp(this.swing.identity(),1-limit/angle);
      if(end){
        // Rotate the upper limb toward the bend plane. This lets a hand or
        // boot swing sideways without requiring a sideways knee or elbow.
        this.plane.subVectors(j[end].x,j[to].x).normalize().applyQuaternion(this.local);
        this.plane.crossVectors(v,this.plane);
        const bend=this.plane.length();
        if(bend>.025){
          this.plane.normalize();
          this.reference.set(flex,0,0).applyQuaternion(this.q);
          const twist=Math.atan2(v.dot(this.cross.crossVectors(this.reference,this.plane)),
            this.reference.dot(this.plane));
          const bound=flex>0?.86:1.52;
          this.q.premultiply(this.swing.setFromAxisAngle(v,clamp(twist,-bound,bound)*smoothstep(bend,.025,.31)));
        }
      }else if(flex){
        const h=this.hinge.setFromQuaternion(this.q);
        h.x=flex*clamp(h.x*flex,-.045,limit);
        h.y=clamp(h.y,-.2,.2);
        h.z=clamp(h.z,-.17,.17);
        this.q.setFromEuler(h);
      }
      bone.quaternion.slerp(this.q,weight);
    };
    const chest=j.Chest.bone,neck=this.model.getObjectByName('Neck');
    chest.parent.quaternion.slerp(this.local.identity(),weight);
    aim(chest,up,'Chest','Helmet',.38);
    aim(neck,up,'Chest','Helmet',.46);
    j.Helmet.bone.quaternion.slerp(this.local.identity(),weight);
    for(const s of sides){
      const shoulder=j['Shoulder'+s].bone,elbow=j['Elbow'+s].bone;
      const thigh=j['Hip'+s].bone,knee=j['Knee'+s].bone;
      const wrist=j['Wrist'+s].bone,forearm=wrist.parent,boot=j['Boot'+s].bone;
      shoulder.parent.quaternion.slerp(this.local.identity(),weight);
      aim(shoulder,elbow.position,'Shoulder'+s,'Elbow'+s,2.42,'Wrist'+s,-1);
      aim(elbow,this.delta.addVectors(forearm.position,wrist.position),'Elbow'+s,'Wrist'+s,2.18,null,-1);
      forearm.quaternion.slerp(this.local.identity(),weight);
      wrist.quaternion.slerp(this.local.identity(),weight*.91);
      aim(thigh,knee.position,'Hip'+s,'Knee'+s,1.73,'Boot'+s,1);
      aim(knee,boot.position,'Knee'+s,'Boot'+s,2.18,null,1);
      boot.quaternion.slerp(this.local.identity(),weight);
    }
  }
}
