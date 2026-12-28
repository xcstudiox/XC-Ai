import * as T from './vendor/three.module.js';

import {curtainWall} from './flight-city.js';

// Decoded offline, so no network permissions or WASM decoder needed in the game.
export function unpack(buffer,street=false){
  const view=new DataView(buffer);
  if(view.getUint32(0)!==0x58434431)throw Error('Invalid district data');
  let cursor=4;
  function geometry(scale){
    const count=view.getUint32(cursor,true),faces=view.getUint32(cursor+4,true);
    cursor+=8;
    const xyz=new Float32Array(count*3),normals=new Int8Array(count*3),rgb=new Uint8Array(count*3);
    for(let i=0;i<count;i++,cursor+=12)for(let k=0;k<3;k++){
      xyz[i*3+k]=view.getInt16(cursor+2*k,true)/scale[k];
      normals[i*3+k]=view.getInt8(cursor+6+k);
      rgb[i*3+k]=view.getUint8(cursor+9+k);
    }
    const g=new T.BufferGeometry();
    const type=count>65535?Uint32Array:Uint16Array;
    const source=cursor%type.BYTES_PER_ELEMENT?new type(buffer.slice(cursor,cursor+faces*3*type.BYTES_PER_ELEMENT)):new type(buffer,cursor,faces*3);
    g.setIndex(new T.BufferAttribute(source,1));
    cursor+=faces*3*type.BYTES_PER_ELEMENT;
    g.setAttribute('position',new T.BufferAttribute(xyz,3));
    g.setAttribute('normal',new T.BufferAttribute(normals,3,true));
    g.setAttribute('color',new T.BufferAttribute(rgb,3,true));
    return g;
  }
  if(street)return Array.from({length:7},()=>{
    const g=geometry([3000,3000,3000]);g.computeBoundingBox();
    const size=g.boundingBox.getSize(new T.Vector3()),center=g.boundingBox.getCenter(new T.Vector3());
    return g.translate(-center.x,-center.y,-center.z).scale(1/size.x,1/size.y,1/size.z);
  });
  return [geometry([6000,2000,6000]),geometry([12000,12000,12000])];
}

export async function streetAssets(signal){
  const res=await fetch('./assets/street.bin',{signal});
  if(!res.ok)throw Error('Street pack '+res.status);
  return unpack(await res.arrayBuffer(),true);
}

