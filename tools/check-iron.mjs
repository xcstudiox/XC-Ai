// Node QA for the external authoring deliverables. Uses XC's actual offline Three.js loader.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {GLTFLoader} from '../www/vendor/GLTFLoader.js';
import {AnimationMixer,Matrix4,LoopOnce} from '../www/vendor/three.module.js';
const dir='release/IronRig/';
const read=n=>JSON.parse(fs.readFileSync(n));
const manifest=read(dir+'actions.json');
const loader=new GLTFLoader();
for(const name of read('tools/iron-actions.json'))assert.ok(manifest[name]);
const report={clips:0,tracks:0,loopCount:0,maximumLoopError:0,rootMotion:0};
const samples=new Map();
const raw=fs.readFileSync(dir+'XC-Suit.glb'),end=20+raw.readUInt32LE(12);
const suit=JSON.parse(raw.subarray(20,end));
function values(i,kind,width){
  const a=suit.accessors[i],v=suit.bufferViews[a.bufferView];
  return new kind(raw.buffer,raw.byteOffset+end+8+(v.byteOffset||0),a.count*width);
}
const attr=suit.meshes[0].primitives[0].attributes,skin=suit.skins[0];
const xyz=values(attr.POSITION,Float32Array,3),influence=values(attr.WEIGHTS_0,Float32Array,4);
const ids=values(attr.JOINTS_0,Uint8Array,4),bind=values(skin.inverseBindMatrices,Float32Array,16);
function landingClearance(scene,mixer,clip,frames){
  const bones=skin.joints.map((idx,i)=>({
    node:scene.getObjectByName(suit.nodes[idx].name.replace(/[.]/g,'')),
    inv:new Matrix4().fromArray(bind,i*16),matrix:new Matrix4()
  }));
  let min=Infinity;
  const action=mixer.clipAction(clip);
  action.setLoop(LoopOnce,1);action.clampWhenFinished=true;
  for(let frame=0;frame<=frames;frame++){
    mixer.setTime(clip.duration*frame/frames);scene.updateMatrixWorld();
    const matrices=bones.map(({node,inv,matrix})=>matrix.multiplyMatrices(node.matrixWorld,inv).elements);
    for(let i=0;i<xyz.length/3;i++){
      let y=0;
      for(let j=4*i;j<4*i+4;j++){
        if(!influence[j])continue;
        const m=matrices[ids[j]];
        y+=influence[j]*(m[1]*xyz[3*i]+m[5]*xyz[3*i+1]+m[9]*xyz[3*i+2]+m[13]);
      }
      min=Math.min(min,y);
    }
  }
  return min;
}
for(const [name,meta] of Object.entries(manifest)){
  const data=fs.readFileSync(dir+'Clips/'+name+'.glb');
  const {scene,animations:[clip]}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  assert.equal(clip.name,name);
  assert.ok(Math.abs(clip.duration-meta.frames/60)<.0001);
  assert.ok(clip.tracks.length>10&&clip.validate(),name);
  report.clips++;report.tracks+=clip.tracks.length;
  const mixer=new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  let rootMotion=false;
  const sample=[];
  for(const t of [0,.25,.5,.75,.97]){
    mixer.setTime(clip.duration*t);scene.updateMatrixWorld();
    scene.traverse(o=>{assert.ok(o.matrixWorld.elements.every(Number.isFinite));sample.push(...o.matrixWorld.elements.map(x=>x.toFixed(5)));});
    if(scene.getObjectByName('Root').position.length()>.03)rootMotion=true;
  }
  assert.equal(rootMotion,name.endsWith('_Root'),name);
  if(rootMotion)report.rootMotion++;
  if(meta.loop){
    report.loopCount++;
    for(const track of clip.tracks){
      if(track.name==='Root.position')continue;
      const n=track.getValueSize();
      for(let i=0;i<n;i++)report.maximumLoopError=Math.max(report.maximumLoopError,Math.abs(track.values[i]-track.values[track.values.length-n+i]));
    }
  }
  const key=sample.join(',');
  if(samples.has(key))console.warn('Shared poses',name,samples.get(key));
  samples.set(key,name);
  if(name==='Flight_Landing_Superhero'){
    report.landingMinY=landingClearance(scene,mixer,clip,meta.frames);
    report.landingFrames=meta.frames+1;
    assert.ok(report.landingMinY>=-.001,'Lowest landing vertex '+report.landingMinY);
  }
  mixer.stopAllAction();mixer.uncacheRoot(scene);
}
assert.ok(report.maximumLoopError<.0001);
assert.ok(fs.readFileSync('www/assets/Octane.glb').equals(fs.readFileSync(dir+'XC-Suit.glb')));
report.uniqueSampleSets=samples.size;
assert.equal(samples.size,report.clips);
console.log(report);
fs.writeFileSync(dir+'three-check.json',JSON.stringify(report,null,2));
