import * as T from './vendor/three.module.js';

// Playable bounds in metres, centred on the original race course.
export const extent={x:1550,north:-2325,south:1295};
const {abs,sin,cos,hypot,min,max,floor}=Math;
const blend=(a,b,u)=>a+(b-a)*u;
function smooth(a,b,x){const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);}
const river=z=>-955+128*sin(z*.005)+54*cos(z*.013);
const east=z=>1270+85*sin(z*.009);
const portals=[[-710,-975,108],[-240,-1790,132]];
const towns=[[830,-440,4,6,1],[370,848,3,2,0],[-1270,568,2,2,0]];
function flat(x,z){
  for(const [cx,cz,n,m] of towns)if(abs(x-cx)<n*52+28&&abs(z-cz)<m*48+28)return true;
  return false;
}
function altitude(x,z){
  const shore=max(abs(x)-466-22*cos(z/47),abs(z+500)-891+35*sin(x/81));
  if(shore<-8)return -8.6+.72*sin(x*.13+z*.054)+.55*cos(z*.17-x*.04)+.4*sin(x*.29)*cos(z*.21);
  const salt=smooth(-5,122,shore);
  const n=sin(x*.013+cos(z*.018))+cos(z*.022+sin(x*.031))+.53*cos((x-z)*.036)+.26*sin((z+x)*.094);
  const r=min(abs(x-river(z)),abs(x-east(z)));
  const ridge=max(smooth(1550,2270,-z),smooth(620,1580,-x)*smooth(-60,970,-z));
  const strata=1-abs(.68*sin(x*.009+z*.004)+.31*cos(.016*z-.002*x));
  let h=(11+4.3*n+ridge*(94+122*strata+18*n))*salt-4*(1-salt);
  h=min(h,blend(-5,h,smooth(21,112+ridge*136,r)));
  for(const [cx,cz,nx,nz] of towns){
    const d=max(abs(x-cx)-nx*52,abs(z-cz)-nz*48);
    if(d<110)h=blend(5.4,h,smooth(29,110,d));
  }
  for(const [cx,cz,len] of portals){
    const d=max(abs(x-cx)-120,abs(z-cz)-len);
    if(d<90)h=blend(7,h,smooth(18,90,d));
  }
  return h;
}
// Height samples and triangles are shared by the renderer and the ground solver.
const stride=465,grid=new Float32Array(stride*577).fill(NaN);
function sample(i,j){
  const k=i+232+(j+352)*stride;
  if(Number.isNaN(grid[k]))grid[k]=altitude(i*8,j*8);
  return grid[k]??altitude(i*8,j*8);
}
export function meadow(x,z){
  return !flat(x,z)&&!portals.some(([u,v,l])=>abs(x-u)<126&&abs(z-v)<l+16);
}
export function ground(x,z){
  const i=floor(x/8),j=floor(z/8),u=x/8-i,v=z/8-j;
  return u+v<=1?sample(i,j)*(1-u-v)+sample(i+1,j)*u+sample(i,j+1)*v:
    sample(i+1,j+1)*(u+v-1)+sample(i,j+1)*(1-u)+sample(i+1,j)*(1-v);
}
function shell(u,t){
  const waist=1-t*t*.28,rock=1+.036*sin(t*17+u*10)+.026*cos(t*37-u*18);
  const roof=rock*waist*(84+12*sin(t*5))*Math.pow(max(0,1-(u/113)**2),.78);
  const ceiling=rock*(.95+.1*cos(t*9))*Math.sqrt(max(0,1-(u/32)**2))*36;
  return [7+roof,7+ceiling];
}
export function cave(p){
  for(const [x,z,len] of portals){
    const u=p.x-x,t=(p.z-z)/len;
    if(abs(t)<=1&&abs(u)<113)return shell(u,t);
  }
}
export function landFloor(p){
  const arch=cave(p);
  return arch&&p.y>=arch[0]+.9?arch[0]:max(0,ground(p.x,p.z));
}
export function landHit(p){
  const arch=cave(p);
  return !!(arch&&p.y<arch[0]+1.1&&p.y>arch[1]-.9)||p.y<ground(p.x,p.z)+1.09;
}
export function district(p){
  const {x,z}=p;
  if(cave(p))return 'VAULTS';
  if(flat(x,z))return x>500?'EASTBANK':'LOWLANDS';
  if(abs(x)<435&&abs(z+500)<870)return 'MERIDIAN';
  if(min(abs(x-river(z)),abs(x-east(z)))<75)return 'RIVER';
  if(z< -1610||x< -1170&&z< -340)return 'SUMMITS';
  if(ground(x,z)<3)return 'COAST';
  return x<0?'CEDARS':'HINTERLAND';
}
function geology(scene,material,signal){
  const tiles=[],colors=[0xecdcb5,0x859356,0x697951,0x847d72,0xb8b8b5,0xe4e9ed].map(c=>new T.Color(c));
  const coarse=[],fine=[];
  for(const step of [1,2])for(let j=0;j<32;j+=step)for(let i=0;i<32;i+=step){
    const a=j*33+i,b=a+step,c=a+33*step,d=c+step;
    (step===1?fine:coarse).push(a,c,b,c,d,b);
  }
  const indices=[fine,coarse].map(a=>new T.Uint16BufferAttribute(a,1));
  for(let iz=-10;iz<6;iz++)for(let ix=-7;ix<7;ix++){
    const position=[],uv=[],tint=[],normals=[],col=new T.Color(),n=new T.Vector3();
    let peak=-Infinity;
    for(let j=0;j<=32;j++)for(let i=0;i<=32;i++){
      const a=ix*32+i,b=iz*32+j,x=a*8,z=b*8,h=sample(a,b);
      peak=max(peak,h);position.push(x,h,z);
      const u=sample(a-1,b)-sample(a+1,b),v=sample(a,b-1)-sample(a,b+1);
      n.set(u,16,v).normalize();normals.push(...n.toArray());
      uv.push((x+.21*h)/21,(z+.47*h)/21);
      const h1=h+.46*cos(x*.13)*sin(z*.17);
      col.copy(colors[0]).lerp(colors[1],smooth(1.1,4.4,h1)).lerp(colors[2],smooth(7,17,h1))
        .lerp(colors[3],max(smooth(29,90,h),smooth(.12,.53,1-n.y))).lerp(colors[4],smooth(128,193,h))
        .lerp(colors[5],smooth(188,228,h)).multiplyScalar(1.4+.22*sin(z*.077+x*.046)+.24*sin(.017*x-.02*z));
      tint.push(col.r,col.g,col.b);
    }
    const g=new T.BufferGeometry();
    for(const [key,size,v] of [['position',3,position],['uv',2,uv],['color',3,tint],['normal',3,normals]])g.setAttribute(key,new T.Float32BufferAttribute(v,size));
    g.setIndex(indices[0]);g.computeBoundingSphere();
    const tile=new T.Mesh(g,material);
    tile.userData.seabed=peak<-.5;
    if(!tile.userData.seabed)tile.layers.enable(1);
    tile.receiveShadow=true;
    tiles.push(tile);scene.add(tile);
  }
  for(const [cx,cz,len] of portals){
    const verts=[],uv=[],tint=[],index=[];
    // Each cross section traverses the exposed ridge and returns along the grotto ceiling.
    const count=65,steps=36;
    for(let j=0;j<=steps;j++){
      const t=j*2/steps-1;
      for(let i=0;i<count;i++){
        const u=(i-32)/32*113;
        for(let side=0;side<2;side++){
          const y=shell(u,t)[side];
          verts.push(cx+u,y,cz+len*t);uv.push((u+.34*y)/12,(len*t+.28*y)/12);
          const value=side?.23+.65*Math.pow(abs(t),3):.68+.24*sin(t*12+u*.08);
          tint.push(value,value*.95,value*.9);
        }
        const k=(j*count+i)*2;
        if(i>0){
          if(!j||j===steps)index.push(k-2,k,k+1,k+1,k-1,k-2);
          if(j)for(const a of [k,k+1]){const b=a-count*2;index.push(b-2,a-2,b,b,a-2,a);}
        }
      }
    }
    const g=new T.BufferGeometry();
    for(const [k,size,v] of [['position',3,verts],['uv',2,uv],['color',3,tint]])g.setAttribute(k,new T.Float32BufferAttribute(v,size));
    g.setIndex(index);g.computeVertexNormals();g.computeBoundingSphere();
    const mesh=new T.Mesh(g,material);mesh.castShadow=mesh.receiveShadow=true;mesh.layers.enable(2);
    tiles.push(mesh);scene.add(mesh);
  }
  signal.addEventListener('abort',()=>{for(const tile of tiles){tile.removeFromParent();tile.geometry.dispose();}material.dispose();},{once:true});
  return (p,preset)=>{
    for(const tile of tiles){
      const g=tile.geometry,r=g.boundingSphere.center.distanceTo(p);
      tile.visible=tile.userData.seabed?p.y<12&&r<286:r<max(preset.horizon+410,preset.pixels<1000000?930:1290)+p.y;
      if(g.attributes.position.count===1089)g.setIndex(indices[+(r>max(preset.pixels<1000000?360:640,preset.horizon*.77))]);
    }
  };
}