function waterfront(scene,sea){
  const girder=[],lamps=[],strips=[],decks=[],paint=[],spans=[-208,-516,-824,122];
  // Cable-stayed crossings, a low deck, twin support pylons and a clear centerline.
  for(const z of spans){
    // Transverse expansion joints, scuppers and a shadow line below the parapet.
    for(let x=-48;x<=48;x+=16){
      girder.push([x,9.74,z,.065,.012,7.42]);
      for(const s of [-1,1]){
        girder.push([x,8.14,z+3.6*s,.26,1.72,.29]);
        paint.push([x,10.27,z+3.63*s,.46,.21,.028]);
      }
    }
    for(const s of [-1,1])girder.push([0,8.05,z+3.1*s,106,.66,.58]);
    girder.push([0,8.94,z,106,1.36,8]);
    decks.push([0,9.652,z,106,.156,7.58]);
    for(let x=-50;x<=50;x+=6)paint.push([x,9.748,z,3.29,.029,.14]);
    for(const s of [-1,1])paint.push([0,9.748,z+s*3.39,105,.028,.11]);
    for(const s of [-1,1]){
      girder.push([s*41,17,z,2,58,3.5]);
      lamps.push([s*41,46.3,z,.75,.86,1.1]);
      strips.push([s*41,31,z+1.8,.29,29,.12]);
      for(let i=1;i<=11;i++){
        const a=s*(41-i*3.35),b=45-i*1.14;
        const dx=a-41*s,dy=10-b;
        girder.push([(41*s+a)/2,(b+10)/2,z,.136,Math.hypot(dx,dy),.136,-Math.atan2(dx,dy)]);
      }
      for(let x=-50;x<=50;x+=5)lamps.push([x,10,z+s*3.85,.47,.39,.3]);
      strips.push([0,8.65,z+s*4,106,.2,.14]);
    }
  }
  for(const s of [-1,1]){
    for(const z of spans){
      const tilt=-s*Math.atan2(7.22,72);
      decks.push([s*89,5.62,z,Math.hypot(72,7.22),1,8,tilt]);
      for(const edge of [-1,1]){
        girder.push([s*89,6.55,z+edge*3.78,72.2,.83,.29,tilt]);
        if(s>0)girder.push([0,10.13,z+edge*3.77,105,.82,.23]);
        for(let j=0;j<10;j++){
          const xx=56+j*7;
          lamps.push([s*xx,10.61-(xx-53)*7.22/72,z+edge*3.76,.22,.18,.26]);
        }
      }
      for(let j=0;j<4;j++){
        const x=62+j*16,h=6.25-(x-53)*7.22/72;
        girder.push([s*x,2.5+h*.5,z,2,h,5]);
      }
    }
    girder.push([s*47.24,3.46,-500,.12,.12,1540]);
    strips.push([s*47,1.91,-500,.45,.19,1540]);
    for(let j=0;j<152;j++){
      const z=260-j*10;
      lamps.push([s*47.24,3.24,z,.24,.83,.34]);
      girder.push([s*47.24,3.07,z,.32,.77,.37]);
      if(j%5===0){
        girder.push([s*46.5,.84,z,1.4,2.5,3]);
        lamps.push([s*45.8,2,z,.3,.24,2]);
      }
    }
  }
  const box=new T.BoxGeometry(),transform=new T.Object3D();
  function batch(data,material){
    const m=new T.InstancedMesh(box,material,data.length);
    data.forEach(([x,y,z,w,h,d,angle=0],i)=>{
      transform.position.set(x,y,z);
      transform.rotation.z=angle;
      transform.scale.set(w,h,d);
      transform.updateMatrix();m.setMatrixAt(i,transform.matrix);
    });
    m.receiveShadow=true;m.castShadow=data===girder || data===decks;
    scene.add(m);
  }
  batch(girder,new T.MeshStandardMaterial({color:0x8ea0b8,roughness:.32,metalness:.48}));
  batch(lamps,new T.MeshBasicMaterial({color:0xffbe65}));
  batch(strips,new T.MeshBasicMaterial({color:0xb2d5df}));
  batch(decks,new T.MeshLambertMaterial({color:0x28303a}));
  batch(paint,new T.MeshLambertMaterial({color:0xd4c5a4}));
  const blocks=sea.userData.collision;
  sea.userData.collision=p=>blocks(p)||spans.some(z=>{
    const x=Math.abs(p.x),dz=Math.abs(p.z-z);
    return (x>=53 && x<126 && dz<5 && Math.abs(p.y-(8.85-(x-53)*7.22/72))<1.93) || x<54 && ((dz<5 && p.y>6.78 && p.y<10.8) ||
      (dz<2.76 && x<43 && x>39 && p.y<47) ||
      (dz<1.2 && x>3 && x<41 && p.y>9 && p.y<14+.81*x));
  });
}

