import {Vector3} from './vendor/three.module.js';

// A closed script shared by game captions and the offline audio build.
// These are game events, never free-form input or assistant messages.
export const lines={
  mute:['Voice off. Captions active.',0],unmute:['Voice restored.',0],
  launch:['Ready for flight, sir.',0],walk:['Ground systems ready, sir.',0],
  dispatch:['Sir, a ferry has lost power. Disable both shore guns.',1],
  salvo:['Incoming fire. Break away, sir.',2],shield:['Armor integrity critical.',3],
  charge:['Reserve power low. Let the reactor recharge.',2],
  pickup:['Channel secure. Approach the ferry and hold position.',2],
  saved:['Passengers safe. Rescue complete, sir.',4],abort:['Armor offline. Rescue aborted.',4],
  fall:['Sir, you’re falling. Engage thrust.',3],
  bridge:['Bridge impact. Stabilizing.',3],highway:['Highway impact. Brace.',3],
  building:['Hull impact. Stabilizing.',3],tree:['Tree strike. Hold on.',3],
  terrain:['Hard landing. Recovering.',3],rock:['Rock strike. Stabilizing.',3],
  street:['Hard landing. Brace.',3],splash:['Water contact. Restarting jets.',4],
  sonic:['Supersonic, sir.',0],recover:['Control restored.',1],
  'risk:bridge':['Bridge ahead. Pull up.',2],'risk:highway':['Expressway ahead. Climb now.',2],
  'risk:tree':['Trees in your path.',2],'risk:building':['Building ahead. Break away.',2],
  'risk:terrain':['Terrain ahead. Pull up.',2],'risk:rock':['Rock face ahead. Climb.',2],
  'risk:water':['Water approaching fast.',2],'risk:street':['Ground approaching fast.',2]
};
export function clipName(id){return id.replace(':','-')+'.wav';}

export function danger(pilot,world,prediction){
  if(prediction)prediction.brace=0;
  if(pilot.grounded||pilot.diving||pilot.speed<16)return '';
  const probe=new Vector3(),limit=Math.min(1.25,295/pilot.speed);
  const increment=Math.max(.006,1.1/pilot.speed);
  for(let t=increment;t<=limit;t+=increment){
    probe.copy(pilot.pos).addScaledVector(pilot.vel,t);
    if(probe.y<1.3&&pilot.vel.y<0&&!world.floor(probe)){
      // A straight-line projection would "hit" the bottom past the surface.
      // An intentional dive slows in water and has its own depth limit.
      if(pilot.descent||pilot.vel.y>=-12||Math.hypot(pilot.vel.x,pilot.vel.z)<=24)return '';
      if(prediction)prediction.brace=Math.max(0,1-t/.52);
      return 'water';
    }
    if(!world.collision(probe))continue;
    const hit=world.contact(probe,1.14);
    if(!hit||hit.type==='boundary'||pilot.vel.dot(hit.normal)>-6)continue;
    if(hit.normal.y>.8&&Math.hypot(pilot.vel.x,pilot.vel.z)<12&&pilot.vel.y> -34)continue;
    if(prediction)prediction.brace=Math.max(0,1-t/.52);
    return hit.type;
  }
  return '';
}

// No queued commentary. Critical hits can preempt routine announcements, and
// each warning is dropped once its triggering event has passed.
export function copilot(panel,voice,enabled){
  const prediction={brace:0};
  const cooldown=new Map();
  const title=panel.querySelector('strong'),line=panel.querySelector('span');
  let time=0,until=0,priority=-1,check=0;
  function reset(){
    prediction.brace=0;
    time=until=check=0;priority=-1;cooldown.clear();panel.hidden=true;voice.stop?.();
  }
  function event(name){
    const item=Object.hasOwn(lines,name)&&lines[name];
    const feedback=name==='mute'||name==='unmute';
    if(!item||!feedback&&time<(cooldown.get(name)||0))return;
    const [text,p]=item;
    if(!feedback&&time<until&&p<=priority)return;
    priority=p;until=time+Math.max(1.6,text.length*.058+.58);
    cooldown.set(name,time+(name.startsWith('risk:')?8:3));
    panel.dataset.level=p>=2?'alert':'normal';
    title.textContent=p>=2?'XC   /   WARNING':'XC   /   FLIGHT';
    line.textContent=text;panel.hidden=false;
    if(name!=='mute'&&enabled())voice.play?.(name);
  }
  function update(dt,pilot,world,falling){
    time+=dt;
    if(time>=until){priority=-1;panel.hidden=true;}
    if(!pilot.free||falling){prediction.brace=0;return;}
    if(time<check)return;
    check=time+.1;
    const type=danger(pilot,world,prediction);
    if(type)event('risk:'+type);
  }
  return {event,update,reset,get brace(){return prediction.brace;}};
}
