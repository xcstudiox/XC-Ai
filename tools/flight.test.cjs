const {test}=require('node:test');
const assert=require('node:assert/strict');
const game=import('../www/flight-model.js');
const open=()=>false;
const forward={forward:1,lift:0,turn:0,boost:false};
const quiet=()=>{};

test('Time trial can be completed with normal steering and climb controls',async()=>{
  const {Pilot,course}=await game,p=new Pilot(),events=[];
  let result;
  while(!result && p.elapsed<86){
    const [x,y]=course[p.index];
    const steer=d=>Math.abs(d)<1.2?0:Math.sign(d);
    result=p.move(1/60,{...forward,turn:steer(x-p.pos.x-.12*p.vel.x),
      lift:steer(y-p.pos.y-.13*p.vel.y)},open,e=>events.push(e));
  }
  assert.equal(result,'win');
  assert.deepEqual(events,Array(10).fill('gate'));
  assert.ok(p.elapsed<85);
});

test('Free flight turns, climbs, boosts and rolls, then resets cleanly at 30 or 120 Hz',async()=>{
  const {Pilot}=await game;
  const runs=[30,120].map(hz=>{
    const p=new Pilot();p.home(true);
    assert.equal(p.maneuver(-1),false);
    for(let i=0;i<hz;i++)p.move(1/hz,{...forward,boost:true,lift:1},open,quiet);
    assert.ok(p.speed>80 && p.drive>.9 && p.pos.y>60 && p.pos.z<-50);
    assert.ok(p.maneuver(1));assert.ok(!p.maneuver(-1));
    for(let i=0;i<hz;i++)p.move(1/hz,{...forward,turn:1},open,quiet);
    assert.equal(p.roll,0);
    assert.ok(p.pos.x>15 && p.yaw<-1,'right turn covers at least 15 m laterally');
    const end=p.pos.clone();
    p.home();assert.equal(p.speed,0);assert.equal(p.distance,0);
    assert.deepEqual(p.pos.toArray(),[0,38,0]);
    return end;
  });
  assert.ok(runs[0].distanceTo(runs[1])<1);
});

test('Boost cannot tunnel through a building and permits climbing away',async()=>{
  const {Pilot}=await game,p=new Pilot(),events=[];
  p.home(true);
  const wall=v=>v.z<=-24 && v.y<50;
  for(let i=0;i<12;i++)p.move(.1,{...forward,boost:true},wall,e=>events.push(e));
  assert.deepEqual(events,['impact']);assert.ok(p.pos.z>-24);
  for(let i=0;i<14;i++)p.move(.1,{...forward,lift:1},wall,quiet);
  assert.ok(p.pos.z<-30 && p.pos.y>50);
});

test('Missing a gate keeps it active until realignment or timeout',async()=>{
  const {Pilot}=await game,p=new Pilot();
  p.pos.x=30;
  for(let i=0;i<60;i++)p.move(.1,forward,open,quiet);
  assert.ok(!p.index && p.pos.z>-70);
  p.elapsed=84.99;
  assert.equal(p.move(.1,forward,open,quiet),'timeout');
});

test('The shipped suit binds every vertex to a normalized humanoid skeleton',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const file=fs.readFileSync(path.resolve(__dirname,'../www/assets/Octane.glb'));
  const end=20+file.readUInt32LE(12);
  const gltf=JSON.parse(file.toString('utf8',20,end)),binary=file.subarray(end+8);
  const {joints}=gltf.skins[0];
  assert.equal(joints.length,84);
  assert.equal(gltf.nodes[gltf.skins[0].skeleton].name,'Root');
  const chain=(...names)=>{
    const nodes=names.map(name=>gltf.nodes.findIndex(n=>n.name===name));
    for(let i=1;i<nodes.length;i++)assert.ok(gltf.nodes[nodes[i-1]].children.includes(nodes[i]));
  };
  chain('Pelvis','Spine','Chest','Neck','Helmet');
  for(const side of ['L','R']){
    chain('Chest',...['Clavicle','Shoulder','Elbow','Forearm','Wrist'].map(n=>n+side));
    chain('Pelvis',...['Hip','Knee','Boot'].map(n=>n+side));
  }
  const attrs=gltf.meshes[0].primitives[0].attributes;
  const values=(name,Type)=>{
    const a=gltf.accessors[attrs[name]],view=gltf.bufferViews[a.bufferView];
    assert.equal(a.count,gltf.accessors[attrs.POSITION].count);
    return new Type(binary.buffer,binary.byteOffset+view.byteOffset+(a.byteOffset||0),a.count*4);
  };
  const ids=values('JOINTS_0',Uint8Array),weights=values('WEIGHTS_0',Float32Array);
  const touched=new Set();
  for(let i=0;i<weights.length;i+=4){
    let sum=0;
    for(let j=i;j<i+4;j++){
      assert.ok(weights[j]>=0 && ids[j]<joints.length);
      if(weights[j]>.01)touched.add(ids[j]);
      sum+=weights[j];
    }
    assert.ok(Math.abs(sum-1)<1e-5);
  }
  assert.equal(touched.size,joints.length-10);
  for(const i of joints)if(!touched.has(i))assert.match(gltf.nodes[i].name,/^(Root|repulsor_hand|helmet_eye|thruster_|chest_reactor)/);
});

