import * as T from './vendor/three.module.js';

const {damp, clamp}=T.MathUtils;
function exhaust(socket, radius, map, phase) {
  const palm=socket.name.startsWith('Palm');
  const plume=new T.Mesh(new T.CylinderGeometry(.56,1,1,20,10,true),new T.ShaderMaterial({
    uniforms:{clock:{value:0},fire:{value:0},gain:{value:1}},
    transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float clock,fire;
      varying vec2 v;
      varying vec3 localRay,entry;
      void main(){
        v=uv;
        vec3 p=position;
        float t=uv.y;
        p.xz*=(1.+.16*sin(t*24.-clock*27.))*(1.-.78*t);
        p.xz+=t*t*vec2(.12*sin(clock*30.+t*7.),.15*cos(clock*21.+t*5.));
        entry=p;
        localRay=p-(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec2 v;
      varying vec3 localRay,entry;
      uniform float clock,fire,gain;
      void main(){
        float f=v.y;
        float cone=pow(1.-f,1.15);
        float ripple=sin(6.2831853*v.x*6.+f*21.-clock*23.);
        float shock=pow(max(0.,sin(f*34.-clock*3.)),4.);
        vec3 cold=vec3(.035,.31,1.);
        vec3 hot=mix(vec3(.83,.99,1.),vec3(1.,.73,.32),fire);
        vec3 color=mix(cold,hot,clamp(1.-f*2.+.34*shock,0.,1.));
        // Integrate a hot inner volume along the eye ray on the front face.
        float energy=0.;
        if(gl_FrontFacing){
          vec3 ray=normalize(localRay);
          for(int i=0;i<7;i++){
            vec3 p=entry+ray*(float(i)+.5)*.14;
            float y=p.y+.5;
            if(y<0. || y>1.)break;
            float heat=sin(y*37.-clock*14.);
            p.x+=.058*y*heat;
            float r=length(p.xz)/max(.03,1.-.86*y);
            energy+=exp(-r*r*6.)*(1.-y)*(.19+.054*heat);
          }
        }
        gl_FragColor=vec4(mix(color,hot,min(energy,1.)),cone*(.32+.085*ripple+.16*shock)*(1.-.24*fire)+energy*.48);
        gl_FragColor.a*=gain;
        #include <colorspace_fragment>
      }`
  }));
  plume.rotation.z=Math.PI;
  plume.frustumCulled=false;
  socket.add(plume);
  const glow=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  socket.add(glow);
  const corona=glow.clone();
  corona.material=glow.material.clone();
  socket.add(corona);
  return (t,thrust,boost,gain)=>{
    const burn=.69+thrust*1.13+boost*.5;
    const flutter=.96+.053*Math.sin(t*61+phase)+.074*Math.cos(t*37.2+phase);
    // Keep a visible white-hot core directly under the palm even at hover.
    const h=radius*(palm?2.48:1)*(5.2+6.1*thrust+4.1*boost)*flutter;
    plume.position.y=-h/2;
    const width=radius*(palm?Math.min(1.18,.32+burn):Math.min(1.62,burn));
    plume.scale.set(width,h,width);
    const u=plume.material.uniforms;u.clock.value=t+phase;u.fire.value=boost;u.gain.value=gain*(palm?1.68:1);
    glow.position.y=palm?-.024:-.045;
    glow.scale.setScalar(radius*(palm?8.9:6.1)*burn/(1+.44*boost));
    glow.material.opacity=(palm?1:.86-.29*boost)*flutter*gain;
    corona.position.y=-h*.26;
    corona.scale.setScalar(radius*(palm?11:8.6)*burn);
    corona.material.opacity=(palm?.62:.46-.24*boost)*flutter*gain;
    corona.material.color.setRGB(.17+boost*.82,.58+boost*.13,1.-boost*.62);
  };
}

// Build a narrow strip through previous nozzle positions. It bends with the
// actual path taken through the air, independent of camera or suit rotation.
function wake(scene, socket, radius) {
  const count=18,history=Array.from({length:count},()=>new T.Vector3());
  const point=new T.Vector3(),side=new T.Vector3(),dir=new T.Vector3(),eye=new T.Vector3();
  const geom=new T.BufferGeometry(),verts=new T.BufferAttribute(new Float32Array(count*6),3);
  verts.setUsage(T.DynamicDrawUsage);
  const uv=[],idx=[];
  for(let i=0;i<count;i++){
    const n=i*2,v=i/(count-1);
    uv.push(0,v,1,v);
    if(i)idx.push(n-2,n-1,n,n,n-1,n+1);
  }
  geom.setIndex(idx);
  geom.setAttribute('position',verts);
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const ribbon=new T.Mesh(geom,new T.ShaderMaterial({
    uniforms:{intensity:{value:0}},transparent:true,side:T.DoubleSide,depthWrite:false,
    blending:T.AdditiveBlending,vertexShader:`
      varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 v;uniform float intensity;
      void main(){
        float core=pow(max(0.,1.-abs(2.*v.x-1.)),2.4);
        gl_FragColor=vec4(.32,.80,1.,core*(1.-v.y)*intensity);
        #include <colorspace_fragment>
      }`
  }));
  ribbon.frustumCulled=false;
  scene.add(ribbon);
  let last=-1;
  return (camera,t,speed,boost,gain)=>{
    socket.getWorldPosition(point);
    if(speed<10 || last===-1 || history[0].distanceToSquared(point)>Math.max(160,(speed*.13)**2)) {
      for(const p of history)p.copy(point);
      last=t;
    }
    ribbon.visible=speed>=10;
    if(!ribbon.visible)return;
    if(t-last>=.014){
      for(let i=count-1;i>0;i--) history[i].copy(history[i-1]);
      last=t;
    }
    history[0].copy(point);
    ribbon.material.uniforms.intensity.value=(clamp((speed-9)/85,0,.39)+boost*.16)*gain;
    for(let i=0;i<count;i++) {
      const p=history[i];
      dir.subVectors(history[Math.min(i+1,count-1)],history[Math.max(i-1,0)]);
      eye.subVectors(camera.position,p);
      side.crossVectors(dir,eye).normalize().multiplyScalar(radius*(.94+i*.043+boost*.29));
      verts.setXYZ(2*i,p.x-side.x,p.y-side.y,p.z-side.z);
      verts.setXYZ(2*i+1,p.x+side.x,p.y+side.y,p.z+side.z);
    }
    verts.needsUpdate=true;
  };
}

export function rigSuit(scene,model,tex) {
  const joint=name=>{
    const b=model.getObjectByName(name);
    if(!b?.isBone)throw Error('Missing suit joint '+name);
    return b;
  };
  const spine=joint('Spine'),neck=joint('Neck'),chest=joint('Chest'),head=joint('Helmet'),hips=joint('Pelvis');
  const plume=tex(128,128,c=>{
    const g=c.createRadialGradient(64,64,0,64,64,64);
    for(const [at,value] of [[0,'white'],[.13,'#ffffff'],[.34,'#69e5ffbe'],[.55,'#368fff56'],[1,'#0088ff00']])g.addColorStop(at,value);
    c.fillStyle=g;c.fillRect(0,0,128,128);
  });
  const footProbe=new T.Vector3();
  const belly=joint('Abdomen'),flap=joint('AirBrake');
  const arms=[],jets=[],tails=[],nozzles=[],vortices=[];
  for(const [s,sign] of [['R',-1],['L',1]]){
    // Centre and surface normal of the two emitter discs in the OBJ bind pose.
    const limb={sign,normal:new T.Vector3(-sign*.940344,-.337241,-.04492).normalize()};
    for(const name of ['Clavicle','Shoulder','Elbow','Forearm','Wrist','Hip','Knee','Boot']) limb[name]=joint(name+s);
    limb.plates={};
    for(const n of ['Pauldron','HipGuard','KneeGuard','ElbowGuard','AnkleGuard','Cuff','Fin','Twist','Toe','Heel'])limb.plates[n]=joint(n+s);
    limb.fingers=['Index','Middle','Ring','Little','Thumb'].flatMap(d=>[1,2,3].map(i=>joint(d+i+s)));
    arms.push(limb);
    const edge=new T.Group();
    edge.position.set(sign*.114,.025,-.052);
    limb.Shoulder.add(edge);
    vortices.push(wake(scene,edge,.058));
    for(const hand of [true,false]){
      const socket=new T.Group();
      socket.name=(hand?'Palm':'Sole')+s;
      if(hand){
        const centre=sign>0?[.438888,1.194518,.03962]:[-.43970,1.19481,.03980];
        socket.position.fromArray(centre).sub(new T.Vector3(.456*sign,1.281,.038));
        socket.quaternion.setFromUnitVectors(new T.Vector3(0,-1,0),limb.normal);
        const lens=new T.Mesh(new T.CircleGeometry(.0209,24),new T.MeshBasicMaterial({
          color:0xbff6ff,transparent:true,depthWrite:false,side:T.DoubleSide
        }));
        lens.rotation.x=Math.PI/2;lens.position.y=-.0015;
        socket.add(lens);limb.lens=lens;
      } else socket.position.set(0,-.115,.011);
      (hand?limb.Wrist:limb.Boot).add(socket);
      const r=hand?.0225:.073;
      nozzles.push(socket);
      jets.push(exhaust(socket,r,plume,sign*3+(hand?1:0)));
      tails.push(wake(scene,socket,r*1.45));
    }
  }
  // Authored hover weight shift on the skeleton, with flight controls layered
  // after the clip. Everything remains in bind-pose space, including the feet.
  const rest=hips.position.y;
  const idle=new T.AnimationClip('Hover',3.6,[new T.NumberKeyframeTrack('Pelvis.position[y]',
    [0,.92,1.82,2.7,3.6],[rest,rest+.051,rest+.008,rest-.032,rest],T.InterpolateSmooth)]);
  const mixer=new T.AnimationMixer(model);
  const hover=mixer.clipAction(idle).play();
  const flare=new T.PointLight(0x6fbaff,0,2.9,2);
  flare.position.set(0,-.93,-.37);
  hips.add(flare);
  const embers=jetParticles(scene,nozzles,plume);
  let pitch=0,throttle=0,guard=0,twist=0,brace=0;
  const rootQ=new T.Quaternion(),foreQ=new T.Quaternion(),relaxed=new T.Quaternion();
  const direction=new T.Vector3(),neutral=new T.Euler();
  return {
    nozzles,reactor:joint('chest_reactor'),
    update(dt,t,control,camera){
      const {touch=0,impact=0,gait=0,walk=0,jog=0,strideSign=1,turn=0}=control;
      const {drive,bank,lift,boost,speed,brake,roll,run,lookYaw=0,lookPitch=0,ragdoll}=control;
      const {strafe=0,strideSide=0,strideForward=strideSign,crouch=0,airStep=0,reverse=0,slide=0,combat}=control;
      const squat=crouch*.82+Math.abs(slide)*.5+airStep*.45;
      const power=control.suitMotion?.preview?0:(1-airStep)*(1-(ragdoll?.weight||0))*(1-.76*(control.water||0));
      // Ragdoll can rotate all three axes, including those normally at rest.
      hips.position.z=0;
      if(!ragdoll?.active&&touch===0)hips.position.y=rest;
      const ease=run?drive*(1-touch):0;
      const breath=Math.sin(t*2.37),glance=Math.sin(t*1.13)+.42*Math.sin(t*2.07);
      hover.setEffectiveWeight((1-ease*.92)*(1-touch));
      mixer.update(dt);
      throttle=damp(throttle,(1-touch)*clamp(.1+ease*.73+Math.abs(lift)*.32+(brake?.36:0),0,1),11,dt);
      pitch=damp(pitch,run?lift:0,9,dt);
      guard=damp(guard,brake?1:0,10,dt);
      brace=damp(brace,control.brace||0,control.brace?16:7,dt);
      twist=damp(twist,Math.sin(roll*Math.PI*2)*control.rollDirection,14,dt);
      const stride=gait*2*Math.PI,swing=Math.cos(stride)*walk*strideForward;
      const bob=(.023+.018*jog)*Math.sin(2*stride-Math.PI/2)*walk;
      const weight=touch*walk;
      if(touch>0)hips.position.y=rest+(1-touch)*(1-ease)*.037*Math.sin(t*1.75)
        -touch*(.042+walk*(.065+.047*jog))+bob;
      hips.position.x=.036*weight*Math.sin(stride);
      hips.rotation.set(0,bank*.046+.078*swing,.036*weight*Math.sin(stride));
      spine.rotation.set(.022*breath*(1-ease)-.044*ease-.14*guard+.38*impact+.077*weight,
        .12*twist-.084*swing,.035*bank);
      neck.rotation.set(-.34*ease+.087*pitch,.039*glance*(1-ease)-.155*bank,-.08*twist);
      chest.rotation.set(-.071*ease+.015*breath-.12*guard+.064*weight*jog,-.12*bank-.088*swing,
        .027*Math.sin(t*1.85)*(1-ease)-.07*turn);
      head.rotation.set(-.865*ease+.17*pitch+.028*breath-.114*weight,.10*glance*(1-ease)-bank*.25-.24*turn,
        -bank*.18-.024*weight*Math.sin(stride));
      const attention=clamp(lookYaw*1.15,-1.32,1.32);
      const watch=clamp(lookPitch,-.78,.86);
      const settle=(1-ease)*(1-walk)*Math.sin(t*1.66);
      head.rotation.y+=attention*.56;neck.rotation.y+=attention*.24;
      chest.rotation.y+=attention*.20;
      neck.rotation.x-=watch*.33;head.rotation.x-=watch*.63;
      chest.rotation.z+=.022*settle;
      chest.rotation.x+=.15*brace;
      head.rotation.x+=.21*brace;
      hips.position.x+=settle*.015;
      spine.rotation.y+=.025*settle;
      const aim=combat?.aim||0,recoil=combat?.kick||0,attack=combat?.punch||0;
      hips.position.y-=squat*.36;
      hips.rotation.z+=.21*slide+.075*strafe;
      spine.rotation.x+=squat*.35-.14*reverse-.11*recoil;
      chest.rotation.y+=.23*attack;
      chest.rotation.z+=.12*strafe+.075*strideSide*walk;
      head.rotation.z-=.2*strafe;head.rotation.x+=reverse*.21-.18*squat;
      belly.rotation.x=-.29*spine.rotation.x;
      flap.rotation.x=-.37*guard-.08*Math.abs(bank);
      model.getWorldQuaternion(rootQ);
      for(const {sign,normal,lens,plates,fingers,Clavicle,Shoulder,Elbow,Forearm,Wrist,Hip,Knee,Boot} of arms) {
        const slow=1-ease,side=bank*sign,outside=Math.max(0,side),inside=Math.max(0,-side);
        const stagger=(1-touch)*slow*(.11+.056*Math.sin(t*2.04))*sign;
        const rollOpen=.38*Math.sin(roll*Math.PI);
        // Outside arm opens to trim the bank, the inside elbow tucks toward the flank.
        Clavicle.rotation.set(.025*breath*slow,.076*ease*sign-.068*twist,
          sign*(.096*guard+.07*rollOpen+.012*breath));
        Shoulder.rotation.set(.075+.165*ease-.52*guard+.16*side+sign*swing*(.44+.19*jog),
          sign*(-.034+.043*ease),sign*(.071-.16*touch+.28*impact-.204*ease+.022*breath*slow+
          rollOpen+.33*guard+.43*outside+.04*inside));
        Elbow.rotation.y=Elbow.rotation.z=Knee.rotation.y=Knee.rotation.z=Boot.rotation.y=Boot.rotation.z=0;
        Shoulder.rotation.x+=.032*settle*sign-.77*brace;
        Shoulder.rotation.z+=.22*sign*brace+.23*strafe+.18*sign*squat;
        const firing=sign<0?Math.max(aim,attack):0;
        Shoulder.rotation.x+=.21*reverse-.08*strafe*sign-1.54*firing+.22*recoil;
        Shoulder.rotation.z+=sign*.12*firing;
        Elbow.rotation.x=-.187+.147*ease-.038*breath-.25*guard-.32*inside-.38*weight*jog-.93*brace;
        Forearm.rotation.set(.018*slow,sign*(.18+.74*ease-.17*guard-.155*touch)+.15*bank,0);
        // Aim the palm using the actual forearm transform, so the disc and
        // plume never separate during a roll, bank, or transition to walking.
        Forearm.getWorldQuaternion(foreQ);
        direction.set(sign*(.044+.084*outside)-bank*.12,-1,.085-.076*ease+.106*guard)
          .normalize().applyQuaternion(rootQ).applyQuaternion(foreQ.invert());
        Wrist.quaternion.setFromUnitVectors(normal,direction);
        relaxed.setFromEuler(neutral.set(.014,-sign*.042,-sign*.13));
        Wrist.quaternion.slerp(relaxed,touch);
        if(firing&&combat?.target){
          Wrist.getWorldPosition(direction);
          direction.subVectors(combat.target,direction).normalize().applyQuaternion(foreQ);
          relaxed.setFromUnitVectors(normal,direction);
          Wrist.quaternion.slerp(relaxed,firing);
        }
        lens.material.opacity=.88*(1-touch)*power;
        Hip.rotation.set(-.19+.17*ease+stagger-.36*guard+.118*side+.13*twist*sign-.06*boost,
          sign*.042,sign*(.055-.103*ease+.12*outside));
        Knee.rotation.x=.26-.19*ease-.65*stagger+.52*guard+.19*inside+.13*Math.abs(twist);
        Hip.rotation.x-=.32*brace;
        Knee.rotation.x+=.64*brace;
        Boot.rotation.x=.06+.043*ease+.095*pitch;
        if(touch>0){
          // Solve the two leg lengths to keep the planted foot moving backward
          // at ground speed. Only the returning foot lifts off the pavement.
          const phase=(gait+(sign<0?.5:0))%1;
          const stance=.5-.14*jog;
          const u=clamp((phase-stance)/(1-stance),0,1);
          const z=phase<stance?.5-phase/stance:T.MathUtils.smoothstep(u,0,1)-.5;
          const swingLift=Math.sin(Math.PI*u);
          const span=z*stance*(1.64+.62*jog)*walk;
          const reach=span*strideForward-.038;
          const lateral=-span*strideSide;
          let stepHeight=0;
          if(control.floor&&control.grounded){
            const forward=control.forward,right=.184*sign+lateral;
            footProbe.copy(control.pos).addScaledVector(forward,reach);
            footProbe.x+=forward.z*right;footProbe.z-=forward.x*right;
            const diff=control.floor(footProbe)-(control.pos.y-1.24);
            if(Math.abs(diff)<.32)stepHeight=diff;
          }
          const down=1.063-stepHeight-(.065+.047*jog)*walk+bob-swingLift*walk*(.155+.149*jog)-impact*.16-.36*squat;
          Hip.rotation.z+=touch*Math.atan2(lateral,down);
          Boot.rotation.z=-touch*Hip.rotation.z;
          const bend=Math.acos(clamp((down*down+reach*reach+lateral*lateral-.516**2-.552**2)/(2*.516*.552),-1,1));
          const thigh=-Math.atan2(reach,down)-Math.atan2(.552*Math.sin(bend),.516+.552*Math.cos(bend))-.056;
          const knee=bend-.035;
          Hip.rotation.x+=(thigh-Hip.rotation.x)*touch;
          Knee.rotation.x+=(knee-Knee.rotation.x)*touch;
          Boot.rotation.x+=(-thigh-knee+.25*swingLift*walk-Boot.rotation.x)*touch;
        }
        Hip.rotation.x-=.52*airStep+.14*reverse;
        Knee.rotation.x+=.83*airStep+.25*reverse;
        Hip.rotation.z-=.17*strafe*(1-touch);
        plates.Pauldron.rotation.set(-.31*Shoulder.rotation.x,0,-.37*Shoulder.rotation.z);
        plates.HipGuard.rotation.x=-.21*Hip.rotation.x;
        plates.KneeGuard.rotation.x=-.32*Knee.rotation.x;
        plates.ElbowGuard.rotation.x=-.24*Elbow.rotation.x;
        plates.AnkleGuard.rotation.x=-.21*Boot.rotation.x;
        plates.Cuff.rotation.x=-.1*Wrist.rotation.x;
        plates.Twist.rotation.y=.5*Forearm.rotation.y;
        plates.Fin.rotation.set(-.33*guard,0,sign*(.29*ease+.35*guard+.2*inside));
        plates.Toe.rotation.x=-.18*walk*Math.max(0,sign*Math.sin(stride));
        plates.Heel.rotation.x=.06*walk*Math.max(0,-sign*Math.sin(stride));
        for(let i=0;i<15;i++){
          const curl=.085+.028*breath+.19*touch+.32*jog+.18*guard+(sign<0?.68*attack:0);
          fingers[i].rotation.set(i%3===0?(Math.floor(i/3)-1.5)*.052*(1-touch):0,0,-sign*curl*(i>11?.45:i%3===1?1:.69));
        }
      }
      control.suitMotion?.apply(dt,control);
      ragdoll?.pose();
      flare.intensity=power*(1-touch)*(.065+.42*throttle+.14*boost)*(1+.19*Math.sin(t*63));
      // The four plumes overlap from behind during a roll. Preserve the
      // silhouette while the suit passes through the camera's sight line.
      const gain=power*(1-touch)*(1-.12*boost-.62*Math.sin(roll*Math.PI));
      for(const jet of jets)jet(t,throttle,boost,gain);
      model.updateWorldMatrix(true,true);
      embers(dt,throttle*power,boost,speed);
      for(const tail of tails)tail(camera,t,speed*power,boost,gain);
      const condensation=T.MathUtils.smoothstep(speed,64,192)*(.19+.45*Math.abs(bank)+.52*control.burst);
      for(const wisp of vortices)wisp(camera,t,speed*power,0,condensation*power);
      return throttle*power;
    },
    dispose(){mixer.stopAllAction();mixer.uncacheRoot(model);}
  };
}

// Bounded particle pool. Release from the actual moving palm and boot sockets.
function jetParticles(scene,sockets,map){
  const n=112,geom=new T.BufferGeometry();
  const attribute=()=>new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage);
  const pos=attribute(),color=attribute();
  geom.setAttribute('position',pos);geom.setAttribute('color',color);
  const points=new T.Points(geom,new T.PointsMaterial({
    map,vertexColors:true,size:.075,transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }));
  points.frustumCulled=false;
  scene.add(points);
  const particles=Array.from({length:n},()=>({p:new T.Vector3(),v:new T.Vector3(),age:1}));
  let current=0,carry=0;
  return (dt,thrust,boost,speed)=>{
    if(thrust>.01)carry+=dt*(36+132*thrust+80*boost);
    while(carry>=1){
      const socket=sockets[current%sockets.length],q=particles[current++%n];
      socket.getWorldPosition(q.p);
      q.v.set(Math.random()-.5,-3.5,Math.random()-.5).transformDirection(socket.matrixWorld);
      q.v.multiplyScalar(5+Math.random()*9);
      q.age=0;carry--;
    }
    for(let i=0;i<n;i++){
      const q=particles[i];
      if(q.age>=1)continue;
      q.age+=dt*(4+speed*.02);
      q.p.addScaledVector(q.v,dt);
      const f=Math.max(0,1-q.age)**2;
      pos.setXYZ(i,q.p.x,q.p.y,q.p.z);
      color.setXYZ(i,f*(.4+boost),f*.74,f*(1-.58*boost));
    }
    pos.needsUpdate=color.needsUpdate=true;
  };
}
