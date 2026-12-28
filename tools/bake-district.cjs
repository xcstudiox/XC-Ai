// node tools/bake-district.cjs from the project root. Supply the two licensed
// source GLBs under release/flight-import. Only the game pack ships with XC.
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve('release/flight-import');
const decoder=path.join(dir,'three-draco.cjs');
fs.copyFileSync('node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js',decoder);
const chunks=[Buffer.from('XCD1')];

function bake(D,name,scale,tint){
  const b=fs.readFileSync(path.join(dir,name+'.glb'));
  const end=20+b.readUInt32LE(12);
  const gltf=JSON.parse(b.subarray(20,end).toString());
  const ext=gltf.meshes[0].primitives[0].extensions.KHR_draco_mesh_compression;
  const view=gltf.bufferViews[ext.bufferView];
  const start=end+8+(view.byteOffset||0);
  const geometry=new D.Mesh(), dc=new D.Decoder(), buf=new D.DecoderBuffer();
  buf.Init(new Int8Array(b.buffer,b.byteOffset+start,view.byteLength),view.byteLength);
  const status=dc.DecodeBufferToMesh(buf,geometry);
  if(!status.ok())throw Error(status.error_msg());
  const count=geometry.num_points(), faces=geometry.num_faces();
  const large=count>65535;
  const hdr=Buffer.alloc(8);hdr.writeUInt32LE(count);hdr.writeUInt32LE(faces,4);
  const vertices=Buffer.alloc(count*12);
  const offset=gltf.nodes[0].translation;
  for(const key of ['POSITION','NORMAL','COLOR_0']){
    const attr=dc.GetAttributeByUniqueId(geometry,ext.attributes[key]);
    const a=new D.DracoFloat32Array();
    dc.GetAttributeFloatForAllPoints(geometry,attr,a);
    const channels=attr.num_components();
    for(let i=0;i<count;i++)for(let k=0;k<3;k++){
      const v=a.GetValue(i*channels+k), p=i*12;
      if(key==='POSITION')vertices.writeInt16LE(Math.round((v+offset[k])*scale[k]),p+2*k);
      if(key==='NORMAL')vertices.writeInt8(Math.round(Math.max(-1,Math.min(1,v))*127),p+6+k);
      if(key==='COLOR_0')vertices.writeUInt8(Math.round(255*Math.min(1,Math.max(0,v*tint[k]))),p+9+k);
    }
    D.destroy(a);
  }
  const indices=Buffer.alloc(faces*(large?12:6)),face=new D.DracoInt32Array();
  for(let i=0;i<faces;i++){
    dc.GetFaceFromMesh(geometry,i,face);
    for(let k=0;k<3;k++)if(large)indices.writeUInt32LE(face.GetValue(k),i*12+k*4);
    else indices.writeUInt16LE(face.GetValue(k),i*6+k*2);
  }
  chunks.push(hdr,vertices,indices);
  console.log(name,count,'vertices,',faces,'triangles');
  for(const object of [face,dc,buf,geometry])D.destroy(object);
}

require(decoder)().then(D=>{
  if(process.argv.includes('--street')){
    for(const name of ['car-sedan-01','suv-minivan','kei-truck-01','japan-city-bus-01','bus-shelter-01','plane-tree-01','zakkyo-building-01'])
      bake(D,name,[3000,3000,3000],[1,1,1]);
    fs.writeFileSync('www/assets/street.bin',Buffer.concat(chunks));
    return;
  }
  bake(D,'glass-skyscraper-01',[6000,2000,6000],[.55,.79,1.18]);
  bake(D,'light-aircraft-cessna',[12000,12000,12000],[1,.94,.85]);
  fs.writeFileSync('www/assets/meridian.bin',Buffer.concat(chunks));
}).catch(err=>{console.error(err);process.exitCode=1;});