test('A sustained straight boost breaks the sound barrier once, then brakes below it',async()=>{
  const {Pilot}=await game;
  for(const hz of [30,60,120]){
    const p=new Pilot(),events=[];p.home(true);
    for(let i=0;i<hz*5.2;i++)p.move(1/hz,{...forward,boost:true},open,e=>events.push(e));
    assert.ok(p.speed>=343 && p.supersonic && p.pos.z>-1420);
    assert.deepEqual(events,['sonic']);
    p.move(.1,{...forward,forward:-1},open,quiet);
    assert.ok(!p.supersonic && p.speed<295);
    p.home(true);assert.equal(p.burst,0);
  }
});
test('Landing settles the suit on a dry deck and lift releases it, a short descent over water stays in hover',async()=>{
  const {Pilot}=await game,p=new Pilot(),sounds=[];
  const land={...forward,forward:0,lift:-1};
  p.home(true);
  for(let i=0;i<28;i++)p.move(.1,land,open,e=>sounds.push(e),()=>3);
  assert.ok(p.grounded && p.touch>.98 && p.pos.y===4.24 && p.vel.y===0);
  assert.deepEqual(sounds,['touchdown']);
  p.move(.1,{...land,lift:1},open,quiet,()=>3);
  assert.ok(!p.grounded && p.pos.y>4.24);
  for(let i=0;i<4;i++)p.move(.1,land,open,e=>sounds.push(e));
  assert.ok(!p.grounded && !p.diving && p.skim>.8 && p.pos.y>1);
  assert.deepEqual(sounds,['touchdown']);
});
test('Coastal signal holds a queue at red, then advances one block per phase',async()=>{
  const {signalPhase}=await import('../www/flight-life.js');
  assert.equal(signalPhase(3).travel,0);
  assert.ok(signalPhase(4.1).go);
  assert.ok(Math.abs(signalPhase(10).travel-.5)<1e-5);
  assert.ok(signalPhase(15.9).amber && signalPhase(15.9).travel>.999);
  assert.deepEqual(signalPhase(16),signalPhase(0));
});

test('Water, road and sidewalk heights match their separate landing surfaces',async()=>{
  const {surface}=await import('../www/flight-blocks.js');
  assert.equal(surface(0,-32),0);
  assert.equal(surface(-49,-32),2.72);
  assert.equal(surface(55,-32),2.5);
  assert.equal(surface(66,-10),2.72);
  assert.equal(surface(-66,122),2.5);
  assert.equal(surface(406,-210),0);
});

test('District streams higher detail, unloads old cells and leaves every gate clear',async()=>{
  const T=await import('../www/vendor/three.module.js');
  const {buildDistrict}=await import('../www/flight-blocks.js');
  const {presets}=await import('../www/flight-sky.js');
  const scene=new T.Scene(),sea=new T.Object3D(),abort=new AbortController();
  const settings={preset:presets.Low},sky={assets:{},uniforms:{daylight:{value:1}}};
  // The geometry test has no DOM. Foliage painting is tested separately in Electron.
  const prev=global.document;
  global.document={createElement(){return {getContext(){return {
    beginPath(){},moveTo(){},lineTo(){},stroke(){},ellipse(){},fill(){}
  };}};}};
  let city;
  try{
    city=buildDistrict(scene,sea,sky,settings,abort.signal,()=>new T.MeshStandardMaterial());
  }finally{
    if(prev===undefined)delete global.document;
    else global.document=prev;
  }
  try{
    const start=new T.Vector3(0,38,0);
    for(const gate of (await game).course)
      assert.equal(sea.userData.collision(new T.Vector3(...gate)),false);
    city.stream(start);const first=new Set(scene.children);
    assert.ok(city.parks.length>5 && first.size>0);
    city.stream(start);
    assert.equal(first.size,scene.children.length);
    city.stream(new T.Vector3(80,60,-1310));
    assert.ok([...first].some(g=>!g.parent));
    settings.preset=presets.Cinematic;city.stream(start);
    assert.ok(scene.children.length>first.size);
    for(const g of scene.children)for(const batch of g.children){
      assert.ok(batch.isInstancedMesh && batch.count>0 && batch.frustumCulled);
      assert.ok(Number.isFinite(batch.boundingSphere.radius));
    }
  }finally{abort.abort();}
  assert.equal(scene.children.length,0);
});

