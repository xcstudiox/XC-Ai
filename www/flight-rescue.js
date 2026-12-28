import * as T from './vendor/three.module.js';

// Simulated entirely in the flight scene. Training weapons are gated to this mode.
const V=(...p)=>new T.Vector3(...p);
const up=V(0,1,0);
export class Rescue {
  constructor(){this.reset(false);}
  reset(enabled,random=Math.random){
    this.active=enabled;this.result='';this.hull=this.energy=100;
    this.cool=this.hold=this.kick=this.punch=this.aim=this.lock=0;
    this.guns=[-1,1].map((side,i)=>({pos:V(side*42,3.23,-54),hp:100,delay:4+i*2,bolt:null}));
    this.ferry=V(0,2,-92-random()*56);
    this.target=this.guns[0].pos;
  }
  update(dt,p,keys,blocked,event,flash){
    if(!this.active)return;
    if(this.result){
      this.kick=this.punch=0;this.aim=T.MathUtils.damp(this.aim,0,14,dt);
      return;
    }
    this.cool=Math.max(0,this.cool-dt);
    this.kick=Math.max(0,this.kick-dt*4);
    this.punch=Math.max(0,this.punch-dt*3);
    const visible=goal=>{
      const n=Math.ceil(p.pos.distanceTo(goal)/1.4),test=V();
      for(let i=1;i<n-1;i++)if(blocked(test.lerpVectors(p.pos,goal,i/n)))return false;
      return true;
    };
    const sources=this.guns.filter(g=>g.hp>0);
    const gun=this.guns[this.lock];
    this.target=gun.hp?gun.pos:sources[0]?.pos||this.ferry;
    this.range=p.pos.distanceTo(this.target);
    this.clear=this.range<175&&!p.submerged&&visible(this.target);
    const weapon=keys('KeyH')?'punch':keys('KeyG')?'beam':keys('KeyK')?'pulse':'';
    const cost=weapon==='beam'?48:weapon==='punch'?0:10;
    const fire=weapon&&sources.length&&this.clear&&(weapon!=='punch'||this.range<=5);
    this.aim=T.MathUtils.damp(this.aim,fire?1:0,17,dt);
    if(!this.cool)this.energy=Math.min(100,this.energy+dt*23);
    if(fire&&!this.cool&&this.aim>.68){
      if(this.energy<cost){event('charge');}
      else {
        const target=gun.hp?gun:sources[0];
        this.energy-=cost;
        this.cool=weapon==='beam'?.86:weapon==='pulse'?.27:.44;
        this.kick=weapon==='beam'?1:.46;this.punch=weapon==='punch'?1:0;
        target.hp=Math.max(0,target.hp-(weapon==='beam'?64:weapon==='pulse'?21:100));
        flash(weapon,target.pos);
        if(!target.hp){
          target.bolt=null;flash('destroy',target.pos);
          if(sources.length===1)event('pickup');
          else this.lock=1-this.guns.indexOf(target);
        }
      }
    }
    for(const g of this.guns){
      if(!g.hp)continue;
      if(g.bolt){
        const b=g.bolt;
        b.old.copy(b.pos);b.pos.addScaledVector(b.v,dt);b.ttl-=dt;
        const hit=b.line.closestPointToPoint(p.pos,true,b.near).distanceTo(p.pos)<1.65;
        if(hit){
          this.hull=Math.max(0,this.hull-14);
          this.kick=1;p.hit=1;flash('damage',p.pos);
          if(!this.hull){this.result='Armor offline';event('abort');return;}
          if(this.hull<35)event('shield');
        }
        if(hit||blocked(b.pos)||b.ttl<=0||b.pos.y<0)g.bolt=null;
      }else if((g.delay-=dt)<=0&&p.pos.distanceTo(g.pos)<168&&!p.submerged&&visible(g.pos)){
        const pos=g.pos.clone(),old=pos.clone();
        g.bolt={pos,old,v:p.pos.clone().sub(pos).normalize().multiplyScalar(47),line:new T.Line3(old,pos),near:V(),ttl:4.1};
        g.delay=3.6+Math.random()*1.4;event('salvo');flash('salvo',pos);
      }
    }
    if(!sources.length){
      this.hold=this.range<=13&&p.speed<8&&!p.submerged?this.hold+dt:0;
      if(this.hold>=1.6){this.result='Passengers safe';event('saved');flash('saved',this.ferry);}
    }
  }
}

function cue(kind){
  const mixer=window.XCAudio,ctx=mixer?.context;
  if(!ctx||!mixer.jetsBus)return;
  const source=ctx.createOscillator(),envelope=ctx.createGain(),t=ctx.currentTime;
  const [f,to,duration]=kind==='beam'?[820,51,.41]:kind==='salvo'?[280,61,.24]:[1470,133,.14];
  source.type='triangle';source.frequency.setValueAtTime(f,t);source.frequency.exponentialRampToValueAtTime(to,t+duration);
  envelope.gain.setValueAtTime(.001,t);envelope.gain.exponentialRampToValueAtTime(.16,t+.008);
  envelope.gain.exponentialRampToValueAtTime(.001,t+duration);
  source.connect(envelope);envelope.connect(mixer.jetsBus);
  source.onended=()=>{source.disconnect();envelope.disconnect();};source.start(t);source.stop(t+duration);
}

