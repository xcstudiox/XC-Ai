import * as T from './vendor/three.module.js';
import {crossings} from './flight-blocks.js';

// Every 16 s the two quays change from stop to go. Cars queue behind the
// crosswalk before release, coasting the last few metres toward the next light.
export function signalPhase(time){
  const t=time%16;
  return {go:t>=4 && t<14,amber:t>=14,travel:t<=4?0:(t-4)/12-Math.sin((t-4)*Math.PI/6)/(2*Math.PI)};
}

// Elliptical sections for the jacket hem, waist, shoulder seam, jaw and hairline.
function profile(rows,segments=12){
  const pos=[],idx=[];
  for(let i=0;i<rows.length;i++){
    const [height,rx,rz,z=0,slope=0]=rows[i];
    for(let j=0;j<segments;j++){
      const angle=2*Math.PI*j/segments,c=Math.cos(angle);
      pos.push(Math.sin(angle)*rx,height+slope*c,z+c*rz);
      if(!i)continue;
      const a=(i-1)*segments+j,b=(i-1)*segments+(j+1)%segments;
      idx.push(a,b,a+segments,b,b+segments,a+segments);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();
  return geo;
}

export function streetLife(scene,settings,blocks){
  const obj=new T.Object3D(),c=new T.Color(),box=new T.BoxGeometry();
  const cabin=new T.CylinderGeometry(.38,.53,1,4,1,false,Math.PI*.25).scale(1.42,1,1.42);
  const wheel=new T.CylinderGeometry(.5,.5,1,9).rotateZ(Math.PI/2);
  function make(geo,n,mat){
    const mesh=new T.InstancedMesh(geo,mat,n);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
    mesh.count=0;
    scene.add(mesh);return mesh;
  }
  const enamel=new T.MeshStandardMaterial({roughness:.42,metalness:.34}),lit=new T.MeshBasicMaterial();
  const metal=make(box,2300,enamel),windows=make(cabin,288,new T.MeshStandardMaterial({metalness:.62,roughness:.16}));
  const tyres=make(wheel,960,new T.MeshLambertMaterial());
  const bulbs=make(box,1000,lit);
  const cloth=new T.MeshLambertMaterial();
  const bodies=make(profile([[-.5,0,0],[-.5,.42,.44],[-.42,.46,.49],[-.36,.446,.47],[-.21,.397,.43],
    [.02,.403,.436],[.21,.46,.505],[.36,.5,.454],[.43,.428,.37],[.5,.21,.269],[.5,0,0]]),460,cloth);
  const faces=make(profile([[-.5,0,0,.15],[-.45,.25,.27,.14],[-.27,.39,.411,.064],
    [-.07,.466,.51],[.15,.465,.497],[.35,.38,.41],[.48,0,0]]),280,cloth);
  const hair=make(profile([[-.09,.487,.506,-.025,.25],[.16,.514,.535,-.028,.08],[.34,.45,.46,-.03,.045],
    [.46,.336,.377,-.02],[.54,.18,.232],[.57,0,0]]),280,cloth);
  const detail=make(new T.SphereGeometry(.5,8,6),1900,cloth);
  const heads=make(new T.IcosahedronGeometry(.5,1),850,new T.MeshLambertMaterial());
  const limbs=make(new T.CapsuleGeometry(.5,.85,3,6).scale(1,.54,1),4600,new T.MeshLambertMaterial());
  const groups=[metal,windows,tyres,bulbs,bodies,heads,limbs,faces,hair,detail];
  const fleet=settings.street.slice(0,6).map((geo,i)=>{
    const m=make(geo,90,new T.MeshStandardMaterial({vertexColors:true,roughness:i===5?.87:.43,metalness:i===5?0:.24}));
    m.receiveShadow=true;m.castShadow=i>=4;groups.push(m);return m;
  });
  const dimensions=[[1.85,1.51,4.64],[2.01,1.8,4.84],[1.77,1.89,3.91],[2.52,3.15,10.1]];
  const leaves=fleet[5].material;
  leaves.onBeforeCompile=shader=>{
    shader.uniforms.breeze={value:0};leaves.userData.wind=shader.uniforms.breeze;
    shader.vertexShader='uniform float breeze;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.x+=.019*pow(position.y+.501,2.)*sin(1.75*breeze+instanceMatrix[3].z+position.x*3.);');
  };
  let pilot;
  function draw(mesh,color,x,y,z,w,h,d,yaw=0,pitch=0){
    if(mesh.count>=mesh.instanceMatrix.count)return;
    obj.position.set(x,y,z);obj.scale.set(w,h,d);obj.rotation.set(pitch,yaw,0,'YXZ');obj.updateMatrix();
    mesh.setMatrixAt(mesh.count,obj.matrix);mesh.setColorAt(mesh.count++,c.setHex(color));
  }
  const paint=[0x882f24,0xe4d9c5,0x255073,0x536b7e,0xb79b78,0x1b252f,0xbb853d,0x597169];
  const shirts=[0xbcccd8,0x753930,0x425473,0x212537,0xc7af74,0x1c5150];
  const skin=[0x995e43,0xe4ac84,0x72402c,0xb67d5e];
  const listener=new T.Vector3(),right=new T.Vector3(),audio={near:1e6,pan:0,park:1e6,wake:1e6};
  let pos,reach;
  function car(id,x,y,z,dir,cross=false){
    const distance=Math.hypot(pos.x-x,pos.z-z,pos.y-y);
    if(distance>reach)return;
    if(distance<audio.near){
      audio.near=distance;
      audio.pan=listener.set(x,y,z).sub(pos).normalize().dot(right);
    }
    const yaw=cross?Math.PI*.5*dir:dir===1?0:Math.PI,van=id%7===0;
    const x0=cross?dir:0,z0=cross?0:dir;
    // Long buses use the express lanes, clear of the short paired queues.
    const kind=Math.abs(x)>340&&id%9===0?3:id%6===2?2:id%3===0?1:0;
    if(distance<Math.min(settings.preset.detail,156)){
      const [w,h,d]=dimensions[kind];
      const tint=kind===0?[0xe9efff,0xb7ac99,0xfafbff,0x829397,0xc5d6ed][id%5]:0xffffff;
      draw(fleet[kind],tint,x,y+h*.5,z,w,h,d,yaw);
      for(const sign of [-1,1])for(const side of [-1,1]){
        const offset=w*.32*side,front=sign*d*.487;
        draw(bulbs,sign>0?0xffedcb:0xe23215,x+z0*offset+x0*front,y+h*.4,z-x0*offset+z0*front,.31,.085,.065,yaw);
      }
      return;
    }
    draw(metal,paint[id%paint.length],x,y+.56,z,1.83,.77,van?5.08:4.34,yaw);
    draw(windows,0x253645,x-x0*.24,y+1.18,z-z0*.24,1.64,van?.87:.68,van?4.16:2.86,yaw);
    draw(metal,paint[id%paint.length],x-x0*.24,y+(van?1.64:1.54),z-z0*.24,1.34,.105,van?3.27:2.15,yaw);
    for(const s of [-1,1]){
      const k=van?2.52:2.16;
      draw(bulbs,s>0?0xffebbc:0xef3a24,x+x0*s*k,y+.68,z+z0*s*k,1.53,.11,.12,yaw);
      if(distance<115){
        for(const side of [-1,1])draw(tyres,0x111418,x+z0*.87*side+x0*s*1.42,y+.33,z-x0*.87*side+z0*s*1.42,.22,.65,.65,yaw);
      }
    }
  }
  function person(id,x,z,y,heading,t){
    const dist=Math.hypot(x-pos.x,z-pos.z,pos.y-y);
    const startle=(1-T.MathUtils.smoothstep(dist,2,13))*Math.min(1,pilot.impact*4+pilot.speed*.04+(pilot.combat?.kick||0));
    const sep=x-pos.x;
    if(Math.abs(sep)<1.25&&dist<3.5)x+=Math.sign(sep||1)*(1.25-Math.abs(sep))*(1-T.MathUtils.smoothstep(dist,1,3.5));
    const phase=t*(4.8+id%4*.12)+id*3.23;
    const height=y+.982+Math.cos(phase*2)*.017-.16*startle;
    const top=shirts[id%shirts.length];
    const a=Math.cos(heading),b=Math.sin(heading);
    const close=dist<36,face=skin[id%skin.length],pants=[0x222936,0x353d45,0x364e6b,0x584b44][id%4];
    const width=.404+.021*(id%4),tall=.615+.018*(id%5),hy=height+tall+.046;
    const twist=heading+.085*Math.sin(phase+.41),hx=x+b*.034,hz=z+a*.034;
    draw(bodies,top,x,height+.215,z,width,tall,.304,twist,.058+.26*startle);
    draw(heads,pants,x,height-.072,z,.374,.256,.271,heading);
    if(close){
      draw(faces,face,hx,hy,hz,.211,.269,.236,heading);
      const tone=[0x241a17,0x443129,0x8b6847,0x282327][id%4];
      if(id%7!==1)draw(hair,tone,hx,hy,hz,.215,.29,.243,heading);
      if(id%5===1)draw(detail,tone,hx-b*.121,hy+.064,hz-a*.121,.129,.146,.154,heading);
      draw(limbs,face,x,hy-.136,z,.127,.236,.128,heading);
      draw(detail,face,hx+b*.112,hy-.014,hz+a*.112,.039,.059,.066,heading);
      draw(detail,0x423231,hx+b*.111,hy-.061,hz+a*.111,.052,.007,.012,heading);
      if(id%3===0){
        draw(detail,0x293647,x-b*.167,height+.207,z-a*.167,.331,.466,.208,twist);
        draw(detail,0x1b2434,x-b*.245,height+.144,z-a*.245,.287,.216,.084,twist);
      }
    }else draw(heads,face,hx,hy,hz,.22,.287,.241,heading);
    for(const s of [-1,1]){
      const swing=Math.sin(phase)*s;
      const px=x+a*.092*s,pz=z-b*.092*s;
      if(close){
        draw(detail,face,hx+a*.096*s,hy-.013,hz-b*.096*s,.04,.072,.056,heading);
        draw(detail,0x251d1a,hx+a*.042*s+b*.109,hy+.005,hz-b*.042*s+a*.109,.026,.011,.018,heading);
        if(id%3===0)draw(limbs,0x243042,x+a*.139*s+b*.095,height+.339,z-b*.139*s+a*.095,.048,.349,.064,twist,.13);
      }
      const knee=.14+Math.max(0,Math.cos(phase)*s)*.67+startle*.79;
      const thigh=-swing*.36-knee*.5;
      let offset=0,level=height-.073;
      for(const angle of [thigh,thigh+knee]){
        const dz=-Math.sin(angle)*.211,dy=Math.cos(angle)*.211;
        const leg=angle===thigh?.182:.148;
        draw(limbs,pants,px+b*(offset+dz),level-dy,pz+a*(offset+dz),leg,.51,leg,heading,angle);
        offset+=2*dz;level-=2*dy;
      }
      let ax=x+a*width*.47*s,az=z-b*width*.47*s;
      level=height+.48;
      for(const angle of [swing*.37-startle*1.14,swing*.37-.42-startle*1.76]){
        const dz=-Math.sin(angle)*.16,dy=Math.cos(angle)*.16;
        draw(limbs,top,ax+b*dz,level-dy,az+a*dz,.13,.37,.13,heading,angle);
        ax+=b*dz*2;az+=a*dz*2;level-=2*dy;
      }
      if(close)draw(detail,face,ax,level-.037,az,.081,.174,.105,heading);
      draw(heads,0x161923,px+b*(offset+.045),Math.max(y+.074,height-.923+.09*Math.max(0,knee-.22)),pz+a*(offset+.045),.148,.143,.294,heading);
    }
  }
  const wrap=(v,len)=>((v%len)+len)%len;
  let previous=-1;
  return (time,position,camera,day,owner)=>{
    pilot=owner;
    // Traffic follows elapsed time. Only rebuild its transform buffers when due.
    if(time>=previous&&time-previous<1/(settings.preset.pixels<1000000?30:60))return audio;
    previous=time;
    pos=position;reach=Math.min(settings.preset.horizon,610);
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    audio.near=audio.park=audio.wake=1e6;audio.pan=0;
    for(const g of groups)g.count=0;
    if(leaves.userData.wind)leaves.userData.wind.value=time;
    for(const {x,z,h,base,r} of blocks.avenues)if(Math.hypot(x-pos.x,z-pos.z)<settings.preset.near)
      draw(fleet[5],0xf5fff2,x,base+h*.5,z,2.23*r,h,2.02*r,z);
    for(const {x,z,side} of blocks.stops)if(Math.hypot(x-pos.x,z-pos.z)<settings.preset.detail)
      draw(fleet[4],0xffffff,x,4.1,z,4.38,2.76,1.56,side*Math.PI*.5);
    const phase=signalPhase(time);
    for(const bank of [-1,1]){
      for(let i=0;i<17;i++){
        const cross=188-i*88;
        if(Math.hypot(bank*56-pos.x,cross-pos.z,pos.y-3)<settings.preset.detail){
          const cycle=wrap(time,32),u=cycle%16;
          const d=cycle<16?1:-1;
          if(u<4)person(300+i,bank*(56.1+d*(u/4-.5)*10.5),cross,2.59,bank*d*Math.PI*.5,time*1.65);
        }
        for(const d of [-1,1]){
          const x=bank*(56.1+1.71*d),z=cross-7*d;
          if(Math.hypot(x-pos.x,z-pos.z)<reach*.73){
            const pole=bank*(56.1+5*d);
            draw(metal,0x38414c,pole,4.79,z,.107,4.45,.107);
            draw(metal,0x222934,pole,6.64,z,.48,1.32,.38);
            const amber=phase.amber;
            draw(bulbs,phase.go?0x4bdf92:amber?0xffc358:0xff3a24,pole,6.64+(phase.go?-.39:amber?0:.39),z-.21*d,.29,.28,.09);
          }
          for(let n=0;n<2;n++){
            const advance=(Math.floor(time/16)+phase.travel)*88;
            const pz=wrap(z-d*n*6.7+advance*d+1240,1496)-1240;
            car(i*7+n+(d+1)*2+(bank+1),x,2.55,pz,d);
          }
        }
      }
      for(let i=0;i<55;i++){
        const d=i%2?1:-1;
        car(i+31,bank*(363+d*(i%4<2?2.36:5.92)),9.49,wrap(i*183+time*d*(i%4<2?25:31),1510)-1255,d);
      }
      // Walkers follow opposing lanes on both promenades and park paths.
      for(let i=0;i<114;i++){
        const d=i%2?1:-1;
        const pz=wrap(i*97.345+d*time*(1.19+i%5*.12),1500)-1250;
        const x=bank*(i%3===0?62.63:48.75+d*.68);
        if(Math.hypot(x-pos.x,pz-pos.z,pos.y-3)<settings.preset.detail)
          person(i+(bank+1),x,pz,2.73,d>0?0:Math.PI,time);
      }
    }
    for(let j=0;j<crossings.length;j++)for(let n=0;n<6;n++){
      const d=n%2?1:-1,x=wrap(n*51+time*d*11.2,250)-125;
      car(133+j+n,x,9.74-Math.max(0,Math.abs(x)-53)*7.22/72,crossings[j]+1.77*d,d,true);
    }
    for(const {x,z} of blocks.parks){
      const dist=Math.hypot(x-pos.x,z-pos.z,pos.y-3);
      audio.park=Math.min(audio.park,dist);
      if(dist>95)continue;
      for(let i=0;i<3;i++){
        const u=wrap(time*1.16+i*10+z,52);
        person(i+10,x,z+Math.abs(u-26)-13,2.83,u<26?Math.PI:0,time);
      }
    }
    // Water taxis keep to the navigation channel and pass below the bridges.
    for(let i=0;i<8;i++){
      const d=i%2?1:-1,z=wrap(i*203+time*d*7,1590)-1290,x=d*(20+Math.sin(time*.08+i)*2.5);
      audio.wake=Math.min(audio.wake,Math.hypot(x-pos.x,z-pos.z,pos.y));
      if(Math.abs(pos.z-z)>reach)continue;
      const y=.37+.13*Math.sin(time*2.6+i);
      draw(windows,0x21414e,x,y,z,3.85,1.6,12,0,Math.PI);
      draw(metal,0xdbd8bd,x,y+.82,z,3.85,.29,11);
      draw(windows,0x2f5061,x,y+1.63,z,3.32,1.38,7.64);
      draw(metal,0xf1eee9,x,y+2.33,z,3.38,.17,7.51);
      draw(bulbs,0xffd69a,x,y+2.41,z,1,.17,1);
    }
    for(const mesh of groups){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      for(const attribute of [mesh.instanceMatrix,mesh.instanceColor]){
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0,mesh.count*attribute.itemSize);
        attribute.needsUpdate=true;
      }
    }
    lit.color.setScalar(.77+(1-day)*1.92);
    return audio;
  };
}