test('Dynamic traffic, lamps and pedestrians fit their GPU instance buffers',async()=>{
  const T=await import('../www/vendor/three.module.js');
  const {streetLife}=await import('../www/flight-life.js');
  const {presets}=await import('../www/flight-sky.js');
  const scene=new T.Scene(),camera=new T.PerspectiveCamera();
  const {unpack}=await import('../www/flight-district.js');
  const bytes=require('node:fs').readFileSync(require.resolve('../www/assets/street.bin'));
  const street=unpack(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),true);
  assert.equal(street.length,7);
  for(const geo of street){
    geo.computeBoundingBox();
    assert.ok(geo.boundingBox.getSize(new T.Vector3()).distanceTo(new T.Vector3(1,1,1))<.0001);
    const indices=geo.getIndex().array;
    for(const index of indices)assert.ok(index<geo.attributes.position.count);
  }
  const step=streetLife(scene,{preset:presets.Cinematic,street},{parks:[{x:76,z:-10}],
    stops:[{x:51.14,z:61,side:1}],avenues:[{x:49,z:-30,h:6,base:2.75,r:2}]});
  let vehicles=0;
  for(const x of [0,55,210,363])for(const z of [140,-10,-516,-736,-1074]){
    for(const time of [0,8,15.7,83,246]){
      const ear=step(time,new T.Vector3(x,4,z),camera,.5,{impact:.5,speed:6});
      assert.ok(ear.near>=0 && Math.abs(ear.pan)<=1);
      for(const batch of scene.children){
        vehicles=Math.max(vehicles,batch.count);
        assert.ok(batch.count<=batch.instanceMatrix.count);
        if(batch.count>0)assert.ok(batch.count<=batch.instanceColor.count);
      }
    }
  }
  assert.ok(vehicles>100);
});

test('On-foot start walks and runs, keeps feet planted at a quay edge and takes off on lift',async()=>{
  const {Pilot}=await game,p=new Pilot(),events=[];
  const step=(frames,input,floor=()=>2.72,solid=open)=>{
    for(let n=0;n<frames;n++)p.move(1/60,input,solid,e=>events.push(e),floor);
  };
  p.home(true,true);
  const z=p.pos.z;
  step(60,forward);
  assert.ok(p.grounded && p.walk>.98 && p.gait>1 && p.pos.z<z-1.6);
  assert.equal(events.filter(e=>e==='footstep').length,2);
  step(42,{...forward,boost:true});
  assert.ok(p.speed>4 && p.grounded && !p.boost && p.touch>.99);
  const edge=p.pos.z-.27;
  step(40,forward,v=>v.z>edge?2.72:0);
  assert.ok(p.pos.z>=edge && p.grounded && p.speed===0);
  const wall=p.pos.z-.25;
  step(40,forward,()=>2.72,v=>v.z<wall);
  assert.ok(p.pos.z>=wall);
  step(40,{...forward,forward:-1});assert.ok(p.pos.z>wall+.7);
  step(15,{...forward,forward:0,lift:1});
  assert.ok(!p.grounded && p.pos.y>5 && p.touch<.1);
  assert.equal(events.filter(e=>e==='launch').length,1);
});

test('Banking is symmetric and matches left and right steering at each frame rate',async()=>{
  const {Pilot}=await game;
  for(const hz of [30,60,120]){
    const paths=[-1,1].map(turn=>{
      const p=new Pilot();p.home(true);
      for(let i=0;i<hz;i++)p.move(1/hz,{...forward,turn},open,quiet);
      assert.ok(p.bank*turn>.97 && p.yaw*turn<0 && p.pos.x*turn>24);
      return p;
    });
    assert.ok(Math.abs(paths[0].pos.x+paths[1].pos.x)<.01);
    assert.ok(Math.abs(paths[0].pos.z-paths[1].pos.z)<.01);
  }
});

