// Keep a single copy of the textured suit. Only animation samples ship in this file.
const fs=require('node:fs'), assert=require('node:assert/strict');
const args=process.argv.slice(2),check=args.includes('--check');
const data=fs.readFileSync(args.find(a=>a!=='--check') || 'release/IronRig/XC-Animated.glb');
const size=data.readUInt32LE(12), gltf=JSON.parse(data.toString('utf8',20,20+size));
const buffers=[],offsets=new Map();
let length=0;
function copy(index,width){
  const a=gltf.accessors[index],view=gltf.bufferViews[a.bufferView];
  assert.equal(a.componentType,5126);
  assert.equal(a.type,['','SCALAR','','VEC3','VEC4'][width]);
  assert(!view.byteStride&&!a.sparse);
  if(!offsets.has(index)){
    const start=28+size+(view.byteOffset||0)+(a.byteOffset||0);
    const bytes=data.subarray(start,start+a.count*width*4);
    assert.equal(bytes.length,a.count*width*4);
    offsets.set(index,length/4);
    buffers.push(bytes);
    length+=bytes.length;
  }
  return offsets.get(index);
}
const clips=gltf.animations.map(({name,channels,samplers,extras})=>{
  let duration=0;
  const tracks=channels.map(({target,sampler})=>{
    const {input,output,interpolation='LINEAR'}=samplers[sampler];
    assert.equal(interpolation,'LINEAR');
    const {count,max}=gltf.accessors[input];
    assert.equal(count,gltf.accessors[output].count);
    duration=Math.max(duration,max[0]);
    assert(['rotation','translation'].includes(target.path));
    const width=target.path==='rotation'?4:3;
    return [gltf.nodes[target.node].name,width,count,copy(input,1),copy(output,width)];
  });
  return {name,duration,loop:extras.loop,tracks};
});
assert.equal(new Set(clips.map(c=>c.name)).size,106);
const json=Buffer.from(JSON.stringify(clips)),header=Buffer.alloc(4+Math.ceil(json.length/4)*4,32);
header.writeUInt32LE(header.length);
json.copy(header,4);
const output='www/assets/xc-motion.bin',packed=Buffer.concat([header,...buffers]);
if(check){
  assert.ok(fs.readFileSync(output).equals(packed),'Motion bank does not match the exported GLB');
}else fs.writeFileSync(output,packed);
console.log(clips.length,'clips,',length+header.length,'bytes');
