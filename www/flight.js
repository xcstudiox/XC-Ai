// Blue Meridian • an original flight trial along a tidal channel.
// Stream this module only on entry. All geometry, textures and shaders stay local.
import * as T from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

import {Pilot,course} from './flight-model.js';
import {propulsion} from './propulsion.js';
import {motionPlayer,motionPanel} from './flight-motion.js';
import {rigSuit} from './flight-rig.js';
import {world} from './flight-city.js';
import {presets,loadMaterials} from './flight-sky.js';
import {flightFX} from './flight-fx.js';
import {mouseLook} from './flight-look.js';
import {SuitRagdoll} from './flight-ragdoll.js';
import {flightRadio} from './flight-radio.js';
import {copilot} from './flight-copilot.js';
import {waterMotion} from './flight-wake.js';
import {ground} from './flight-region.js';
import {downwash} from './flight-downwash.js';
import {rescueScene} from './flight-rescue.js';
import {impacts} from './flight-debris.js';
import {district,streetAssets} from './flight-district.js';
const {clamp, damp}=T.MathUtils;
const V=(...xyz)=>new T.Vector3(...xyz);

const color = hex => new T.MeshBasicMaterial({color:hex});
const tau=2*Math.PI;
function mesh(parent,geometry,material,x=0,y=0,z=0) {
  const m=new T.Mesh(geometry,material);
  m.position.set(x,y,z);
  parent.add(m);
  return m;
}
function tex(w,h,paint) {
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  paint(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);
  t.colorSpace=T.SRGBColorSpace;
  return t;
}
function arcGates(scene) {
  const steel=new T.MeshStandardMaterial({color:0x153454,metalness:.72,roughness:.31});
  const emit=color(0x71faff), stripe=color(0xffad49);
  const frame=new T.TorusGeometry(8.35,.27,8,80), rail=new T.TorusGeometry(8,.15,6,80);
  const marker=new T.BoxGeometry(.58,1.88,.32);
  return course.map((xyz,i)=>{
    const ring=new T.Group();
    ring.position.set(...xyz);
    mesh(ring,frame,steel);
    mesh(ring,rail,emit);
    for(let j=0;j<12;j++){
      const angle=j*tau/12;
      mesh(ring,marker,j%3?emit:stripe,-8.75*Math.sin(angle),8.75*Math.cos(angle),0).rotation.z=angle;
    }
    const glow=new T.MeshBasicMaterial({transparent:true,opacity:.12,color:0x00edff,blending:T.AdditiveBlending,depthWrite:false});
    mesh(ring,new T.TorusGeometry(8.07,.71,8,80),glow);
    scene.add(ring);
    ring.visible=false;
    return ring;
  });
}