test('Each emitter centre is skinned to its wrist and exhaust follows the disc normal',async()=>{
  const T=await import('../www/vendor/three.module.js');
  const {rigSuit}=await import('../www/flight-rig.js');
  const fs=require('node:fs'),buf=fs.readFileSync(require.resolve('../www/assets/Octane.glb'));
  const end=20+buf.readUInt32LE(12),g=JSON.parse(buf.toString('utf8',20,end));
  const attributes=g.meshes[0].primitives[0].attributes;
  function array(k,Type){
    const a=g.accessors[attributes[k]],view=g.bufferViews[a.bufferView];
    return new Type(buf.buffer,buf.byteOffset+end+8+(view.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:4));
  }
  const pos=array('POSITION',Float32Array),normal=array('NORMAL',Float32Array);
  const joints=array('JOINTS_0',Uint8Array),weight=array('WEIGHTS_0',Float32Array);
  const bones=g.skins[0].joints.map(i=>{
    const node=g.nodes[i],bone=new T.Bone();
    bone.name=node.name;bone.position.fromArray(node.translation);return bone;
  });
  bones.forEach((bone,i)=>{for(const child of g.nodes[i].children||[])bone.add(bones[child]);});
  const scene=new T.Scene(),model=new T.Group(),camera=new T.PerspectiveCamera();
  scene.add(model);model.add(bones[g.skins[0].skeleton]);model.updateMatrixWorld(true);
  const bind=bones.map(b=>b.matrixWorld.clone().invert());
  const emitters=[-1,1].map(sign=>{
    const wrist=bones.findIndex(b=>b.name==='Wrist'+(sign===1?'L':'R'));
    let index=-1,dist=.002;
    for(let i=0;i<pos.length/3;i++){
      const d=Math.hypot(pos[i*3]-.439*sign,pos[i*3+1]-1.1946,pos[i*3+2]-.0397);
      if(d<dist && normal[i*3]*sign<-.93){dist=d;index=i;}
    }
    assert.ok(index>=0);
    assert.equal(joints[4*index],wrist);assert.equal(weight[4*index],1);
    return {wrist,index};
  });
  const rig=rigSuit(scene,model,()=>new T.Texture()),{Pilot}=await game,p=new Pilot();
  p.run=true;
  for(const bank of [0,-1,1]){
    p.bank=bank;p.drive=bank?1:0;
    model.rotation.set(bank?1.5:0,Math.PI,bank*.79,'YZX');
    rig.update(.016,1,p,camera);
    emitters.forEach(({wrist,index},side)=>{
      const jet=rig.nozzles[side*2];
      const skin=new T.Matrix4().multiplyMatrices(bones[wrist].matrixWorld,bind[wrist]);
      const centre=new T.Vector3().fromArray(pos,index*3).applyMatrix4(skin);
      const axis=new T.Vector3().fromArray(normal,index*3).transformDirection(skin);
      assert.ok(jet.getWorldPosition(new T.Vector3()).distanceTo(centre)<.001);
      assert.ok(axis.dot(new T.Vector3(0,-1,0).transformDirection(jet.matrixWorld))>.998);
      assert.ok(axis.dot(new T.Vector3(0,-1,0).transformDirection(model.matrixWorld))>.94);
    });
  }
  p.home(true,true);p.walk=1;
  const knee=model.getObjectByName('KneeL');
  p.gait=.24;rig.update(.016,2,p,camera);const planted=knee.rotation.x;
  p.gait=.74;rig.update(.016,2.1,p,camera);
  assert.ok(knee.rotation.x>planted+.3);
  rig.dispose();
});

test('Outer region has five times the area and traversable passages below solid roofs',async()=>{
  const {extent,landHit,ground,landFloor,district}=await import('../www/flight-region.js');
  assert.equal(extent.x*2*(extent.south-extent.north),5*1240*1810);
  for(const [x,z] of [[-710,-975],[-240,-1790]]){
    for(let dz=-125;dz<=125;dz+=5)assert.equal(landHit({x,z:z+dz,y:18}),false);
    assert.equal(landHit({x,y:47,z}),true);
    assert.equal(landHit({x:x+43,y:16,z}),true);
    assert.equal(landFloor({x,z,y:18}),7);
    assert.equal(district({x,z,y:14}),'VAULTS');
  }
  assert.ok(ground(118,-2190)>85);
  assert.ok(ground(0,0)<0);
  assert.ok(Math.abs(ground(830,-440)-5.4)<1e-5);
});

test('Mouse look steers free flight and respects free-look, walk and trial input',async()=>{
  const {ChaseLook}=await import('../www/flight-look.js');
  const {Pilot}=await game,p=new Pilot(),view=new ChaseLook();
  p.home(true);view.move(240,-100);
  for(let i=0;i<60;i++){
    const input={...forward},yaw=p.yaw;
    view.update(1/60,input,p);
    p.move(1/60,input,open,quiet);view.followTurn(p.yaw-yaw);
  }
  assert.ok(p.pos.x>10&&p.pos.y>43&&p.yaw<-.55);
  view.free=true;view.move(700,510);
  const input={...forward};view.update(.1,input,p);
  assert.deepEqual(input,forward);
  p.home(false);view.free=false;view.update(.1,input,p);
  assert.deepEqual(input,forward);
  p.home(true,true);view.move(-350,-940);view.update(.1,input,p);
  p.move(.1,input,open,quiet,()=>2.72);
  assert.ok(p.grounded);
  view.center();view.update(.6,{...forward},p);
  assert.ok(Math.abs(view.pitch)+Math.abs(view.yaw)<.001);
});

