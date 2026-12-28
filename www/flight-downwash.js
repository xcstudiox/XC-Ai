import * as T from './vendor/three.module.js';
import {ground,meadow} from './flight-region.js';

// A rolling 5 x 5 tile cache. Grass follows the same triangular surface as
// the feet and bends under both wind and the projected exhaust footprint.
export function downwash(scene,settings,parks,tex){
  const positions=[],colors=[],phase={value:0},jet={value:new T.Vector4()};
  for(let i=0;i<5;i++){
    const a=i*2.4,x=Math.sin(a)*.063,z=Math.cos(a)*.063,h=.105+i*.019;
    const r=Math.cos(a)*.013,d=Math.sin(a)*.013;
    positions.push(x-r,0,z+d,x+r,0,z-d,x*1.8,h,z*1.8);
    colors.push(.035,.063,.019,.069,.092,.021,.148,.216,.057);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  const green=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true});
  green.onBeforeCompile=s=>{
    s.uniforms.windTime=phase;s.uniforms.plume=jet;
    s.vertexShader='uniform float windTime;uniform vec4 plume;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 origin=instanceMatrix[3].xyz;
      vec2 delta=origin.xz-plume.xz;
      float f=plume.w*(1.-smoothstep(0.,4.,length(delta)))*(1.-smoothstep(2.,7.,abs(origin.y-plume.y)));
      vec2 wind=vec2(sin(windTime*2.+origin.x*.38+origin.z*.81),cos(windTime*1.31+origin.z*.68));
      transformed.xz+=position.y*(wind*.22+delta*.83*f);
      transformed.y*=1.-f*.6;
    `);
  };
  const tiles=Array.from({length:25},()=>{
    const m=new T.InstancedMesh(geo,green,640);
    m.count=0;m.visible=false;m.receiveShadow=true;scene.add(m);
    return {m,key:''};
  });
  const obj=new T.Object3D();
  function fill(tile,ix,iz,n){
    const key=ix+'/'+iz+'/'+n;
    if(tile.key===key){tile.m.visible=!!tile.m.count;return;}
    tile.key=key;
    const m=tile.m;m.count=0;
    const x0=ix*9,z0=iz*9;
    const city=Math.abs(x0)<430&&z0>-1290&&z0<260;
    const plots=city?parks.filter(p=>Math.abs(x0+4.5-p.x)<18&&Math.abs(z0+4.5-p.z)<22):null;
    let seed=ix*17137+iz*6311;
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    if(city?plots.length:ground(x0+4.5,z0+4.5)>3){
      for(let j=0;j<n;j++){
        const x=x0+rand()*9,z=z0+rand()*9;
        let y=2.785;
        if(city){
          if(!plots.some(p=>Math.abs(x-p.x)<13&&Math.abs(z-p.z)<16.7&&Math.abs(x-p.x)>1.32&&
            Math.abs(z-p.z)>1.26&&(!p.court||x>p.x||z>p.z)))continue;
        }else{
          y=ground(x,z);
          if(y<4||y>113||!meadow(x,z)||Math.abs(y-ground(x+.3,z))>.19)continue;
        }
        obj.position.set(x,y-.017,z);obj.rotation.y=rand()*Math.PI*2;
        obj.scale.set(1.42,.72+rand()*(city?.5:1.1),1.42);obj.updateMatrix();
        m.setMatrixAt(m.count++,obj.matrix);
      }
    }
    m.visible=m.count>0;
    if(m.visible){m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();}
  }
  const map=tex(64,64,c=>{
    const g=c.createRadialGradient(32,32,1,32,32,30);
    g.addColorStop(0,'#ffffffb0');g.addColorStop(1,'#ffffff00');c.fillStyle=g;c.fillRect(0,0,64,64);
  });
  const dust=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map,transparent:true,color:0xc2b7a0,opacity:.21,depthWrite:false
  }),64);
  scene.add(dust);dust.frustumCulled=false;
  const motes=Array.from({length:64},()=>({p:new T.Vector3(),v:new T.Vector3(),age:1}));
  let next=0,carry=0;
  return (t,dt,p,camera,floor)=>{
    const pos=p.pos,base=floor(pos),above=pos.y-base;
    const force=base>0?(1-T.MathUtils.smoothstep(above,1.4,5))*Math.min(1,p.impact*2+(1-p.touch)*(.29+p.speed*.045)):0;
    phase.value=t;jet.value.set(pos.x,pos.y,pos.z,force);
    const n=settings.preset.pixels<1000000?180:settings.preset.pixels<2200000?410:640;
    if(base&&above<25&&pos.y-ground(pos.x,pos.z)<28){
      const cx=Math.floor(pos.x/9),cz=Math.floor(pos.z/9);
      for(let i=cx-2;i<=cx+2;i++)for(let j=cz-2;j<=cz+2;j++)
        fill(tiles[((i%5+5)%5)*5+(j%5+5)%5],i,j,n);
    }else for(const tile of tiles)tile.m.visible=false;
    carry+=dt*force*105;
    while(carry>=1){
      const m=motes[next++%64],a=Math.random()*6.283;
      m.p.set(pos.x,base+.11,pos.z);
      m.v.set(Math.sin(a),.055+Math.random()*.19,Math.cos(a)).multiplyScalar(2+Math.random()*5);
      m.age=0;carry--;
    }
    dust.count=0;
    for(const m of motes)if(m.age<1){
      m.age=Math.min(1,m.age+dt*1.63);m.p.addScaledVector(m.v,dt);
      obj.position.copy(m.p);obj.quaternion.copy(camera.quaternion);
      const s=Math.sin(Math.PI*m.age)*1.65;
      obj.scale.set(s,s*.56,1);obj.updateMatrix();dust.setMatrixAt(dust.count++,obj.matrix);
    }
    dust.visible=!!dust.count;
    if(dust.visible)dust.instanceMatrix.needsUpdate=true;
  };
}
