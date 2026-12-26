// Blue Meridian • an original flight trial along a tidal channel.
// Stream this module only on entry. All geometry, textures and shaders stay local.
import * as T from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const {clamp, damp}=T.MathUtils;
const V=(...xyz)=>new T.Vector3(...xyz);
const course=[[0,38,-70],[-12,45,-152],[11,55,-250],[23,40,-346],[-5,32,-452],
              [-23,46,-553],[-8,66,-644],[18,57,-751],[6,36,-856],[0,42,-955]];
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
function gradient(g,colors) {
  for(const [at,c] of colors)g.addColorStop(at,c);
  return g;
}
function world(scene) {
  let state=782;
  function rnd(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
  const sky=tex(2048,1024,(c,w,h)=>{
    c.fillStyle=gradient(c.createLinearGradient(0,0,0,h),[[0,'#183876'],[.29,'#3576af'],[.4,'#90c6ed'],
      [.475,'#ffd4ac'],[.5,'#f5e4cd'],[.53,'#708baf'],[.58,'#203e6d'],[1,'#061227']]);
    c.fillRect(0,0,w,h);
    for(let i=0;i<360;i++){
      const x=rnd()*w,y=300+rnd()*171,r=14+rnd()*95;
      c.save();
      c.translate(x,y);c.scale(1,.013+rnd()*.11);
      c.fillStyle=gradient(c.createRadialGradient(0,0,0,0,0,r),[[0,'#ffe1c644'],[1,'#fffdee00']]);
      c.fillRect(-r,-r,r*2,r*2);
      c.restore();
    }
    const x=w*.79,y=h*.455;
    c.fillStyle=gradient(c.createRadialGradient(x,y,5,x,y,268),[[0,'#fffde1'],[.06,'#ffcd8fdc'],[.34,'#ffb17577'],[1,'#ffbd8000']]);
    c.fillRect(0,0,w,h);
    c.fillStyle='#fff8df';c.beginPath();c.arc(x,y,10,0,tau);c.fill();
  });
  sky.mapping=T.EquirectangularReflectionMapping;
  scene.environment=scene.background=sky;
  scene.environmentIntensity=1.55;
  scene.fog=new T.FogExp2(0xb8cfe4,.00355);
  scene.add(new T.HemisphereLight(0xe5f4ff,0x7792c9,1.38));
  const sun=new T.DirectionalLight(0xffe0b6,3.5);
  sun.position.set(2,2.1,-3);scene.add(sun);
  const fill=new T.DirectionalLight(0xcfe8ff,2.1);
  fill.position.set(-3,3,3);scene.add(fill);
  const sea=mesh(scene,new T.PlaneGeometry(3400,4400),new T.ShaderMaterial({
    uniforms:{t:{value:0}},vertexShader:`
      varying vec3 p;
      void main(){vec4 q=modelMatrix*vec4(position,1.);p=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}`,
    fragmentShader:`
      uniform float t;varying vec3 p;
      float hash(vec2 a){return fract(sin(dot(a,vec2(7.67,23.37)))*749.46);}
      float noise(vec2 a){vec2 b=floor(a),u=smoothstep(0.,1.,fract(a));
        return mix(mix(hash(b),hash(b+vec2(1.,0.)),u.x),mix(hash(b+vec2(0.,1.)),hash(b+1.),u.x),u.y);}
      void main(){
        vec3 d=normalize(p-cameraPosition);
        float ripple=noise(p.xz*vec2(.22,1.85)+t*.32)*.6+noise(p.xz*vec2(.14,.54)-t*.24)*.4;
        float light=pow(max(0.,1.-abs(d.x-.25)),18.);
        float gleam=smoothstep(.45,.97,ripple)*light;
        vec3 water=mix(vec3(.017,.086,.171),vec3(.15,.43,.64),ripple*(1.-abs(d.y)*.64));
        water+=vec3(2.,1.4,.68)*gleam;
        float fog=1.-exp(-pow(length(cameraPosition-p)*.0042,2.));
        gl_FragColor=vec4(mix(water,vec3(.62,.72,.8),fog),1.);
        #include <colorspace_fragment>
      }`
  }),0,0,-480);
  sea.rotation.x=-Math.PI/2;
  // Instanced waterfront, lit curtain walls, rooftop equipment and navigation lights.
  const facade=tex(256,512,(c,w,h)=>{
    c.fillStyle='#5c7896';c.fillRect(0,0,w,h);
    for(let i=0;i<16;i++)for(let j=0;j<42;j++){
      c.fillStyle=rnd()<.064?'#ffda95':rnd()<.09?'#a0cce3':rnd()<.5?'#263957':'#345479';
      c.fillRect(i*16+1,j*12+1,14,9);
    }
  });
  const blocks=[],roofs=[],lights=[];
  for(const side of [-1,1]){
    roofs.push([side*185,1,-500,276,3,1540]);
    for(let row=0;row<10;row++)for(let i=0;i<57;i++){
      const x=side*(64+row*29+rnd()*5),z=126-i*25+rnd()*4,w=10+rnd()*13,d=11+rnd()*10;
      const h=6+Math.pow(rnd(),2)*(38+Math.min(row,5)*23);
      blocks.push([x,h/2,z,w,h,d]);
      roofs.push([x,h,z,w+.32,.7,d+.32],[x+1,h+1.3,z,w*.61,2.2,d*.59]);
      if(h>35) {
        roofs.push([x,h+4,z,.46,8,.46]);
        lights.push([x,h+8,z,.63,.66,.63]);
      }
    }
  }
  function batch(boxes,mat) {
    const m=new T.InstancedMesh(new T.BoxGeometry(),mat,boxes.length);
    boxes.forEach(([x,y,z,w,h,d],i)=>m.setMatrixAt(i,new T.Matrix4().makeScale(w,h,d).setPosition(x,y,z)));
    scene.add(m);
  }
  batch(blocks,new T.MeshStandardMaterial({map:facade,metalness:.31,roughness:.34}));
  batch(roofs,new T.MeshLambertMaterial({color:0x34455e}));
  batch(lights,color(0xff923d));
  return sea;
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

function animateSuit(model) {
  const bone=name=>model.getObjectByName(name);
  const chest=bone('Chest'),head=bone('Helmet');
  const glow=tex(96,96,c=>{
    c.fillStyle=gradient(c.createRadialGradient(48,48,0,48,48,48),[[0,'#ffffff'],[.16,'#9afaff'],[.42,'#14bfff87'],[1,'#079aff00']]);
    c.fillRect(0,0,96,96);
  });
  const limbs=['R','L'].map((s,i)=>{
    const sign=i*2-1;
    const upper=bone('Shoulder'+s), elbow=bone('Elbow'+s),wrist=bone('Wrist'+s),hip=bone('Hip'+s),knee=bone('Knee'+s),boot=bone('Boot'+s);
    const jets=[boot,wrist].map((anchor,j)=>{
      const socket=new T.Group();
      socket.position.set(0,j?-.12:-.121,j?.025:.02);
      anchor.add(socket);
      const size=j?.05:.085;
      const light=new T.Sprite(new T.SpriteMaterial({map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
      light.scale.setScalar(size*6.8);
      socket.add(light);
      const plume=mesh(socket,new T.ConeGeometry(size,1,16,1,true),new T.ShaderMaterial({
        transparent:true,blending:T.AdditiveBlending,depthWrite:false,
        vertexShader: `varying vec2 coord;
          void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 coord;
          void main(){float heat=1.-coord.y;
            vec3 hue=mix(vec3(.025,.25,1.),vec3(.67,1.,1.),heat);
            gl_FragColor=vec4(hue,heat*heat*.95);
            #include <colorspace_fragment>
          }`
      }));
      plume.rotation.z=Math.PI;
      return {plume,light,size};
    });
    return {upper,elbow,wrist,hip,knee,boot,sign,jets};
  });
  return (time,drive,bank,lift)=>{
    chest.rotation.x=.095*drive+.014*Math.sin(2.4*time);
    head.rotation.x=-.71*drive-.17*lift;
    head.rotation.y=-bank*.22+.052*Math.sin(time);
    for(const {upper,elbow,wrist,hip,knee,boot,sign,jets} of limbs) {
      upper.rotation.z=sign*(.16+.09*drive+.04*Math.sin(time*2+sign))+.17*bank;
      upper.rotation.x=.12+.19*drive+.06*sign*bank;
      elbow.rotation.x=-.19+.08*drive;
      wrist.rotation.z=-sign*.18;
      hip.rotation.x=-.18+.17*drive+sign*.115*(1-drive)+.03*Math.sin(time*2+sign);
      knee.rotation.x=.29-.21*drive+sign*.087*(1-drive);
      boot.rotation.x=.21+.19*drive;
      for(const {plume,light,size} of jets) {
        const h=size*(4+drive*11+lift*1.5+.48*Math.sin(time*42+sign));
        plume.scale.y=h;plume.position.y=-h/2;
        light.material.opacity=.82+.18*Math.sin(time*39+sign);
      }
    }
  };
}

export async function mount(root,signal) {
  const $=q=>root.querySelector(q), keys=new Set();
  const title=$('#flight-intro'),launch=$('#launch'),info=$('#flight-info'),marker=$('#flight-target');
  const gates=$('#gates'),speed=$('#speed'),timer=$('#flight-time');
  const sound=name=>window.XCAudio?.event(name);
  const on=(node,event,fn)=>node.addEventListener(event,fn,{signal});
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:false});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.04;
  root.prepend(renderer.domElement);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,.08,2400);
  let frame=0,run=false,time=0,elapsed=0,idx=0,last=null,bank=0,drive=0;
  const pos=V(0,38,0),vel=V(),aim=V(),focus=V(),desired=V();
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
    cancelAnimationFrame(frame);
    dispose(scene);
    scene.environment?.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    root.classList.remove('airborne');
    title.hidden=false;marker.hidden=true;
    launch.textContent='Launch';
    gates.textContent=speed.textContent=timer.textContent='';
  },{once:true});
  function resize(){
    const w=root.clientWidth,h=root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.6,Math.sqrt(2400000/(w*h))));
    renderer.setSize(w,h);
    renderer.domElement.dataset.aspect=String(w/h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  }
  resize();on(window,'resize',resize);
  const sea=world(scene),rings=arcGates(scene);
  const bytes=await fetch('./assets/Octane.glb',{signal}).then(r=>{
    if (!r.ok) throw Error('Flight model '+r.status);
    return r.arrayBuffer();
  });
  const gltf=await new GLTFLoader().parseAsync(bytes,'');
  const suit=gltf.scene;
  if(signal.aborted){dispose(suit);return;}
  suit.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    o.frustumCulled=false;
    o.material.emissiveIntensity=2.5;
    o.material.roughness=.85;
    o.material.map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  });
  const hero=new T.Group();
  hero.add(suit);scene.add(hero);
  suit.position.y=-1.2;
  const pose=animateSuit(suit);
  const touch=matchMedia('(pointer:coarse),(max-width:760px)').matches;
  info.textContent='Fly through 10 gates before time runs out.\n'+(touch?
    'Hold ▲ to fly. Steer with ◀ ▶ and change altitude with UP and DN.':
    'W / S   Forward and brake     •     A / D   Steer\nSpace / C   Rise and dive     •     Shift   Boost');
  function start() {
    if (run || signal.aborted) return;
    pos.set(0,38,0);vel.set(0,0,0);
    idx=elapsed=drive=bank=0;
    last=null;
    run=true;
    title.hidden=true;marker.hidden=false;
    root.classList.add('airborne');
    launch.blur();
    camera.position.set(0,39.18,4.32);
    focus.set(0,38.7,-1.5);
    sound('launch');
  }
  function end(win){
    run=false;
    title.hidden=false;marker.hidden=true;
    root.classList.remove('airborne');
    launch.textContent='Fly again';
    info.textContent=win?'Course complete in '+elapsed.toFixed(2)+' seconds.\nAll ten gates cleared.':
      'Time expired. You cleared '+idx+' of 10 gates.\nKeep the target centered and use boost on straights.';
    sound('notify');keys.clear();
    gates.textContent=speed.textContent=timer.textContent='';
  }
  on(launch,'click',start);
  on(document,'keydown',e=>{
    if(e.code==='Enter' && !run && !e.repeat && !launch.disabled){e.preventDefault();start();return;}
    if (!['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyC','ShiftLeft','ShiftRight'].includes(e.code))return;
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
  function step(dt){
    const ahead=(pressed('KeyW')||pressed('ArrowUp'))-(pressed('KeyS')||pressed('ArrowDown'));
    const strafe=(pressed('KeyD')||pressed('ArrowRight'))-(pressed('KeyA')||pressed('ArrowLeft'));
    const lift=pressed('Space')-pressed('KeyC');
    const boost=pressed('ShiftLeft')||pressed('ShiftRight');
    const target=rings[idx].position;
    aim.subVectors(target,pos);
    const distance=-aim.z;
    const error=Math.hypot(aim.x,aim.y);
    // Leave room for corrections at a missed gate. A pilot can hover, line
    // up, or reverse. Passing a gate requires an actual crossing inside it.
    const approach=error>6.8 ? clamp((distance-7)*2.3,0,60) : 60;
    const desiredSpeed=Math.min(approach,ahead>0?(boost?54:31):ahead*14);
    vel.z=damp(vel.z,-desiredSpeed,7.6,dt);
    vel.x=damp(vel.x,strafe*18,8,dt);
    vel.y=damp(vel.y,lift*14,8,dt);
    pos.addScaledVector(vel,dt);
    pos.x=clamp(pos.x,-41,41);pos.y=clamp(pos.y,5,97);pos.z=Math.min(15,pos.z);
    const miss=Math.hypot(target.x-pos.x,target.y-pos.y);
    if(miss>7.15 && pos.z<target.z+3){pos.z=target.z+3;vel.z=0;}
    if(pos.z<=target.z){
      idx++;
      sound('gate');
      if(idx===rings.length){end(true);return;}
      aim.subVectors(rings[idx].position,pos);
    }
    elapsed+=dt;
    if(elapsed>=85){end(false);return;}
    drive=damp(drive,clamp(-vel.z/34,0,1),4.3,dt);
    bank=damp(bank,strafe,5,dt);
    gates.textContent=idx+' / 10';
    speed.textContent=Math.round(vel.length()*3.6)+' KM/H  ·  '+Math.round(pos.y)+' M';
    timer.textContent=(85-elapsed).toFixed(1)+' s';
    const lateral=Math.abs(aim.x)>3.5?(aim.x<0?'◀  ':'▶  '):'';
    const vertical=Math.abs(aim.y)>3.5?(aim.y<0?'▼  ':'▲  '):'';
    marker.textContent=lateral+vertical+(-aim.z<14 && error>7?'Align with gate':Math.max(0,Math.round(-aim.z))+' m');
    hero.rotation.set(1.07*drive-.18*vel.y/14,Math.PI,-bank*.38,'YZX');
    desired.copy(pos).add(V(-.32*bank,1.16+.55*drive,(camera.aspect<.8 ? 5.4 : 4.46)+.85*drive));
    camera.position.lerp(desired,1-Math.exp(-11*dt));
    focus.copy(pos).add(V(.57*bank,(camera.aspect<.8 ? .42 : .61)+.14*drive,-1.3));
    camera.lookAt(focus);
    camera.rotateZ(-bank*.046);
    camera.fov=damp(camera.fov,54+drive*(boost?13:5),3,dt);
    camera.updateProjectionMatrix();
  }
  function render(now) {
    if (signal.aborted) return;
    const dt=last===null?0:Math.min(.1,(now-last)/1000);
    last=now;
    if (!document.hidden) {
      if (Math.abs(camera.aspect-root.clientWidth/root.clientHeight)>.001) resize();
      time+=dt;
      if(run)step(dt);
      if(!run) {
        const portrait=camera.aspect<.8;
        camera.fov=48;camera.updateProjectionMatrix();
        const theta=.44+.45*Math.sin(time*.48);
        hero.rotation.set(.02,theta,0);
        pos.set(0,38,0);drive=bank=0;vel.set(0,0,0);
        camera.position.set(0,37.85,portrait?5.55:3.65);
        camera.lookAt(portrait?V(0,37.12,0):V(-.59*Math.min(2,camera.aspect),38,0));
      }
      hero.position.copy(pos);
      hero.position.y+=.058*Math.sin(time*2.2);
      pose(time,drive,bank,vel.y/14);
      rings.forEach((ring,i)=>{
        ring.visible=run && i>=idx && i<idx+4;
        ring.rotation.z=time*.28*(i%2?-1:1);
      });
      sea.material.uniforms.t.value=time;
      renderer.render(scene,camera);
    }
    frame=requestAnimationFrame(render);
  }
  render(performance.now());
  launch.disabled=false;
}