test('Impact normals distinguish a tree, bridge, highway deck and facade',async()=>{
  const {makeContact}=await import('../www/flight-contact.js');
  const {Vector3}=await import('../www/vendor/three.module.js');
  const contact=makeContact(()=>[
    {type:'tree',x:6,z:0,w:.4,d:.4,base:2,h:9},
    {type:'building',x:0,z:11,w:2,d:2,base:0,h:44},
    {type:'highway',x:10,z:13,w:3,d:6,base:7,h:9}
  ],()=>0,[-208]);
  for(const [x,y,z,type,n] of [[6.28,4,.28,'tree',[1,0,1]],[0,9,-203.9,'bridge',[0,0,1]],
    [10,6.89,13,'highway',[0,-1,0]],[2.1,10,12,'building',[1,0,0]]]){
    const hit=contact(new Vector3(x,y,z));
    assert.equal(hit.type,type);assert.ok(hit.normal.dot(new Vector3(...n).normalize())>.999);
  }
  assert.equal(contact(new Vector3(0,3,-208)),null);
});

test('Sprint off the edge triggers a fall, normal descent stays safe and a fast dive triggers water',async()=>{
  const {Pilot}=await game,p=new Pilot(),events=[];
  const record=reason=>{events.push(reason);return true;};
  p.home(true,true);
  for(let i=0;i<20&&!events.length;i++)p.move(.05,{...forward,boost:true},open,quiet,a=>a.z> -35?2.72:0,record);
  assert.deepEqual(events,['fall']);
  p.home(true);p.pos.y=8;
  for(let i=0;i<20;i++)p.move(.05,{...forward,forward:0,lift:-1},open,quiet,()=>2.6,record);
  assert.equal(p.grounded,true);assert.equal(events.length,1);
  p.home(true);p.pos.y=13;
  for(let i=0;i<28&&events.length===1;i++)p.move(.05,{...forward,lookLift:-1},open,quiet,()=>0,record);
  assert.deepEqual(events,['fall','water']);
});

test('All 106 packed motions drive finite transforms on the shipped rig',async()=>{
  const {suit,pilot}=await makeSuitTest();
  const {motionPlayer}=await import('../www/flight-motion.js');
  const data=require('node:fs').readFileSync(require.resolve('../www/assets/xc-motion.bin'));
  const motion=motionPlayer(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),suit);
  assert.equal(new Set(motion.clips.map(c=>c.name)).size,106);
  const root=suit.getObjectByName('Root'),origin=root.position.clone();
  motion.preview=true;
  motion.playing=false;
  for(const clip of motion.clips){
    motion.clip=clip;
    assert.ok(Number.isFinite(clip.duration)&&clip.duration>0,clip.name);
    for(const phase of [0,.37,.68,1]){
      motion.phase=phase;
      motion.apply(1/60,pilot);
      assert.equal(motion.phase,phase,clip.name+' paused timeline');
      suit.traverse(b=>{
        if(!b.isBone)return;
        assert.ok(Math.abs(b.quaternion.length()-1)<.0001,clip.name+' '+b.name);
        assert.ok(Number.isFinite(b.position.lengthSq()));
      });
      assert.ok(origin.equals(root.position));
    }
    motion.playing=true;
    motion.apply(clip.duration/4,pilot);
    assert.ok(Math.abs(motion.phase-.25)<1e-6,clip.name+' replay');
    motion.playing=false;
  }
  motion.preview=false;
  motion.reset();
  pilot.home(true,true);
  const shoulder=suit.getObjectByName('ShoulderL'),before=shoulder.quaternion.clone();
  motion.apply(.016,{...pilot,run:true,walk:1,gait:.5});
  assert.ok(before.angleTo(shoulder.quaternion)>.001);
  const pelvis=suit.getObjectByName('Pelvis');
  motion.land();
  motion.apply(.11,{...pilot,run:true});
  assert.ok(pelvis.position.y<1);
});

async function makeSuitTest(height=9,ground=0){
  const {Pilot}=await game,T=await import('../www/vendor/three.module.js');
  const {SuitRagdoll}=await import('../www/flight-ragdoll.js');
  const b=require('node:fs').readFileSync(require.resolve('../www/assets/Octane.glb'));
  const data=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
  const pilot=new Pilot(),hero=new T.Group(),suit=new T.Group(),calls=[];
  pilot.home(true);pilot.pos.set(0,height,0);pilot.vel.set(0,0,-72);
  hero.position.copy(pilot.pos);hero.rotation.set(1.42,Math.PI,.39,'YZX');
  hero.add(suit);suit.position.y=-1.2;
  function build(index){
    const n=data.nodes[index],bone=new T.Bone();
    bone.name=n.name;bone.position.fromArray(n.translation);
    for(const c of n.children||[])bone.add(build(c));
    return bone;
  }
  suit.add(build(data.skins[0].skeleton));
  const {makeContact}=await import('../www/flight-contact.js');
  const world={floor:()=>ground,collision:open,contact:makeContact(()=>null,()=>ground,[])};
  const rag=new SuitRagdoll(suit,world,name=>calls.push(name));
  return {T,hero,suit,pilot,rag,calls};
}