function slipstream(scene) {
  const count=128,pts=new Float32Array(count*6);
  const travel=new T.Vector3(),inverse=new T.Quaternion();
  const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const g=new T.BufferGeometry(),attr=new T.BufferAttribute(pts,3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',attr);
  const streaks=new T.LineSegments(g,new T.LineBasicMaterial({
    color:0xd5eeff,transparent:true,depthWrite:false,blending:T.AdditiveBlending
  }));
  streaks.frustumCulled=false;
  scene.add(streaks);
  return (t,p,camera)=>{
    const pressure=T.MathUtils.smoothstep(p.speed,34,229);
    streaks.visible=pressure>.002 && !reduced;
    if(!streaks.visible)return;
    streaks.position.copy(camera.position);
    streaks.quaternion.copy(camera.quaternion);
    streaks.material.opacity=.066+.193*pressure;
    travel.copy(p.vel).normalize().negate().applyQuaternion(inverse.copy(camera.quaternion).invert());
    const length=.38+pressure*1.48;
    for(let i=0;i<count;i++){
      const r=2.3+(i*2.79)%4,theta=i*2.39996;
      const x=r*Math.cos(theta),y=r*Math.sin(theta);
      const z=-18+(i*4.56+p.distance*(.32+i%7*.014))%18;
      const dx=x+travel.x*(z+10),dy=y+travel.y*(z+10);
      attr.setXYZ(i*2,dx,dy,z);
      attr.setXYZ(i*2+1,dx+travel.x*length,dy+travel.y*length,z+travel.z*length);
    }
    attr.needsUpdate=true;
  };
}

export async function district(scene,sea,signal){
  waterfront(scene,sea);
  const rush=slipstream(scene);
  const response=await fetch('./assets/meridian.bin',{signal});
  if(!response.ok)throw Error('District data unavailable');
  const buffer=await response.arrayBuffer();
  if(signal.aborted)return;
  const [tower,airframe]=unpack(buffer),lots=sea.userData.lots;
  const glass=new T.MeshStandardMaterial({vertexColors:true,roughness:.23,metalness:.52});
  const towers=new T.InstancedMesh(tower,glass,lots.length);
  towers.castShadow=towers.receiveShadow=true;
  towers.frustumCulled=false;
  const skyline=new T.InstancedMesh(new T.BoxGeometry(),curtainWall(sea.userData.lighting),lots.length);
  skyline.frustumCulled=false;
  const retail=new T.InstancedMesh(sea.userData.settings.street[6],new T.MeshStandardMaterial({
    vertexColors:true,roughness:.54,metalness:.14
  }),lots.length);
  retail.frustumCulled=false;retail.castShadow=retail.receiveShadow=true;scene.add(retail);
  let lotId=0;
  for(const site of lots){
    if(lotId++%3===1)site.retail=new T.Matrix4().makeRotationY(site.x>0?-Math.PI/2:Math.PI/2)
      .scale(new T.Vector3(site.w,site.h-2.72,site.w)).setPosition(site.x,site.h/2+1.36,site.z);
    const {w,h,x,z}=site;
    site.close=new T.Matrix4().makeScale(w/8,h/26.91,w/9.525).setPosition(x,h/2,z);
    site.far=new T.Matrix4().makeScale(w,h,w).setPosition(x,h/2,z);
  }
  scene.add(towers,skyline);
  const planes=new T.InstancedMesh(airframe,new T.MeshStandardMaterial({
    vertexColors:true,roughness:.46,metalness:.31
  }),3);
  planes.frustumCulled=false;
  scene.add(planes);
  const tr=new T.Object3D();
  let lastX=Infinity,lastZ=Infinity,lastPreset;
  return {update(time,pilot,camera){
    if(lastPreset!==sea.userData.settings.preset || Math.hypot(lastX-pilot.pos.x,lastZ-pilot.pos.z)>12){
      lastPreset=sea.userData.settings.preset;
      lastX=pilot.pos.x;lastZ=pilot.pos.z;
      retail.count=towers.count=skyline.count=0;
      for(const site of lots){
        if(site.retail&&Math.hypot(lastX-site.x,lastZ-site.z)<lastPreset.detail)retail.setMatrixAt(retail.count++,site.retail);
        else if(Math.hypot(lastX-site.x,lastZ-site.z)<sea.userData.settings.preset.near)towers.setMatrixAt(towers.count++,site.close);
        else if(Math.hypot(lastX-site.x,lastZ-site.z)<lastPreset.horizon+75)skyline.setMatrixAt(skyline.count++,site.far);
      }
      retail.instanceMatrix.needsUpdate=towers.instanceMatrix.needsUpdate=skyline.instanceMatrix.needsUpdate=true;
    }
    for(let i=0;i<3;i++){
      const a=time*(.109+i*.013)+2.87*i;
      tr.position.set(388*Math.sin(a),174+12*Math.sin(a*2)+i*23,-475-466*Math.cos(a));
      tr.rotation.set(.02,Math.atan2(388*Math.cos(a),466*Math.sin(a)),-.28,'YXZ');
      tr.scale.setScalar(4.15);
      tr.updateMatrix();planes.setMatrixAt(i,tr.matrix);
    }
    planes.instanceMatrix.needsUpdate=true;
    rush(time,pilot,camera);
  }};
}