export function region({scene,settings,sky,palette,chunk,obstacle,rng,signal}){
  const mat=new T.MeshStandardMaterial({...sky.assets.terrain,vertexColors:true,roughness:1,metalness:.13,side:T.DoubleSide});
  // Slope-dependent projections keep strata readable on vertical cliffs.
  mat.onBeforeCompile=shader=>{
    shader.uniforms.waterTime=sky.uniforms.time;
    shader.uniforms.waterSun=sky.uniforms.daylight;
    shader.vertexShader='varying vec3 worldRock,rockNormal;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n worldRock=position*.058;rockNormal=normal;');
    shader.fragmentShader='uniform float waterTime,waterSun; varying vec3 worldRock,rockNormal;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 blendRock=pow(abs(normalize(rockNormal)),vec3(4.));
      blendRock/=max(0.001,dot(blendRock,vec3(1.)));
      vec3 stone=texture2D(map,worldRock.xz).rgb*blendRock.y;
      if(blendRock.y<.99){
        stone+=texture2D(map,worldRock.zy).rgb*blendRock.x+texture2D(map,worldRock.xy).rgb*blendRock.z;
        stone=mix(stone,vec3(dot(stone,vec3(.32,.55,.13))),.88*(1.-blendRock.y));
      }
      if(cameraPosition.y<0.&&worldRock.y<0.){
        vec2 sand=worldRock.xz*17.24;
        float tau=waterTime*.84;
        float streak=sin(sand.x*6.3+2.*sin(sand.y*.91)+.8*sin(dot(sand,vec2(.69,2.3))));
        vec2 uv=sand*.49+.19*vec2(sin(sand.y*1.11+tau),cos(.86*sand.x-tau));
        // Focus sunlight along the moving boundaries of irregular cells.
        vec2 cell=floor(uv),local=fract(uv);
        float first=5.,second=5.;
        for(int x=-1;x<=1;x++)for(int z=-1;z<=1;z++){
          vec2 offset=vec2(float(x),float(z)),key=cell+offset;
          vec2 phase=vec2(dot(key,vec2(12.287,64.17)),dot(key,vec2(24.813,7.31)));
          vec2 ray=offset+.5+.39*sin(phase+tau+.65*sin(phase.yx-tau))-local;
          float d=dot(ray,ray);
          second=min(second,max(first,d));
          first=min(first,d);
        }
        float caustic=exp(-abs(second-first)*24.)*(.59+.41*sin(1.6*uv.x+uv.y+tau));
        vec3 base=texture2D(map,worldRock.xz*.45).rgb;
        float sandbar=smoothstep(-.35,.69,sin(sand.x*.52+cos(sand.y*.59))*.36+base.r*1.6+stone.g);
        vec3 sediment=mix(vec3(.026,.076,.062),vec3(.23,.43,.38),sandbar);
        diffuseColor.rgb=sediment*(.33+.068*streak+.39*waterSun+caustic*.81*waterSun)+stone.rgb*.29;
      }else diffuseColor.rgb*=stone;
    `);
  };
  const stream=geology(scene,mat,signal);
  const roof=new T.Shape([new T.Vector2(-.5,0),new T.Vector2(0,1),new T.Vector2(.5,0)]);
  const gable=new T.ExtrudeGeometry(roof,{depth:1,bevelEnabled:false}).translate(0,0,-.5);
  palette.tile=[gable,new T.MeshStandardMaterial({color:0x834837,roughness:.94}),1];
  palette.slate=[gable,new T.MeshStandardMaterial({color:0x425460,roughness:.79}),1];
  const pine=new T.LatheGeometry([[0,.03],[.46,.12],[.21,.32],[.38,.35],[.16,.54],[.3,.59],[.09,.79],[.17,.8],[0,1]].map(a=>new T.Vector2(...a)),7);
  const rnd=rng(95197),pos=pine.attributes.position;
  for(let i=0;i<pos.count;i++)pos.setY(i,pos.getY(i)+.064*(rnd()-.5));
  pine.computeVertexNormals();
  palette.fir=[pine,new T.MeshLambertMaterial({color:0x284a34})];
  palette.spruce=[pine,new T.MeshLambertMaterial({color:0x486041})];
  palette.rock=[new T.DodecahedronGeometry(.55,0),new T.MeshStandardMaterial({...sky.assets.terrain,color:0xb3aca3,metalness:.15,roughness:.98})];
  for(const [cx,cz,n,m,urban] of towns){
    const add=chunk(cx,cz,n*52+35,m*48+35);
    for(let i=-n;i<=n;i++){
      add(0,'street',cx+i*52,5.41,cz,7,.08,m*96+7);
      for(let k=-m*48;k<m*48;k+=11)add(1,'stripe',cx+i*52,5.47,cz+k,.13,.018,3.25);
    }
    for(let j=-m;j<=m;j++)add(0,'street',cx,5.398,cz+j*48,n*104+7,.08,7);
    for(let i=-n;i<n;i++)for(let j=-m;j<m;j++){
      const x=cx+(i+.5)*52,z=cz+(j+.5)*48;
      add(0,'walk',x,5.43,z,44,.17,40);
      if(urban&&i*j===0&&rnd()>.33){
        const h=22+rnd()*63;
        add(0,rnd()<.38?'round':'terrace',x,5.5+h/2,z,27,h,26);
        add(0,'cap',x,5.75+h,z,21,.5,19);add(1,'pier',x-4,7+h,z,8,2.7,7);
        obstacle(x,z,27,26,h+6);continue;
      }
      add(0,'park',x,5.51,z,41,.08,37);
      for(const dir of [-1,1]){
        const a=x+dir*10.4,b=z+rnd()*7-3.5,h=3.65+(rnd()>.46?2.8:0);
        if(rnd()<.19){
          for(let row=-1;row<2;row++)for(let col=-1;col<2;col++){
            const ht=7+rnd()*5;
            add(0,'fir',a+row*5,5.35,b+col*9,4,ht,4,rnd()*3);
            obstacle(a+row*5,b+col*9,.7,.7,5.35+ht*.82,'tree',5.35);
          }
          add(0,'walk',a,5.56,z,1,.04,38);
          continue;
        }
        if(rnd()<.55){
          add(0,'brick',a+4,7.05,b+7,6.5,3,5);
          add(0,'slate',a+4,8.55,b+7,7.5,1.4,5.8);
          add(1,'rail',a+4,6.9,b+9.54,4.6,2.65,.12);
          add(1,'street',a+4,5.56,b+15,5.5,.04,11);
          obstacle(a+4,b+7,6.5,5,9.95);
        }
        add(0,rnd()>.55?'brick':'pier',a,5.55+h*.5,b,13,h,14);
        add(0,rnd()>.5?'tile':'slate',a,5.55+h,b,14.3,2.6,15.2);
        obstacle(a,b,13,14,5.55+h+2.6);
        add(1,'rail',a+3,6.65+h,b-3,1.2,3.6,1.25);
        add(1,'walk',a,5.55,z+14,2,.08,11);
        add(1,'cap',a,6.8,b+7,1.5,2.55,.12);
        for(const sx of [-4,4])for(let l=0;l<h-1;l+=3)add(1,'canopy',a+sx,7.1+l,b+7,2.4,1.58,.17);
        add(1,'trunk',a+dir*5,7.3,z+14,.45,3.8,.45);
        obstacle(a+dir*5,z+14,.54,.54,11.8,'tree',5.4);
        add(1,'leaf',a+dir*5,10,z+14,5,6,5);
      }
    }
  }
  for(let ix=-7;ix<7;ix++)for(let iz=-10;iz<6;iz++){
    const x0=ix*256,z0=iz*256;let add;
    for(let i=0;i<290;i++){
      const x=x0+rnd()*256,z=z0+rnd()*256,h=ground(x,z);
      if(h<.3||flat(x,z)||portals.some(([u,v,l])=>abs(x-u)<126&&abs(z-v)<l+16))continue;
      add||=chunk(x0+128,z0+128,128,128);
      if(h>113||h<3.5){
        if(rnd()<.32){
          const r=1+rnd()*(h>113?8:3.4);
          // Bury outcrops in the slope so they remain attached at coarse LOD.
          const base=min(h,ground(x-r*.6,z),ground(x+r*.6,z),ground(x,z-r*.6),ground(x,z+r*.6));
          if(base<h-r*.8)continue;
          add(1,'rock',x,base-r*.08,z,r*1.75,r*1.04,r*1.38,rnd()*6);
          obstacle(x,z,r,r,base+r*.43,'rock',base-r*.45);
        }
        continue;
      }
      const density=sin(.028*x+.64*cos(.018*z))+cos(.037*z+.012*x);
      if(density< (x<0?-.89:.33))continue;
      const size=5+rnd()*10,r=size*(.31+.33*rnd());
      add(0,rnd()>.49?'fir':'spruce',x,h-1,z,r,size+1,r,.97*rnd());
      add(1,'trunk',x,h+size*.16,z,.43,size*.46,.43);
      obstacle(x,z,1.1,1.1,h+size*.77,'tree',h);
    }
  }
  return p=>stream(p,settings.preset);
}