test('Rig tumbles into water once, floats and restarts above the surface at 30 and 120 Hz',async()=>{
  const results=[];
  for(const hz of [30,120]){
    const {T,hero,pilot,rag,calls}=await makeSuitTest();
    assert.ok(rag.start(pilot,'bridge',new T.Vector3(0,0,1)));
    assert.ok(!rag.start(pilot,'tree',new T.Vector3(0,0,1)));
    for(let i=0;i<hz*5;i++){
      rag.advance(1/hz,pilot,false);hero.position.copy(pilot.pos);rag.pose();
      for(const j of rag.particles){
        assert.ok(j.bone.quaternion.toArray().every(Number.isFinite));
        assert.ok(j.x.y> -4);
      }
      if(rag.weight===1){
        for(const s of ['R','L']){
          assert.ok(rag.joints['Knee'+s].bone.rotation.x>=-.046);
          assert.ok(rag.joints['Elbow'+s].bone.rotation.x<=.046);
        }
      }
      if(i===hz-1)results.push(pilot.pos.clone());
    }
    assert.deepEqual(calls,['bridge','splash','recover']);
    assert.ok(!rag.active&&!pilot.grounded&&pilot.pos.y>=2.8);
  }
  assert.ok(results[0].distanceTo(results[1])<.1);
});

test('Material profiles transfer different impulses, with stable ground or midair recovery',async()=>{
  const paths=[];
  for(const kind of ['building','tree','highway','stone','rock']){
    const {T,pilot,rag}=await makeSuitTest(9,2.5);
    const normal=new T.Vector3(0,0,1);
    if(kind==='stone'){assert.equal(rag.start(pilot,kind,normal),false);continue;}
    assert.ok(rag.start(pilot,kind,normal));
    for(let i=0;i<30;i++)rag.advance(1/60,pilot,false);
    paths.push(rag.joints.WristL.x.clone());
    for(let i=0;i<300;i++)rag.advance(1/60,pilot,kind==='building');
    assert.equal(rag.active,false);
    if(kind==='building')assert.ok(pilot.pos.y>5&&!pilot.grounded);
    else assert.ok(pilot.grounded&&pilot.pos.y>=3.73);
  }
  for(let i=1;i<paths.length;i++)assert.ok(paths[i].distanceTo(paths[i-1])>.18);
});

test('Copilot prioritizes actual threats over chatter and respects muting',async()=>{
  const {copilot,danger,lines}=await import('../www/flight-copilot.js');
  const {makeContact}=await import('../www/flight-contact.js'),{Pilot}=await game;
  const p=new Pilot(),spoken=[],panel={dataset:{},querySelector:()=>({})};p.home(true);
  const world={floor:()=>0,contact:makeContact(()=>null,()=>0,[-208]),collision:q=>Math.abs(q.z+208)<5};
  p.pos.set(0,9,-159);p.vel.set(0,0,-70);p.speed=70;
  assert.equal(danger(p,world),'bridge');
  let enabled=true;
  const radio=copilot(panel,{play:id=>spoken.push(lines[id][0])},()=>enabled);
  radio.update(.12,p,world,false);radio.update(.12,p,world,false);
  radio.event('launch');radio.event('bridge');radio.event('bridge');
  assert.deepEqual(spoken,['Bridge ahead. Pull up.','Bridge impact. Stabilizing.']);
  enabled=false;radio.event('splash');assert.equal(spoken.length,2);
  radio.reset();assert.equal(panel.hidden,true);
});


test('Pointer capture, recenter, focus loss and teardown release the mouse',async()=>{
  const {mouseLook}=await import('../www/flight-look.js');
  const env={document:new EventTarget(),window:new EventTarget(),matchMedia:()=>({matches:true})};
  const originals=Object.keys(env).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  Object.assign(globalThis,env);
  try{
    const canvas=new EventTarget(),abort=new AbortController(),flags=new Set();
    const root={classList:{contains:k=>flags.has(k),remove:k=>flags.delete(k),toggle:(k,b)=>b?flags.add(k):flags.delete(k)}};
    const lock=el=>{document.pointerLockElement=el;document.dispatchEvent(new Event('pointerlockchange'));};
    canvas.requestPointerLock=()=>lock(canvas);document.exitPointerLock=()=>lock(null);
    const on=(t,e,f)=>t.addEventListener(e,f,{signal:abort.signal});
    const {view,request}=mouseLook(canvas,root,on,abort.signal,()=>true);
    const send=(name,args)=>document.dispatchEvent(Object.assign(new Event(name),args));
    request({isTrusted:true,pointerType:'mouse'});
    assert.equal(document.pointerLockElement,canvas);
    send('mousemove',{movementX:100,movementY:-100});
    assert.ok(view.aim<0&&view.tilt>0);
    send('keydown',{key:'Alt'});assert.equal(view.free,true);
    send('keydown',{code:'KeyF'});assert.equal(view.aim,0);
    send('keydown',{code:'Tab'});assert.equal(document.pointerLockElement,null);
    assert.equal(view.free,false);
    request({isTrusted:true});window.dispatchEvent(new Event('blur'));
    assert.equal(document.pointerLockElement,null);
    request({isTrusted:true});abort.abort();
    assert.equal(document.pointerLockElement,null);assert.equal(flags.size,0);
  }finally{
    for(const [k,d] of originals)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  }
});


