// Build a contact sheet from the actual baked skin and tracks with XC's WebGL runtime.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.join(__dirname,'../release/IronRig');
const origin=path.join(base,'motion-check.html');
const log=msg=>fs.appendFileSync(path.join(base,'plate.log'),msg+'\n');
fs.writeFileSync(path.join(base,'plate.log'),'');
fs.writeFileSync(origin,'<!doctype html><meta charset=utf-8><title>XC local rig validation</title>');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(async()=>{
  const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await w.loadFile(origin);
  const result=await w.webContents.executeJavaScript(`(async()=>{
    const T=await import('../../www/vendor/three.module.js');
    const {GLTFLoader}=await import('../../www/vendor/GLTFLoader.js');
    const gltf=await new GLTFLoader().loadAsync('./XC-Animated.glb');
    const m=new T.AnimationMixer(gltf.scene),scene=new T.Scene();
    const c=new T.OrthographicCamera(-1.57,1.57,1.48,-1.48,.03,45);
    const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    r.setSize(410,384);r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.27;
    scene.background=new T.Color(0x101a26);
    scene.add(gltf.scene,new T.HemisphereLight(0xfff9ed,0x98aac9,2.07));
    const key=new T.DirectionalLight(0xfff1db,4.6);key.position.set(3,4,4);scene.add(key);
    const rim=new T.DirectionalLight(0x7ccfff,4.4);rim.position.set(-4,2,-3);scene.add(rim);
    const plate=document.createElement('canvas');plate.width=1640;plate.height=1376;
    const g=plate.getContext('2d');
    g.fillStyle='#0a111a';g.fillRect(0,0,1640,1376);
    g.font='bold 23px Segoe UI';g.fillStyle='#d6ecfa';g.fillText('XC   /   MOTION STUDIES',20,39);
    const list=[['Ground_Walk_Forward',.04],['Ground_Run_Forward',.19],['Ground_Crouch',.96],['Flight_Takeoff_Running',.52],
      ['Flight_Hover',.18],['Flight_Forward_Boost',.42],['Flight_Backward',.41],['Flight_Bank_Left_Sharp',.25],
      ['Flight_Dive',.6],['Flight_Brake',.52],['Combat_Punch_Left',.45],['Flight_Landing_Superhero',.46]];
    let skin;
    gltf.scene.traverse(o=>{if(o.isSkinnedMesh){skin=o;o.material.metalness=.71;o.material.emissiveIntensity=2.1;}});
    const poses=[];
    for(const [i,[name,fraction]] of list.entries()){
      const clip=gltf.animations.find(a=>a.name===name);
      m.stopAllAction();m.clipAction(clip).reset().play();m.setTime(clip.duration*fraction);
      scene.updateMatrixWorld();skin.skeleton.update();skin.computeBoundingBox();
      const center=skin.boundingBox.getCenter(new T.Vector3()),size=skin.boundingBox.getSize(new T.Vector3());
      poses.push([name,size.toArray().map(x=>x.toFixed(3))]);
      c.position.copy(center).add(i===4||i===7?new T.Vector3(.9,.54,4):new T.Vector3(3.7,1.1,1.6));c.lookAt(center);
      r.render(scene,c);
      const x=i%4*410,y=60+Math.floor(i/4)*438;
      g.drawImage(r.domElement,x+2,y,406,384);g.font='600 17px Segoe UI';g.fillStyle='#acdefa';
      g.fillText(name.replaceAll('_',' '),x+17,y+415);
    }
    r.dispose();
    return {count:gltf.animations.length,poses,image:plate.toDataURL('image/png')};
  })()`);
  log(JSON.stringify(result.poses));
  assert.equal(result.count,106);
  for(const [,dim] of result.poses)assert(dim.every(x=>+x>0&&+x<3));
  fs.writeFileSync(path.join(base,'XC-Motion.png'),Buffer.from(result.image.split(',')[1],'base64'));
  log('PASS');app.exit(0);
}).catch(e=>{log(e.stack);app.exit(1);});