export async function mount(root,signal,options={},save=()=>{}) {
  const $=q=>root.querySelector(q), keys=new Set();
  const title=$('#flight-intro'),launch=$('#launch'),info=$('#flight-info'),marker=$('#flight-target');
  const gates=$('#gates'),speed=$('#speed'),timer=$('#flight-time');
  const alerts=$('#flight-voice'),recover=$('#flight-recover');
  alerts.checked=options.voice!==false;
  const voice=flightRadio(window.XCAudio,signal);
  const radio=copilot($('#flight-radio'),voice,()=>alerts.checked);
  const sound=name=>{
    if(name==='splash'||name==='breach')water.hit(pos,pilot.vel,name==='breach');
    window.XCAudio?.event(name);
    if(name==='sonic')radio.event(name);
  };
  const on=(node,event,fn)=>node.addEventListener(event,fn,{signal});
  const graphics=$('#flight-quality'),light=$('#flight-light'),boot=$('#flight-boot');
  graphics.value=Object.hasOwn(presets,options.quality)?options.quality:(matchMedia('(pointer:coarse)').matches?'Medium':'High');
  light.value=[...light.options].some(o=>o.value===options.light)?options.light:'cycle';
  const saveFlight=()=>save({quality:graphics.value,light:light.value,voice:alerts.checked});
  on(alerts,'change',()=>{if(!alerts.checked)voice.stop?.();saveFlight();});
  const settings={preset:presets[graphics.value],light:light.value};
  const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  function stage(n,msg){
    boot.querySelector('progress').value=n;
    boot.querySelector('small').textContent=msg;
  }
  stage(.25,'Calibrating optics');
  const renderer=new T.WebGLRenderer({antialias:settings.preset.pixels>1400000,powerPreference:'high-performance',alpha:false});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.04;
  root.prepend(renderer.domElement);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,.08,2400);
  let run=false,time=0,last=null,rig,city;
  const contact=mesh(scene,new T.PlaneGeometry(2.22,1.36),new T.MeshBasicMaterial({
    map:tex(96,96,c=>{
      const g=c.createRadialGradient(48,48,1,48,48,48);
      g.addColorStop(0,'#03070d');g.addColorStop(1,'#03070d00');c.fillStyle=g;c.fillRect(0,0,96,96);
    }),depthWrite:false,transparent:true,polygonOffset:true,polygonOffsetFactor:-1
  }));
  contact.rotation.x=-Math.PI/2;contact.visible=false;
  const pilot=new Pilot(),{pos}=pilot,aim=V(),focus=V(),offset=V();
  const rescueButton=$('#rescue-flight'),walkButton=$('#walk-flight'),freeButton=$('#free-flight'),retry=$('#retry-flight'),rollButton=$('#barrel-roll');
  const meter=$('.thrust-meter span'),boostKey=$('[data-key="ShiftLeft"]'),liftKey=$('[data-key="Space"]');
  let walking=false,footStart=false;
  function groundUI(active){
    if(active===walking)return;
    walking=active;
    root.classList.toggle('on-foot',active);
    boostKey.textContent=active?'RUN':'BOOST';
    liftKey.textContent=active?'FLY':'UP';
    meter.textContent=active?'PACE':'THRUST';
  }
  const engine=propulsion(window.XCAudio,signal);
  const pressed=(code)=>Number(keys.has(code));
  const dispose=(group)=>{
    group.traverse(o=>{
      o.geometry?.dispose();
      if (o.material){
        for (const p of Object.values(o.material)) if (p?.isTexture) p.dispose();
        o.material.dispose();
      }
      o.skeleton?.dispose();
      if(o.isInstancedMesh)o.dispose();
    });
  };
  signal.addEventListener('abort',()=>{
    renderer.setAnimationLoop(null);
    rig?.dispose();
    dispose(scene);
    scene.environment?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    root.classList.remove('airborne','tumbling');
    radio.reset();recover.hidden=true;
    title.hidden=false;marker.hidden=true;
    launch.textContent='Time trial';
    root.classList.remove('rescue');$('#rescue-hud').hidden=$('#rescue-mark').hidden=true;
    groundUI(false);rescueButton.disabled=walkButton.disabled=freeButton.disabled=true;
    root.classList.remove('free','overdrive');
    gates.textContent=speed.textContent=timer.textContent='';
  },{once:true});
  // Adapt only after sustained frame pressure. UI resolution is independent
  // from WebGL, and resolution recovers with hysteresis on faster devices.
  let quality=1,average=16,samples=0,rate=0,frames=0,measuredAt=0,wide=false,readoutTime=-1;
  function resize(){
    const w=root.clientWidth,h=root.clientHeight;
    wide=w>720;
    const ratio=quality*Math.min(devicePixelRatio,1.6,Math.sqrt(settings.preset.pixels/(w*h)));
    if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio);
    if(renderer.domElement.clientWidth!==w || renderer.domElement.clientHeight!==h)renderer.setSize(w,h);
    renderer.domElement.dataset.aspect=String(w/h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  }
  resize();on(window,'resize',resize);
  const observer=new ResizeObserver(()=>{if(!signal.aborted&&root.clientWidth&&root.clientHeight)resize();});
  observer.observe(root);signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  for(const select of [graphics,light])on(select,'change',()=>{
    settings.preset=presets[graphics.value];settings.light=light.value;
    quality=1;average=16;samples=0;rate=frames=measuredAt=0;resize();
    saveFlight();
  });
  const [assets,bytes,street,motionBytes]=await Promise.all([
    loadMaterials(signal,n=>stage(.35+n*.19,'Loading surface maps')),
    fetch('./assets/Octane.glb',{signal}).then(r=>{
    if (!r.ok) throw Error('Flight model '+r.status);
    return r.arrayBuffer();
  }),streetAssets(signal),fetch('./assets/xc-motion.bin',{signal}).then(r=>{
    if(!r.ok)throw Error('Suit motions '+r.status);
    return r.arrayBuffer();
  }),voice.loaded]);
  settings.street=street;
  signal.throwIfAborted();
  stage(3,'Building the waterfront');
  const sea=world(scene,renderer,signal,assets,settings),rings=arcGates(scene);
  const gltf=await new GLTFLoader().parseAsync(bytes,'');
  if (!signal.aborted)city=await district(scene,sea,signal);
  const suit=gltf.scene;
  if(signal.aborted){dispose(suit);return;}
  suit.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    o.frustumCulled=false;
    o.castShadow=o.receiveShadow=true;
    settings.suitMaterial=o.material;
    o.material.emissiveIntensity=2.35;
    o.material.color.multiplyScalar(1.48);
    o.material.metalness=.79;
    o.material.roughness=.84;
    o.material.envMapIntensity=2.14;
    o.material.map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  });
  // Secondary view draws district geometry, street lamps and aircraft only.
  scene.traverse(o=>{if(o!==sea && !o.material?.transparent)o.layers.enable(1);});
  const hero=new T.Group();
  hero.add(suit);scene.add(hero);
  suit.position.y=-1.2;
  rig=rigSuit(scene,suit,tex);
  const motion=motionPlayer(motionBytes,suit);
  const drawMotion=motionPanel(root,title,motion,on,signal);
  const composite=flightFX(renderer,signal,settings,rig.nozzles);
  const {view,request,release}=mouseLook(renderer.domElement,root,on,signal,()=>run);
  const effects=impacts(scene);
  const surfaceFX=downwash(scene,settings,sea.userData.parks,tex);
  const rescue=rescueScene(scene,root,rig,radio,effects,sound);
  const cycleTarget=()=>{if(run&&rescue.game.active)rescue.game.lock=1-rescue.game.lock;};
  on($('#rescue-switch'),'click',cycleTarget);
  const water=waterMotion(scene,sea,rig.nozzles);
  const ragdoll=new SuitRagdoll(suit,sea.userData,(kind,point,normal)=>{
    if(kind==='water')return; // The first submerged joint triggers the splash.
    if(kind==='recover'){sound('launch');return;}
    if(kind!=='bounce')radio.event(kind);
    if(kind==='fall')return;
    if(kind==='splash'){
      water.hit(point,pilot.vel);
      window.XCAudio?.event('splash');
      return;
    }
    effects.burst(kind,point,normal);
    sound(kind==='tree'?'branch':kind==='bounce'?kind:'impact');
  });
  function tumble(kind,normal){
    hero.position.copy(pos);
    return ragdoll.start(pilot,kind,normal);
  }
  function react(reason,point){
    if(ragdoll.cooldown||ragdoll.active)return false;
    if(reason==='water'||reason==='fall')return tumble(reason,V(0,1,0));
    const hit=sea.userData.contact(point,reason==='dive'?1.41:1.15);
    if(hit?.type==='boundary')return false;
    const normal=hit?.normal||pilot.vel.clone().normalize().negate();
    if(reason==='collision'&&-pilot.vel.dot(normal)<5)return false;
    return tumble(hit?.type||(reason==='dive'?'terrain':'building'),normal);
  }
  stage(4,'Preparing flight systems');
  const controls=
    'Mouse   Look   ·   Hold RMB   Free look   ·   F   Center\nW / S   Move   ·   A / D   Turn   ·   Shift   Boost / run\nSpace   Rise / recover   ·   C   Land / dive   ·   Q / E   Roll\nZ / X   Strafe   ·   B   Brake   ·   N   Crouch   ·   J   Jump\nTab   Release mouse   ·   R   Reset   ·   V   Voice';
  const help=()=>matchMedia('(pointer:coarse),(max-width:760px)').matches ?
    'Swipe to look. Hold ▲ to move, FLY or UP to rise and DN to land or dive.' : controls;
  info.textContent='Race through ten gates or explore the city.\n'+help();
  on(window,'resize',()=>{
    if(!run && launch.textContent==='Time trial')info.textContent='Race through ten gates or explore the city.\n'+help();
  });
  function start(free,foot=false,event,mission=false) {
    if (run || motion.preview || signal.aborted || launch.disabled)return;
    motion.reset();
    turnIn=title.hidden?0:hero.rotation.y-Math.PI;
    footStart=foot;
    pilot.home(free,foot);groundUI(foot);
    radio.reset();ragdoll.reset();view.reset();effects.clear();
    recover.hidden=true;root.classList.remove('tumbling');
    pilot.tideEpoch=time;water.clear();
    if(foot)turnIn=0;
    yaw=drive=sway=climb=0;camera.fov=52;
    last=null;run=true;
    title.hidden=true;marker.hidden=free;
    root.classList.add('airborne');
    root.classList.toggle('free',free);
    launch.blur();freeButton.blur();walkButton.blur();
    camera.position.set(0,39.25,4.46);
    focus.set(0,38.62,-1.3);
    keys.clear();
    request(event);
    sound(foot?'footstep':'launch');
    rescue.reset(mission);
    pilot.combat=mission?rescue.game:null;
    if(!mission)radio.event(foot?'walk':'launch');
  }
  function end(reason){
    groundUI(false);
    run=false;
    rescue.reset(false);pilot.combat=null;
    release();radio.reset();ragdoll.reset();view.reset();effects.clear();water.clear();
    recover.hidden=true;root.classList.remove('tumbling');
    title.hidden=false;marker.hidden=true;
    root.classList.remove('airborne','free','overdrive');
    launch.textContent=reason?'Fly again':'Time trial';
    info.textContent=reason==='win'?'All ten gates cleared in '+pilot.elapsed.toFixed(2)+' seconds.':
      reason==='timeout'?'Time expired. You cleared '+pilot.index+' of 10 gates.\nUse boost on straight sections.':
      'Race through ten gates or explore the city.\n'+help();
    sound('notify');keys.clear();
    pilot.home();
    gates.textContent=speed.textContent=timer.textContent='';
  }
  const roll=direction=>{if(run && !ragdoll.active && pilot.maneuver(direction))sound('roll');};
  on(launch,'click',e=>start(false,false,e));
  on(freeButton,'click',e=>start(true,false,e));
  on(rescueButton,'click',e=>start(true,false,e,true));
  on(walkButton,'click',e=>start(true,true,e));
  on(retry,'click',()=>end(null));
  on(rollButton,'click',()=>roll(pilot.bank<0?-1:1));
  on(document,'keydown',e=>{
    if(motion.preview||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.code==='Enter' && !run && !e.repeat && !launch.disabled && !e.target.matches?.('button,select')){e.preventDefault();start(false,false,e);return;}
    if(!run)return;
    if (e.code==='KeyV'&&!e.repeat){
      alerts.checked=!alerts.checked;alerts.dispatchEvent(new Event('change'));
      radio.event(alerts.checked?'unmute':'mute');return;
    }
    if (e.code==='KeyR' && !e.repeat){const free=pilot.free;run=false;start(free,footStart,undefined,rescue.game.active);return;}
    if (['KeyQ','KeyE'].includes(e.code) && !e.repeat){roll(e.code==='KeyQ'?-1:1);return;}
    if(e.code==='KeyT'&&!e.repeat){cycleTarget();return;}
    if (!['KeyH','KeyK','KeyG','KeyZ','KeyX','KeyB','KeyJ','KeyN','KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyC','ShiftLeft','ShiftRight'].includes(e.code))return;
    e.preventDefault();
    keys.add(e.code);
  });
  on(document,'keyup',e=>keys.delete(e.code));
  on(window,'blur',()=>{keys.clear();last=null;});
  on(document,'visibilitychange',()=>{keys.clear();last=null;});
  for(const b of root.querySelectorAll('[data-key]')){
    on(b,'pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);keys.add(b.dataset.key);});
    on(b,'lostpointercapture',()=>keys.delete(b.dataset.key));
  }
  const collision=sea.userData.collision;
  const relative=V();
  let yaw=0,drive=0,sway=0,climb=0,turnIn=0;
  function step(dt){
    const input={
      forward:(pressed('KeyW')||pressed('ArrowUp'))-(pressed('KeyS')||pressed('ArrowDown')),
      turn:(pressed('KeyD')||pressed('ArrowRight'))-(pressed('KeyA')||pressed('ArrowLeft')),
      lift:pressed('Space')-pressed('KeyC'),
      strafe:pressed('KeyX')-pressed('KeyZ'),jump:pressed('KeyJ'),crouch:pressed('KeyN'),stop:pressed('KeyB'),
      boost:pressed('ShiftLeft')||pressed('ShiftRight')
    };
    const oldYaw=pilot.yaw,wasDown=ragdoll.active,arriving=!pilot.grounded&&!pilot.jumping;
    view.update(dt,input,pilot);
    ragdoll.advance(dt,pilot,input.lift>0);
    if(wasDown&&!ragdoll.active)radio.event('recover');
    const result=wasDown?null:pilot.move(dt,input,collision,sound,sea.userData.floor,react);
    if(arriving&&!wasDown&&pilot.grounded&&pilot.impact>.25)motion.land();
    pilot.parameters();
    if(rescue.game.active)rescue.update(dt,pilot,wasDown?()=>0:pressed,collision);
    view.followTurn(pilot.yaw-oldYaw);
    radio.update(dt,pilot,sea.userData,ragdoll.active);
    root.classList.toggle('tumbling',ragdoll.active);
    recover.hidden=!ragdoll.active||!!ragdoll.blend;
    if(!recover.hidden)recover.textContent=matchMedia('(pointer:coarse),(max-width:760px)').matches?'Hold UP to recover':'Hold Space to recover';
    if(result){end(result);return;}
    const {index,free,bank,boost,roll,rollDirection,lift,brake}=pilot;
    drive=pilot.drive;
    groundUI(pilot.grounded);
    const waterState=pilot.submerged?'SUBMERGED':pilot.diving?'WATERLINE':pilot.skim>.66?'SKIMMING':'';
    const status=rescue.game.active?'HARBOR RESCUE':ragdoll.active?(ragdoll.blend?'RECOVERING':ragdoll.wet?'IN WATER':'TUMBLING'):free?(pilot.jumping?'JUMP':pilot.crouch>.5?'CROUCH':pilot.brake?'BRAKING':pilot.reverse>.6?'REVERSE':waterState)||(pilot.grounded?(pilot.speed<.15?'ON FOOT':pilot.jog>.48?'RUNNING':'WALKING'):pilot.supersonic?'SUPERSONIC':sea.userData.district(pos)):index+' / 10';
    if(gates.textContent!==status)gates.textContent=status;
    if(time-readoutTime>.075||!speed.textContent){
      readoutTime=time;
      const height=pilot.submerged?Math.max(0,pilot.wave-pos.y).toFixed(1)+' M DEEP':Math.round(pos.y)+' M';
      speed.textContent=Math.round(pilot.speed*3.6)+' KM/H  ·  '+height;
      timer.textContent=free?(pilot.distance/1000).toFixed(2)+' km'+(rate&&wide?' · '+rate+' FPS':''):(85-pilot.elapsed).toFixed(1)+' s';
    }
    if(!free){
      aim.subVectors(rings[index].position,pos);
      const lateral=Math.abs(aim.x)>3.5?(aim.x<0?'◀  ':'▶  '):'';
      const vertical=Math.abs(aim.y)>3.5?(aim.y<0?'▼  ':'▲  '):'';
      marker.textContent=lateral+vertical+(-aim.z<14 && Math.hypot(aim.x,aim.y)>7?'Align with gate':Math.max(0,Math.round(-aim.z))+' m');
    }
    const spin=roll*roll*(3-2*roll)*tau*rollDirection;
    // The whole body pitches forward in thrust. Banking is applied after pitch,
    // around the direction of travel, keeping the helmet above the shoulders.
    const aero=T.MathUtils.smoothstep(pilot.speed,65,430);
    const lean=(-pilot.reverse*.42+drive*(1.405+.115*boost)-.33*lift-(brake?.28:0)+.045*pilot.acceleration)*(1-pilot.touch);
    const align=T.MathUtils.smoothstep(pilot.elapsed,0,.48);
    hero.rotation.set(lean*align,Math.PI+pilot.yaw-(free?0:bank*.21)+turnIn*(1-align),spin+pilot.strafe*.39*(1-pilot.touch)+bank*(.29+.565*drive+.085*aero),'YZX');
    root.classList.toggle('overdrive',boost>.54);
    const level=ragdoll.active?0:pilot.grounded?Math.min(1,pilot.speed/4.25):(.08+Math.min(.92,drive*.57+boost*.29+Math.abs(lift)*.1));
    meter.parentElement.style.setProperty('--throttle',level.toFixed(2));
    yaw=damp(yaw,pilot.yaw,pilot.grounded?12:8.7,dt);
    const s=Math.sin(yaw+view.yaw),c=Math.cos(yaw+view.yaw);
    const narrow=camera.aspect<.8;
    sway=damp(sway,bank,6,dt);climb=damp(climb,lift,5.4,dt);
    const launchBlend=footStart?0:Math.exp(-pilot.elapsed*4);
    const gap=(narrow?5.86:4.6)+.04*drive+.28*boost-.64*launchBlend+.4*pilot.acceleration-.23*aero;
    const shake=reduced?0:pilot.hit*.138+boost*.014+pilot.burst**4*.09+pilot.impact*.071+(pilot.combat?.kick||0)*.037;
    // Smooth relative to the pilot. A world-space camera lag would change
    // distance with frame rate and could put the camera inside the suit at boost.
    const shoulder=(narrow?.22:1.07)*drive-sway*.61+launchBlend*.68+pilot.touch*(narrow?.12:.42);
    const radius=gap*Math.cos(view.pitch)+ragdoll.weight*1.6;
    const height=1.02+.89*drive-climb*.57-.62*launchBlend-.32*pilot.touch-.26*aero;
    offset.set(s*radius+c*shoulder,height-gap*Math.sin(view.pitch)+ragdoll.weight*.85,c*radius-s*shoulder);
    // Pull in close if a tower is between the pilot and chase camera.
    if(free&&offset.y<0){
      // Preserve orbit distance when looking up from the street or water.
      const floor=sea.userData.floor(pos);
      const minimum=floor?floor+.27:pilot.submerged?ground(pos.x,pos.z)+.32:.48;
      offset.y=Math.max(offset.y,minimum-pos.y);
    }
    if(pilot.submerged)offset.y=Math.min(offset.y,-.42-pos.y);
    if(free)for(let i=1;i<=7;i++){
      relative.copy(pos).addScaledVector(offset,i/7);
      if(sea.userData.contact(relative,.13)){
        offset.multiplyScalar(Math.max(.28,(i-1)/7));break;
      }
    }
    camera.position.copy(pos).add(offset);
    camera.position.x+=Math.sin(time*84)*shake;
    camera.position.y+=Math.cos(time*97)*shake;
    if(pilot.submerged){
      const bed=ground(camera.position.x,camera.position.z);
      camera.position.y=clamp(camera.position.y,bed+.32,-.39);
    }else camera.position.y=Math.max(.52,camera.position.y);
    const horizon=(narrow?.16:.39)+climb*.4-.2*launchBlend+Math.sin(view.pitch)*1.76;
    focus.set(pos.x-s*1.76+c*bank*.49,pos.y+horizon,pos.z-c*1.76-s*bank*.49);
    camera.lookAt(focus);
    camera.rotateZ(-sway*(reduced?.045:.16)-.052*Math.sin(spin));
    camera.fov=damp(camera.fov,52+drive*8+boost*10+(reduced?3:13)*aero+(reduced?0:4.2)*pilot.acceleration,4.6,dt);
    camera.updateProjectionMatrix();
  }
  function render(now) {
    if (signal.aborted) return;
    const dt=last===null?0:Math.min(.1,(now-last)/1000);
    last=now;
    if(document.hidden)return;
    if(dt>0){
      if(!measuredAt)measuredAt=now;
      frames++;
      if(now-measuredAt>700){
        rate=Math.round(frames*1000/(now-measuredAt));
        frames=0;measuredAt=now;
      }
      average+=.08*(dt*1000-average);
      if(++samples>=(average>28?16:40)){
        samples=0;
        const next=clamp(quality+(average>19?-.0875:average<13.9?.05:0),.6,1);
        if(next!==quality){quality=next;resize();}
      }
    }
    // Resize events handle the viewport. Keep the frame loop free of forced DOM layout.
    time+=dt;
    if(run)step(dt);
    if(!run) {
      const portrait=camera.aspect<.8;
      camera.fov=48;camera.updateProjectionMatrix();
      hero.rotation.set(.025,.37+.46*Math.sin(time*.52),Math.sin(time*1.4)*.02);
      pos.set(0,38,0);yaw=drive=0;
      const dolly=reduced?0:Math.exp(-time*2.45);
      camera.position.set(dolly*.34,37.83+dolly*.78,(portrait?5.65:3.78)+dolly*1.46);
      camera.lookAt(portrait?V(0,37.12,0):V(-.61*Math.min(2,camera.aspect),38,0));
      if(motion.preview){
        hero.rotation.set(0,.48,0);
        camera.position.set(0,38.32,Math.max(4.42,3.3/camera.aspect));
        if(matchMedia('(max-height:550px) and (orientation:landscape)').matches){
          camera.lookAt(-camera.aspect*.84,38,0);
        }else camera.lookAt(0,37.34,0);
      }
    }
    contact.visible=pilot.touch>.015;
    if(contact.visible){
      contact.position.set(pos.x,sea.userData.floor(pos)+.027,pos.z);
      contact.material.opacity=pilot.touch*.76;
      contact.rotation.z=pilot.yaw;
    }
    settings.suitMaterial.emissiveIntensity=2.19+.16*Math.sin(time*2.2)+.64*pilot.boost+(pilot.combat?.kick||0)*3.2;
    hero.position.copy(pos);
    if(!motion.preview)hero.position.y+=.037*Math.sin(time*2.2)*(1-drive)*(1-pilot.touch)-pilot.impact*.21;
    const thrust=rig.update(dt,time,{...pilot,run,suitMotion:motion,floor:sea.userData.floor,brace:radio.brace,lookYaw:view.yaw,lookPitch:view.pitch,ragdoll},camera);
    drawMotion();
    rescue.draw(dt,pilot,camera,time);
    surfaceFX(time,dt,pilot,camera,sea.userData.floor);
    effects.update(dt);
    water.update(dt,pilot,run&&pilot.free,ragdoll.active);
    city.update(time,pilot,camera);
    const listener=sea.userData.update(time,camera,pilot,average>21);
    engine({...listener,water:pilot.water,spray:water.pressure,talking:voice.talking?.(),touch:Math.max(pilot.touch,ragdoll.weight),altitude:pos.y,shore:Math.abs(Math.abs(pos.x)-47),running:run,thrust,speed:pilot.speed,lift:pilot.lift,bank:pilot.bank,boost:pilot.boost>.58,brake:pilot.brake});
    rings.forEach((ring,i)=>{
      ring.visible=run && !pilot.free && i>=pilot.index && i<pilot.index+4;
      ring.rotation.z=time*.28*(i%2?-1:1);
    });
    renderer.render(scene,camera);
    if(!ragdoll.active)composite(time,camera,pilot,thrust,water.burst);
  }
  await new Promise(done=>requestAnimationFrame(done));
  if(signal.aborted)return;
  render(performance.now());
  // Keep the loading surface up until the GPU finishes the first scene.
  const gl=renderer.getContext(), fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  gl.flush();
  if(fence){
    while(!signal.aborted && gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)
      await new Promise(done=>requestAnimationFrame(done));
    if(signal.aborted)return;
    gl.deleteSync(fence);
  }
  last=null;
  stage(5,'Ready for flight');
  boot.hidden=true;
  renderer.setAnimationLoop(render);
  $('#motion-open').disabled=launch.disabled=freeButton.disabled=walkButton.disabled=rescueButton.disabled=false;
}
