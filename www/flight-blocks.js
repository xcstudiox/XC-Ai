import {makeContact} from './flight-contact.js';
import {region,district,landHit,landFloor} from './flight-region.js';
import * as T from './vendor/three.module.js';
import {canopy} from './flight-foliage.js';

export const crossings=[-208,-516,-824,122];
export const quay=47,edge=375;
export function surface(x,z){
  if(Math.abs(z+500)>770 || Math.abs(x)<47 || Math.abs(x)>375)return 0;
  const sx=Math.abs(x);
  if(sx<=51)return 2.72;
  const row=Math.round((sx-76)/35),block=Math.round((210-z)/44);
  const curb=row>=0 && row<8 && Math.abs(sx-76-row*35)<=14.45 &&
      block>=0 && block<34 && block!==2 && Math.abs(z-210+block*44)<=18;
  return curb?2.72:2.5;
}
function rng(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
function plan(points) {
  const s=new T.Shape(points.map(([x,z])=>new T.Vector2(x,-z)));
  const g=new T.ExtrudeGeometry(s,{depth:1,steps:1,bevelEnabled:false});
  g.rotateX(-Math.PI/2);g.translate(0,-.5,0);
  return g;
}
// Keep texel size constant on instanced modules of different dimensions.
function finish(maps,size,color) {
  const mat=new T.MeshStandardMaterial({...maps,color,roughness:1,metalness:1});
  mat.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
      vec2 metre=abs(normal.y)>.5?p.xz:vec2(dot(p.xz,vec2(normal.z,-normal.x)),p.y);
      vMapUv=vNormalMapUv=vAoMapUv=vRoughnessMapUv=vMetalnessMapUv=metre/`+size.toFixed(2)+';');
  };
  mat.customProgramCacheKey=()=>'street'+size;
  return mat;
}

export function buildDistrict(scene,sea,sky,settings,signal,wall){
  const {asphalt,concrete,brick}=sky.assets;
  const box=new T.BoxGeometry(),oct=plan([[-.36,-.5],[.36,-.5],[.5,-.36],[.5,.36],[.36,.5],[-.36,.5],[-.5,.36],[-.5,-.36]]);
  const wing=plan([[-.5,-.5],[.5,-.5],[.5,.04],[.08,.04],[.08,.5],[-.5,.5]]);
  const atrium=plan([[-.5,-.5],[.5,-.5],[.5,.5],[.16,.5],[.16,.13],[-.16,.13],[-.16,.5],[-.5,.5]]);
  const drum=new T.CylinderGeometry(.5,.5,1,20);
  const steel=new T.MeshStandardMaterial({color:0x647286,metalness:.47,roughness:.34});
  const roof=new T.MeshStandardMaterial({color:0x414c54,metalness:.34,roughness:.49});
  const cast=finish(concrete,5.8,0xd1d2cb),slab=finish(concrete,3.7,0xadaeac);
  const glazing=wall(sky),masonry=wall(sky,true);
  const lamp=new T.MeshBasicMaterial({color:0xffd595});
  const red=new T.MeshBasicMaterial({color:0xff562a});
  const enamel=new T.MeshStandardMaterial({color:0x91725b,metalness:.38,roughness:.49});
  const treeParts=canopy(rng(55183)),leaves=treeParts.leaf;
  const pavementLight=new T.ShaderMaterial({
    depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    uniforms:{day:sky.uniforms.daylight},
    vertexShader:'varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 v;uniform float day;void main(){float f=max(0.,1.-2.*length(v));gl_FragColor=vec4(.96,.72,.43,f*f*.39*(1.-day));}'
  });
  // One mipmapped turf tile for distant lawns and the soil beneath blades.
  const lawn=new Uint8Array(512*512*4),noise=rng(1777);
  for(let i=0;i<512*512;i++){
    const x=(i%512)*Math.PI/256,z=(i>>9)*Math.PI/256;
    const patch=Math.sin(3*x+Math.cos(4*z))*Math.cos(5*z-x)+.54*Math.sin(17*z+3*x+Math.sin(13*x));
    const d=(noise()-.5)*29+patch*9+4*Math.sin(z*16);
    lawn.set([76+d,94+d,48+d*.71,255],i*4);
  }
  const turf=new T.DataTexture(lawn,512,512);
  turf.generateMipmaps=true;turf.minFilter=T.LinearMipmapLinearFilter;turf.magFilter=T.LinearFilter;
  turf.colorSpace=T.SRGBColorSpace;turf.wrapS=turf.wrapT=T.RepeatWrapping;turf.repeat.set(2,2.5);turf.needsUpdate=true;
  const palette={
    glass:[oct,glazing,1],terrace:[wing,masonry,1],yard:[atrium,masonry,1],stone:[box,masonry,1],
    round:[drum,wall(sky,false,true),1],pier:[box,cast,1],rail:[box,steel],bronze:[box,enamel],coping:[oct,cast],
    cap:[box,roof,1],trim:[box,slab],street:[box,finish(asphalt,5.4,0x8b9198)],
    brick:[box,finish(brick,4.4,0xc9b0a1)],walk:[box,slab],light:[box,lamp],beacon:[box,red],
    stripe:[box,new T.MeshLambertMaterial({color:0xd8d5be})],
    leaf:[leaves,treeParts.bright,1],shade:[leaves,treeParts.dark],
    pool:[new T.PlaneGeometry().rotateX(-Math.PI/2),pavementLight],
    trunk:[new T.CylinderGeometry(.36,.54,1,6),new T.MeshLambertMaterial({color:0x614730})],
    park:[box,new T.MeshLambertMaterial({map:turf})],
    pitch:[box,new T.MeshLambertMaterial({color:0x456e71})],
    canopy:[box,new T.MeshStandardMaterial({color:0x43657c,roughness:.22,metalness:.53})]
  };
  const ao=new T.ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    vertexShader:`varying vec2 edge;void main(){
      edge=position.xz;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
    }`,fragmentShader:`varying vec2 edge;void main(){
      gl_FragColor=vec4(.012,.017,.036,.63*(1.-smoothstep(.305,.5,max(abs(edge.x),abs(edge.y)))));
    }`});
  palette.occlusion=[new T.PlaneGeometry().rotateX(-Math.PI/2),ao];
  const avenues=[],stops=[];
  const clusters=[],lots=sea.userData.lots=[],zone=new Map(),parks=[];
  function obstacle(x,z,w,d,h,type='building',base=-3){
    const pad=type==='tree'?.44:.87;
    const record={x,z,w:w*.5,d:d*.5,rx:w*.5+pad,rz:d*.5+pad,h,type,base};
    for(let a=Math.floor((x-w*.5-1)/32);a<=Math.floor((x+w*.5+1)/32);a++)
      for(let b=Math.floor((z-d*.5-1)/32);b<=Math.floor((z+d*.5+1)/32);b++){
        const k=a*1024+b;
        if(!zone.has(k))zone.set(k,[]);
        zone.get(k).push(record);
      }
  }
  function structures(p){return zone.get(Math.floor(p.x/32)*1024+Math.floor(p.z/32));}
  sea.userData.contact=makeContact(structures,surface,crossings);
  function hitsQuay(p){
    const deck=surface(p.x,p.z);
    return deck>0&&p.y<deck+1.12;
  }
  const inside=(b,p)=>Math.abs(b.x-p.x)<b.rx && Math.abs(b.z-p.z)<b.rz;
  sea.userData.collision=p=>landHit(p)||hitsQuay(p)||
    !!structures(p)?.some(b=>inside(b,p)&&p.y>b.base-1.12&&p.y<b.h+1.12);
  sea.userData.floor=p=>{
    let h=Math.max(landFloor(p),surface(p.x,p.z));
    const list=structures(p);
    if(list)for(const b of list)if(b.type!=='tree'&&inside(b,p)&&p.y>=b.h+.95)h=Math.max(h,b.h);
    const x=Math.abs(p.x);
    for(const z of crossings)if(Math.abs(p.z-z)<4.6 && x<125){
      const deck=9.73-Math.max(0,x-53)*7.22/72;
      if(p.y>deck+.6)h=Math.max(h,deck);
    }
    return h;
  };
  // Each chunk owns packed instance transforms at three distance bands.
  // GPU buffers are allocated on entry and released when a band leaves range.
  function chunk(x,z,rx,rz){
    const levels=[new Map(),new Map(),new Map()];
    clusters.push({x,z,rx,rz,levels,live:[null,null,null]});
    return (level,kind,x,y,z,w,h,d,angle=0)=>{
      const entries=levels[level];
      if(!entries.has(kind))entries.set(kind,[]);
      entries.get(kind).push(x,y,z,w,h,d,angle);
    };
  }
  function tree(add,rnd,x,z,base=2.75){
    const h=3.4+rnd()*4.5,r=1.65+rnd()*1.46;
    if(settings.street&&Math.abs(x)<52){
      avenues.push({x,z,h,base,r});
      obstacle(x,z,.58,.58,base+h*.94,'tree',base);
      add(2,'occlusion',x,base+.026,z,4.1,1,4.1);
      // Consume the same seed sequence as a grove tree to preserve the city layout.
      for(let j=0;j<5;j++)rnd();
      return;
    }
    add(1,'trunk',x,base+h*.29,z,.265,h*.58,.265);
    obstacle(x,z,.58,.58,base+h*.94,'tree',base);
    add(1,rnd()<.38?'shade':'leaf',x,base+h*.74,z,r*2.31,h*.95,r*2.11,rnd()*6);
    for(let j=0;j<3;j++)add(2,j===0?'shade':'leaf',x+Math.sin(j*2.1)*r*.58,base+h*(.55+.17*rnd()),z+Math.cos(j*2.1)*r*.58,r*1.45,h*.62,r*1.63);
    add(2,'occlusion',x,base+.026,z,4.1,1,4.1);
  }
  function garden(add,rnd,x,z){
    parks.push({x,z});
    add(0,'park',x,2.752,z,27,.06,34);
    add(0,'walk',x,2.795,z,2.2,.032,34);
    add(0,'walk',x,2.797,z,27,.042,1.98);
    if(rnd()<.44){
      parks[parks.length-1].court=true;
      add(0,'pitch',x-6.8,2.81,z-7.9,10,.09,12.9);
      for(const k of [-1,1]){
        add(1,'stripe',x-6.8+k*4.33,2.87,z-7.9,.10,.018,11.6);
        add(1,'stripe',x-6.8,2.87,z-7.9+k*5.8,8.7,.018,.11);
      }
      add(1,'rail',x-6.8,3.22,z-7.9,9,.72,.047);
    }
    for(let j=0;j<11;j++){
      const tx=x+(j%2?1:-1)*(5+rnd()*6),tz=z+(rnd()-.5)*28;
      if(tx<x&&tz<z)continue;
      tree(add,rnd,tx,tz,2.8);
    }
    for(const k of [-1,1]){
      add(2,'bronze',x+1.69*k,3.28,z+4*k,.55,.16,2);
      add(2,'cap',x+1.69*k,3,z+4*k,.26,.5,1.35);
    }
  }
  function tower(add,rnd,x,z,row,id){
    const k=Math.floor(rnd()*7),high=row>1 && row<7;
    const w=17+rnd()*8,d=20+rnd()*10,base=2.76;
    const peak=(.62+.38*Math.cos((z+row*7)*.024));
    const h=Math.round((15+(high?150:65)*(.33+peak*.68)*rnd()**1.44)/3.4)*3.4;
    const podium=Math.min(h*.36,5.1+rnd()*5),top=base+h;
    const type=k===0?'round':k===1?'yard':k===2?'terrace':k===3?'stone':'glass';
    const addBody=(kind,bottom,height,a,b,dx=0,dz=0)=>{
      add(0,kind,x+dx,bottom+height/2,z+dz,a,height,b);
      obstacle(x+dx,z+dz,a,b,bottom+height+.22);
    };
    add(0,'occlusion',x,2.745,z,w+7,1,d+7);
    addBody(k%2?'stone':'glass',base,podium,w,d);
    add(0,'trim',x,base+podium,z,w+.45,.4,d+.45);
    // Recessed plazas, retail frontage, mullions and colonnades.
    const s=Math.sign(x);
    for(let j=-2;j<=2;j++){
      add(1,'pier',x-s*(w/2+.54),base+podium*.47,z+j*d*.21,.52,podium*.94,.57);
      add(2,'light',x-s*(w/2+.6),base+podium-.47,z+j*d*.21,.3,.11,1.85);
    }
    add(1,k%2?'canopy':'bronze',x-s*(w/2+.88),base+podium-.22,z,1.95,.23,d*.94);
    const a=w*(k===0?.86:.91),b=k===0?a:d*.87;
    const split=k>=4 || h>65;
    const tiers=split?(k===6?3:2):1;
    let y=base+podium,cw=a,cd=b;
    for(let j=0;j<tiers;j++){
      const remain=top-y;
      const height=j===tiers-1?remain:remain*(j===0?.57:.59);
      const kind=j && (type==='yard'||type==='terrace')?'glass':type;
      addBody(kind,y,height,cw,cd);
      if(kind==='round'){
        for(let f=1;f*3.42<height;f+=2)add(1,'coping',x,y+f*3.42,z,cw+.17,.17,cd+.17);
      } else if(k===4 || k===6){
        for(let n=-1;n<=1;n++){
          add(1,k===4?'pier':'bronze',x+n*cw*.338,y+height*.5,z+cd*.5,.38,height,.46);
          add(1,'rail',x-s*cw*.5,y+height*.5,z+n*cd*.32,.35,height,.39);
        }
      } else if(k===2||k===3){
        for(let f=1;f*3.42<height;f++){
          const p=y+f*3.42;
          add(1,'trim',x-s*(cw*.5+.36),p,z,.98,.185,cd*.76);
          add(2,'rail',x-s*(cw*.5+.8),p+.52,z,.083,.85,cd*.76);
        }
      }
      y+=height;
      if(kind!=='round')add(0,kind==='glass'?'coping':'trim',x,y,z,cw+.31,.36,cd+.31);
      if(j<tiers-1){cw*=.77;cd*=.76;}
    }
    const pent=k===6?5:2.25;
    add(0,'cap',x,top+pent*.5,z,cw*.54,pent,cd*.42);
    obstacle(x,z,cw*.54,cd*.42,top+pent);
    for(let i=-1;i<=1;i+=2){
      add(1,'rail',x+cw*.15*i,top+pent+.28,z,cw*.16,.6,cd*.27);
      add(1,'cap',x+cw*.23*i,top+.69,z-cd*.314,1.87,1.18,1.7);
      for(let j=0;j<4;j++)add(2,'trim',x+cw*.23*i,top+1.31,z-cd*.314-.55+j*.36,1.6,.15,.17);
    }
    if(h>54 || id%11===0){
      const mast=4+rnd()*10;
      add(0,'rail',x,top+pent+mast*.5,z,.27,mast,.27);
      add(0,'beacon',x,top+pent+mast,z,.41,.58,.41);
      obstacle(x,z,.38,.38,top+pent+mast);
    }
  }

  for(const side of [-1,1]){
    const add=chunk(side*211,-500,164,770);
    add(0,'street',side*211,-4.5,-500,328,14,1540);
    add(0,'walk',side*49,2.61,-500,4,.22,1540);
    add(0,'brick',side*47.11,-4.505,-500,.29,13.99,1540);
    // Elevated expressway with divided lanes, expansion joints, sound barriers.
    for(const lane of [-1,1]){
      add(0,'street',side*(363+lane*4.2),8.94,-500,8.2,1.08,1540);
      add(0,'rail',side*(363+lane*8.28),9.9,-500,.21,.9,1540);
      add(0,'stripe',side*(363+lane*7.8),9.51,-500,.18,.035,1540);
    }
    add(0,'pier',side*363,9.65,-500,.5,1.53,1540);
    for(let j=0;j<154;j++){
      const z=265-j*10;
      if(j%3===0){
        add(0,'pier',side*363,5.49,z,2.3,5.98,2.93);
        obstacle(side*363,z,2.3,2.93,8.48,'highway',2.5);
        obstacle(side*363,z,14,3.23,8.49,'highway',7.73);
        add(0,'pier',side*363,8.11,z,14,.76,3.23);
      }
      for(const k of [-1,1])add(0,'stripe',side*(363+k*4.2),9.51,z,.13,.024,3.5);
    }
    obstacle(side*363,-500,16.7,1540,9.48,'highway',8.4);
    for(const lane of [-1,1])obstacle(side*(363+lane*8.28),-500,.21,1540,10.35,'highway',9.48);
    for(let start=0;start<34;start+=5){
      const add=chunk(side*211,122-start*44,164,114);
      const rnd=rng(442+side*105+start*67);
      for(let j=start;j<Math.min(start+5,34);j++){
        const z=210-j*44;
        for(let row=0;row<8;row++){
          const x=side*(76+row*35),id=j*8+row;
          if(Math.abs(z-122)<1)continue;
          add(0,'walk',x,2.61,z,28.9,.22,36);
          const park=(j===5 && row===0) || (j===6 && row===2) || rnd()<.076;
          if(park)garden(add,rnd,x,z);
          else if(row<6 && (j*7+row*11+(side>0?2:0))%12===1){
            const h=39+row*12+rnd()*32;
            lots.push({x,z,w:20,h});obstacle(x,z,20,20,h);
            add(0,'occlusion',x,2.75,z,26,1,26);
          } else tower(add,rnd,x+(rnd()-.5)*1.6,z+(rnd()-.5)*3.2,row,id);
          for(const k of [-1,1]){
            if(!park&&rnd()>.18)tree(add,rnd,x-13.63*side,z+14*k);
            add(1,'trim',x+side*14.34,2.768,z+k*9,.19,.11,17.85);
          }
          const center=side*(row===0?56.1:58.5+row*35);
          for(let i=-2;i<=2;i++)add(1,'stripe',center,2.52,z+i*6.5,.13,.035,3.3);
          // Stop bars and crosswalks stop at both curb edges.
          if(row<3 && j%2===1){
            for(const k of [-1,1]){
              for(let i=-2;i<=2;i++)add(1,'stripe',center+1.04*i,2.53,z+16.4*k,.53,.03,2);
              add(1,'stripe',center,2.53,z+14.88*k,5.2,.03,.22);
            }
          }
        }
        if(j%3===0){
          add(0,'cap',side*42,1.1,z,10,.6,3.2);
          add(0,'pier',side*37.4,1.1,z,1.5,.63,14);
          for(const sign of [-1,1])add(0,'rail',side*37.4,.81,z+6*sign,.41,3.06,.41);
          obstacle(side*42,z,11,14,1.49);
        }
        for(let k=0;k<2;k++) {
          const zz=z+11-k*22;
          add(1,'rail',side*50.55,5.38,zz,.12,5.4,.12);
          add(1,'rail',side*51.43,8.04,zz,1.86,.12,.12);
          add(1,'light',side*52.16,7.94,zz,.56,.12,.24);
          add(1,'pool',side*53.14,2.518,zz,14,1,18);
          add(1,'pool',side*49,2.738,zz,4,1,10);
          if(j%3!==0)tree(add,rnd,side*49.2,zz+4.25);
        }
      }
    }
  }
  const distant=new Set(['rail','trim','beacon','stripe','occlusion','light','coping','bronze','pool','pitch']);
  const shell=new Set(['round','glass','terrace','yard','stone']);
  const fastWall=new T.MeshLambertMaterial({color:0x809ba7});
  fastWall.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 wall;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
      wall=vec3(dot(p.xz,vec2(normal.z,-normal.x))*.49,p.y*.295,fract(instanceMatrix[3].x*.13));
    `);
    s.fragmentShader='varying vec3 wall;\n'+s.fragmentShader.replace('#include <color_fragment>',`
      vec2 fw=max(.01*vec2(1.),fwidth(wall.xy));
      vec2 edge=smoothstep(vec2(.44,.37)-fw*.5,vec2(.44,.37)+fw*.5,abs(fract(wall.xy)-.5));
      float frame=max(edge.x,edge.y);
      float glass=fract(sin(dot(floor(wall.xy),vec2(11.7,31.4)))*219.47);
      diffuseColor.rgb=mix(vec3(.055,.107,.16)*(.81+.45*glass+wall.z*.38),mix(vec3(.15,.145,.14),vec3(.45,.42,.36),wall.z),frame);
    `);
  };
  signal.addEventListener('abort',()=>fastWall.dispose(),{once:true});
  const streamLand=region({scene,settings,sky,palette,chunk,obstacle,rng,signal});
  sea.userData.district=district;
  const obj=new T.Object3D();
  function load(entries){
    const group=new T.Group();
    for(const [kind,list] of entries){
      const [geo,mat,shadow]=palette[kind];
      const mesh=new T.InstancedMesh(geo,mat,list.length/7);
      for(let i=0;i<list.length;i+=7){
        obj.position.fromArray(list,i);obj.scale.fromArray(list,i+3);obj.rotation.y=list[i+6];
        obj.updateMatrix();mesh.setMatrixAt(i/7,obj.matrix);
      }
      mesh.receiveShadow=true;mesh.castShadow=!!shadow;
      mesh.userData={kind,mat,shadow:!!shadow};
      mesh.matrixAutoUpdate=false;
      if(!mat.transparent && !['leaf','shade','fir','spruce','rock','trunk'].includes(kind))mesh.layers.enable(1);
      if(shadow && geo!==leaves)mesh.layers.enable(2);
      mesh.computeBoundingSphere();group.add(mesh);
    }
    scene.add(group);return group;
  }
  function release(g){for(const mesh of g.children)mesh.dispose();g.removeFromParent();}
  signal.addEventListener('abort',()=>{
    turf.dispose();treeParts.map.dispose();
    for(const c of clusters)for(const g of c.live)if(g)release(g);
    for(const [geometry,mat] of Object.values(palette)){geometry.dispose();mat.dispose();}
  },{once:true});
  const last=new T.Vector3(1e4,0,0);
  let mode;
  for(const side of [-1,1])for(let z=61;z>-1210;z-=176){
    if(crossings.some(v=>Math.abs(v-z)<18))continue;
    stops.push({x:side*51.14,z,side});
    obstacle(side*50.53,z,.15,4.4,5.54,'street',2.72);
  }
  return {parks,avenues,stops,stream(p){
    const q=settings.preset;
    if(mode===q && last.distanceToSquared(p)<49)return;
    mode=q;last.copy(p);streamLand(p);
    const radii=[q.horizon,q.detail,Math.min(q.detail*.62,160)];
    for(const cell of clusters){
      const distance=cell.horizon?0:Math.hypot(Math.max(0,Math.abs(p.x-cell.x)-cell.rx),
        Math.max(0,Math.abs(p.z-cell.z)-cell.rz),Math.max(0,p.y-93));
      for(let i=0;i<3;i++){
        if(!cell.levels[i].size)continue;
        if(distance<radii[i] && !cell.live[i])cell.live[i]=load(cell.levels[i]);
        if(distance>radii[i]+48 && cell.live[i]){release(cell.live[i]);cell.live[i]=null;}
        if(cell.live[i]){
          const low=q.pixels<1000000,far=distance>q.detail*1.6;
          for(const m of cell.live[i].children){
            const {kind,mat,shadow}=m.userData;
            m.visible=!(far&&distant.has(kind));
            m.castShadow=shadow&&distance<170;
            m.material=shell.has(kind)&&(low||far)?fastWall:mat;
          }
        }
      }
    }
  }};
}