test('A fast descent identifies the highway slab even from above contact range',async()=>{
  const {Pilot}=await game,{makeContact}=await import('../www/flight-contact.js');
  const contact=makeContact(()=>[{x:363,z:-500,w:8.35,d:770,base:8.4,h:9.48,type:'highway'}],()=>2.5,[]);
  for(const hz of [10,30,60,120]){
    const p=new Pilot();p.home(true);
    p.pos.set(363,15,-54);p.vel.set(0,-26,-53);p.speed=59;
    let surface=null;
    for(let i=0;i<hz&&!surface;i++)p.move(1/hz,{...forward,lift:-1},open,quiet,()=>9.48,(name,v)=>{
      assert.equal(name,'dive');
      surface=contact(v,1.41)?.type;return true;
    });
    assert.equal(surface,'highway');
  }
});

test('Every offline copilot reaction has one audible local WAV matching its event ID',async()=>{
  const {lines,clipName,copilot}=await import('../www/flight-copilot.js');
  const fs=require('node:fs'),path=require('node:path'),folder=path.resolve(__dirname,'../www/assets/copilot');
  const clips=Object.keys(lines).filter(k=>k!=='mute').map(clipName);
  assert.deepEqual(fs.readdirSync(folder).sort(),clips.sort());
  for(const name of clips){
    assert.match(name,/^[a-z-]+\.wav$/);
    const data=fs.readFileSync(path.join(folder,name));
    assert.equal(data.toString('ascii',0,4),'RIFF');
    assert.equal(data.toString('ascii',8,12),'WAVE');
    assert.equal(data.readUInt32LE(40),data.length-44);
    assert.equal(data.readUInt32LE(24),22050);
    let peak=0;
    for(let i=44;i<data.length;i+=2)peak=Math.max(peak,Math.abs(data.readInt16LE(i)));
    assert.ok(peak>1000,name);
  }
  const played=[],panel={dataset:{},querySelector:()=>({})};
  const gameVoice=copilot(panel,{play:id=>played.push(id)},()=>true);
  gameVoice.event('What time is it?');gameVoice.event('toString');gameVoice.event('mute');
  assert.deepEqual(played,[]);
  for(const id of Object.keys(lines)){
    assert.doesNotMatch(lines[id][0],/\bonline\b/i);
    if(id==='mute')continue;
    gameVoice.reset();gameVoice.event(id);assert.equal(played.pop(),id);
  }
});

test('Free flight dives, steers below water, respects the bed and breaches once at multiple frame rates',async()=>{
  const {Pilot}=await game,{ground,landHit}=await import('../www/flight-region.js');
  const end=[];
  for(const hz of [10,30,60,120]){
    const p=new Pilot(),sounds=[];
    p.home(true);
    const simulate=(seconds,keys)=>{
      for(let i=0;i<Math.round(seconds*hz);i++){
        p.move(1/hz,{forward:0,turn:0,lift:0,boost:false,...keys},landHit,e=>sounds.push(e),()=>0,reason=>assert.fail(reason));
        assert.ok(p.pos.y>ground(p.pos.x,p.pos.z)+1.08);
      }
    };
    simulate(3.5,{lift:-1});
    assert.equal(p.submerged,true);assert.ok(p.water>.97&&p.pos.y< -5);
    assert.deepEqual(sounds,['splash']);
    const depth=p.pos.y;
    simulate(1.1,{});
    assert.ok(p.pos.y>depth&&p.submerged);
    simulate(.9,{forward:1,turn:.42,boost:true});
    assert.ok(p.pos.x>1&&p.speed<55&&p.speed>15);
    assert.ok(!p.supersonic&&p.runup===0);
    end.push(p.pos.clone());
    simulate(1.8,{lift:1});
    assert.equal(p.submerged,false);assert.ok(p.pos.y>1.1);
    assert.deepEqual(sounds.filter(s=>s==='splash'||s==='breach'),['splash','breach']);
    p.home(true);assert.ok(!p.diving&&p.water===0&&p.skim===0);
  }
  for(const p of end)assert.ok(p.distanceTo(end[0])<.45);
});

test('The wake propagates in world space, fades out and clears on reset',async()=>{
  const {WakeField}=await import('../www/flight-wake.js');
  const field=new WakeField(80),p={x:0,z:0},v={x:0,z:0};
  const at=()=>-field.z*field.n-field.x;
  field.follow(0,0);
  field.stamp(0,0,1.11,.5,1);
  const center=field.h[at()];
  field.follow(1.8,-1.8);
  assert.equal(field.h[at()],center);
  field.advance(.2,p,v,0);
  assert.ok(Math.abs(field.h[at()+4])>.001);
  assert.ok(field.rect.w>0&&field.foam[at()]>0);
  for(let i=0;i<82;i++)field.advance(.05,p,v,0);
  assert.equal(field.rect.w,0);
  field.advance(.1,p,{x:42,z:0},1);
  assert.ok(field.foam[at()-5]>.1);
  field.reset();assert.equal(field.rect.w,0);
  assert.ok(field.h.every(n=>n===0)&&field.foam.every(n=>n===0));
  field.map.dispose();
});