export function rescueScene(scene,root,rig,radio,effects,sound){
  const game=new Rescue(),group=new T.Group();scene.add(group);
  const hud=root.querySelector('#rescue-hud'),badge=root.querySelector('#rescue-mark');
  const metal=new T.MeshStandardMaterial({color:0x495260,metalness:.67,roughness:.35});
  const enamel=new T.MeshStandardMaterial({color:0xebebe1,roughness:.47});
  const dark=new T.MeshStandardMaterial({color:0x122330,roughness:.22,metalness:.57});
  const warning=new T.MeshBasicMaterial({color:0xff6032,toneMapped:false});
  const safety=new T.MeshStandardMaterial({color:0xf29733});
  const panel=(parent,geo,mat,x,y,z)=>{
    const m=new T.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);m.castShadow=true;return m;
  };
  const cube=new T.BoxGeometry();
  function box(parent,mat,x,y,z,w,h,d){
    const b=panel(parent,cube,mat,x,y,z);b.scale.set(w,h,d);return b;
  }
  const stations=game.guns.map(g=>{
    const base=new T.Group();group.add(base);base.position.copy(g.pos);
    panel(base,new T.CylinderGeometry(1.01,1.42,1.15,16),metal,0,-1.18,0);
    panel(base,new T.CylinderGeometry(1.17,1.17,.23,24),dark,0,-.56,0);
    const head=new T.Group();base.add(head);
    box(head,metal,0,0,0,1.35,1.07,1.8);box(head,warning,0,.2,.94,.84,.108,.1);
    for(const s of [-1,1]){
      box(head,dark,s*.81,0,-.16,.33,.72,1.68);
      panel(head,new T.CylinderGeometry(.21,.18,1.82,12),metal,s*.84,0,.99).rotation.x=Math.PI*.5;
      panel(head,new T.TorusGeometry(.165,.04,6,16),warning,s*.84,0,1.9);
    }
    const shot=panel(group,new T.CapsuleGeometry(.16,1.67,3,8).rotateX(Math.PI/2),warning,0,0,0);
    return {head,shot};
  });
  const ferry=new T.Group();group.add(ferry);
  for(const s of [-1,1]){
    panel(ferry,new T.CylinderGeometry(.54,.79,11.7,10).rotateX(Math.PI/2),dark,s*1.51,-1.59,0);
    for(let z=-4;z<=4;z+=2)box(ferry,enamel,1.76*s,.13,z,.1,1.57,.12);
    panel(ferry,new T.TorusGeometry(.39,.108,8,22).rotateY(Math.PI/2),safety,s*1.89,.07,2.9);
  }
  box(ferry,enamel,0,-.91,0,4.28,.58,11.25);box(ferry,dark,0,.06,0,3.46,1.47,8.17);
  box(ferry,enamel,0,.93,0,3.97,.24,8.86);box(ferry,safety,0,1.12,0,1.52,.31,2.6);
  box(ferry,metal,0,1.9,.6,.1,1.48,.1);box(ferry,warning,0,2.6,.6,.32,.23,.32);
  const ray=panel(group,new T.CylinderGeometry(1,1,1,12).rotateX(Math.PI/2),
    new T.MeshBasicMaterial({color:0x91f7ff,transparent:true,depthWrite:false,toneMapped:false}),0,0,0);
  const origin=V(),dest=V(),ndc=V();let timer=0,beam=false;
  function flash(kind,point){
    if(kind==='saved'){sound('notify');return;}
    if(kind==='destroy'||kind==='damage'||kind==='punch'){sound('impact');effects.burst('building',point,up);return;}
    cue(kind);if(kind==='salvo')return;
    effects.burst('bounce',point,up);
    dest.copy(point);beam=kind==='beam';timer=beam?.33:.109;
  }
  function reset(enabled){
    game.reset(enabled);timer=0;ray.visible=false;
    group.visible=enabled;hud.hidden=badge.hidden=!enabled;
    root.classList.toggle('rescue',enabled);
    for(const {shot} of stations)shot.visible=false;
    if(enabled)radio.event('dispatch');
  }
  reset(false);
  function draw(dt,p,camera,time){
    if(!game.active)return;
    ferry.position.copy(game.ferry);ferry.position.y+=.12*Math.sin(2*time);
    ferry.rotation.z=.026*Math.cos(time*1.65);
    stations.forEach(({head,shot},i)=>{
      const g=game.guns[i];
      head.visible=!!g.hp;if(head.visible)head.lookAt(p.pos);
      shot.visible=!!g.bolt&&!game.result;
      if(shot.visible){shot.position.copy(g.bolt.pos);shot.lookAt(g.bolt.old);}
    });
    ray.visible=timer>0;
    if(ray.visible){
      (beam?rig.reactor:rig.nozzles[0]).getWorldPosition(origin);
      const r=beam?.18:.059;
      ray.position.lerpVectors(origin,dest,.5);ray.scale.set(r,r,origin.distanceTo(dest));ray.lookAt(dest);
      ray.material.opacity=Math.min(1,timer*14);timer-=dt;
    }
    const gun=game.guns.find(g=>g.pos===game.target);
    const prompt=gun?(game.clear?'Gun integrity  '+gun.hp+'%':'Move into range'):(game.hold?'Boarding '+Math.min(100,Math.round(100*game.hold/1.6))+'%':'Hold near ferry');
    hud.textContent=(game.result||prompt)+'   /   Armor '+game.hull+'   ·   Power '+Math.floor(game.energy);
    camera.updateMatrixWorld();
    ndc.copy(game.target).project(camera);
    const behind=ndc.z>1;
    const x=T.MathUtils.clamp(behind?-ndc.x:ndc.x,-.78,.78);
    badge.style.left=(50+50*x)+'%';badge.style.top=(50-50*T.MathUtils.clamp(ndc.y,-.43,.5))+'%';
    badge.hidden=!!game.result;
    badge.textContent=(behind?'Behind  ':gun?'Gun  ':'Ferry  ')+Math.round(game.range||0)+' m';
  }
  return {game,reset,draw,update:(dt,p,keys,blocked)=>game.update(dt,p,keys,blocked,id=>radio.event(id),flash)};
}