test('Water warning only predicts an uncontrolled strike, never a deliberate dive into open water',async()=>{
  const {Pilot}=await game,{danger}=await import('../www/flight-copilot.js');
  const {makeContact}=await import('../www/flight-contact.js'),{landHit}=await import('../www/flight-region.js');
  const p=new Pilot(),world={collision:landHit,contact:makeContact(()=>null,()=>0,[]),floor:()=>0};
  p.home(true);p.pos.set(0,16,3);p.vel.set(0,-25,-66);p.speed=p.vel.length();
  p.move(.02,{...forward,lift:-1},world.collision,quiet);
  assert.equal(danger(p,world),'');
  p.move(.02,{...forward,lookLift:-1},world.collision,quiet);
  assert.equal(danger(p,world),'water');
});

test('Flight ships only peaceful game actions and offline clips',()=>{
  const fs=require('node:fs'),path=require('node:path'),dir=path.resolve(__dirname,'../www');
  assert.equal(fs.existsSync(path.join(dir,'flight-patrol.js')),false);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,'index.html'),'utf8'),/flight-drone|hostile drone/i);
  assert.doesNotMatch(fs.readdirSync(path.join(dir,'assets/copilot')).join(' '),/\b(?:lock|attack|evade|drone)\.wav/);
});

test('Free flight strafes independently, eases into reverse, brakes and returns to hover',async()=>{
  const {Pilot}=await game;
  for(const hz of [30,60,120]){
    const pilot=new Pilot();pilot.home(true);
    const tick=(seconds,input)=>{for(let i=0;i<hz*seconds;i++)pilot.move(1/hz,{...forward,forward:0,...input},open,quiet);};
    tick(1,{strafe:1});assert.ok(pilot.pos.x>17&&pilot.parameters().StrafeSpeed>22);assert.equal(pilot.yaw,0);
    tick(1,{forward:-1});assert.ok(pilot.pos.z>6&&pilot.reverse>.97);
    tick(.5,{stop:true});assert.ok(pilot.parameters().IsHovering);
    tick(1,{lift:1,boost:true});assert.ok(pilot.parameters().VerticalSpeed>49);
  }
});

test('Jump lands on the same surface, directional run, crouch and dodge use the ground solver',async()=>{
  const {Pilot}=await game,p=new Pilot();p.home(true,true);
  const tick=(frames,cmd)=>{for(let i=0;i<frames;i++)p.move(1/60,{...forward,forward:0,...cmd},open,quiet,()=>2.72);};
  tick(16,{jump:true});assert.ok(p.jumping&&p.pos.y>4.9);
  tick(50,{jump:true});assert.ok(p.grounded&&!p.jumping);
  tick(24,{crouch:true});assert.ok(p.crouch>.92);
  tick(65,{strafe:-1,boost:true});assert.ok(p.parameters().IsRunning&&p.strideSide<-.95);
  const left=p.pos.x;assert.ok(p.maneuver(1));tick(42,{});assert.ok(p.pos.x>left+1.3);
});

test('Rescue is opt-in, blocks fire through obstacles and requires a controlled pickup',async()=>{
  const {Rescue}=await import('../www/flight-rescue.js');
  const {Pilot}=await game,p=new Pilot(),mission=new Rescue(),alerts=[],fx=[];
  const tick=(frames,button,obstacle=open)=>{
    for(let i=0;i<frames;i++)mission.update(1/60,p,k=>button===k,obstacle,k=>alerts.push(k),k=>fx.push(k));
  };
  tick(120,'KeyK');assert.equal(fx.length,0);
  mission.reset(true,()=>.5);
  tick(60,'KeyK',()=>true);assert.equal(mission.energy,100);
  tick(90,'KeyK');assert.equal(mission.guns[0].hp,0);
  p.pos.copy(mission.guns[1].pos);p.pos.y+=2;
  tick(60,'KeyH');assert.equal(mission.guns[1].hp,0);
  assert.ok(alerts.includes('pickup')&&fx.includes('punch'));
  p.pos.copy(mission.ferry);p.speed=25;
  tick(120,'');assert.equal(mission.hold,0);
  p.speed=0;tick(100,'');assert.ok(mission.result&&alerts.includes('saved'));
  mission.reset(true);p.home(true);tick(80,'KeyG');assert.ok(fx.includes('beam'));
  tick(3000,'');assert.ok(mission.hull===0&&alerts.includes('abort'));
});
