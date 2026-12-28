import * as T from './vendor/three.module.js';
import {ground} from './flight-region.js';
const {clamp,smoothstep}=T.MathUtils;
const interval=1/50,spacing=.36;

// A moving, world-aligned patch of shallow waves. Translate existing samples
// on whole-cell boundaries so old waves stay where the jets made them.
export class WakeField{
  constructor(size=112){
    this.n=size;
    this.h=new Float32Array(size*size);
    this.last=new Float32Array(size*size);
    this.foam=new Float32Array(size*size);
    this.map=new T.DataTexture(new Uint8Array(size*size*4),size,size);
    this.map.minFilter=this.map.magFilter=T.LinearFilter;
    this.map.needsUpdate=true;
    this.rect=new T.Vector4(0,0,1/(spacing*size),0);
    this.reset();
  }
  reset(){
    this.acc=this.life=this.rect.w=0;
    this.x=this.z=0;
    this.h.fill(0);this.last.fill(0);this.foam.fill(0);
  }
  follow(x,z){
    const n=this.n,x0=Math.round(x/spacing)-n/2,z0=Math.round(z/spacing)-n/2;
    const dx=x0-this.x,dz=z0-this.z;
    if(!dx&&!dz)return;
    for(const a of [this.h,this.last,this.foam]){
      if(Math.abs(dx)>=n||Math.abs(dz)>=n){a.fill(0);continue;}
      if(dz>0){a.copyWithin(0,dz*n);a.fill(0,(n-dz)*n);}
      if(dz<0){a.copyWithin(-dz*n,0);a.fill(0,0,-dz*n);}
      if(dx)for(let row=0;row<n*n;row+=n){
        if(dx>0){a.copyWithin(row,row+dx,row+n);a.fill(0,row+n-dx,row+n);}
        else {a.copyWithin(row-dx,row,row+n+dx);a.fill(0,row,row-dx);}
      }
    }
    this.x=x0;this.z=z0;
    this.rect.x=(x0-.5)*spacing;this.rect.y=(z0-.5)*spacing;
  }
  stamp(x,z,radius,power,foam){
    const n=this.n,c=x/spacing-this.x,r=z/spacing-this.z,w=radius/spacing;
    for(let j=Math.max(1,Math.floor(r-w));j<=Math.min(n-2,r+w);j++){
      for(let i=Math.max(1,Math.floor(c-w));i<=Math.min(n-2,c+w);i++){
        const d=((i-c)**2+(j-r)**2)/(w*w);
        if(d>=1)continue;
        const k=j*n+i,bell=(1-d)**2;
        // A pressure depression surrounded by a raised lip.
        this.h[k]=clamp(this.h[k]+power*bell*(4*d-1),-.53,.53);
        this.foam[k]=Math.min(1,this.foam[k]+foam*bell);
      }
    }
    this.life=2.5;
  }
  solve(){
    const {h,last,n,foam}=this;
    // Finite-difference wave equation. Speed 7.8 m/s at a fixed 50 Hz.
    const q=(7.8*interval/spacing)**2;
    for(let z=1;z<n-1;z++)for(let x=1;x<n-1;x++){
      const i=z*n+x,lap=h[i-1]+h[i+1]+h[i-n]+h[i+n]-4*h[i];
      const edge=Math.min(x,z,n-1-x,n-1-z);
      const damping=edge<8?.72+.032*edge:.967;
      const v=(h[i]-last[i])*damping+lap*q;
      last[i]=clamp((h[i]+v)*.997,-.55,.55);
      foam[i]=Math.min(1,foam[i]*.971+Math.max(0,Math.abs(v)-.078)*.51);
    }
    this.last=h;this.h=last;
  }
  upload(){
    const {map,h,n,foam}=this,bytes=map.image.data;
    for(let z=1;z<n-1;z++)for(let x=1;x<n-1;x++){
      const i=z*n+x,o=i*4;
      bytes[o]=Math.round(128+h[i]*220);
      bytes[o+1]=clamp(Math.round(128+128*(h[i-1]-h[i+1])),0,255);
      bytes[o+2]=clamp(Math.round(128+128*(h[i-n]-h[i+n])),0,255);
      bytes[o+3]=foam[i]*255;
    }
    this.rect.w=Math.min(1,this.life*2);
    map.needsUpdate=true;
  }
  advance(dt,pos,velocity,pressure){
    this.life=Math.max(0,this.life-dt);
    if(!pressure&&!this.life){this.rect.w=this.acc=0;return;}
    this.acc+=dt;
    if(this.acc<interval)return;
    this.follow(pos.x,pos.z);
    const speed=Math.hypot(velocity.x,velocity.z);
    while(this.acc>=interval){
      this.acc-=interval;
      if(pressure){
        const samples=Math.max(1,Math.ceil(speed*interval/.45));
        for(let i=0;i<samples;i++){
          const t=this.acc+i*interval/samples;
          const x=pos.x-velocity.x*t,z=pos.z-velocity.z*t;
          this.stamp(x,z,1.18+pressure*.58,pressure*(.045+.052*smoothstep(speed,2,36)),pressure*.51);
          if(speed>6){
            // Divergent shoulders of displaced water move outward as the
            // pressure trough passes and stay on the previous flight path.
            const dx=velocity.z/speed,dz=-velocity.x/speed;
            for(const sign of [-1,1]){
              this.stamp(x+dx*sign*1.23+dz*.63,z+dz*sign*1.23-dx*.63,.83,-.066*pressure,pressure*.83);
            }
          }
        }
      }
      this.solve();
    }
    this.upload();
  }
}

// A small camera-local patch of bed detail. Deterministic world coordinates
// keep stones stationary when flying back over a previously visited channel.
function shoals(scene){
  const seed=(x,z)=>{const a=Math.sin(71.13*x+48.47*z)*3466.83;return a-Math.floor(a);};
  const stones=new T.InstancedMesh(new T.DodecahedronGeometry(.5,0),
    new T.MeshStandardMaterial({roughness:.84,metalness:.04}),7*7*18);
  stones.visible=false;stones.receiveShadow=true;
  scene.add(stones);
  const dummy=new T.Object3D(),col=new T.Color();
  let lastX=Infinity,lastZ=Infinity;
  return (p,enabled)=>{
    stones.visible=enabled;
    if(!enabled)return;
    const x=Math.floor(p.x/14),z=Math.floor(p.z/14);
    if(x===lastX&&z===lastZ)return;
    lastX=x;lastZ=z;
    let count=0;
    for(let a=x-3;a<=x+3;a++)for(let b=z-3;b<=z+3;b++){
      const cx=(a+seed(a+.21,b+.82))*14,cz=(b+seed(b+.17,a+.57))*14;
      for(let i=0;i<18;i++){
        const angle=seed(a+i*11,b+9)*Math.PI*2,r=seed(a+18,b-i)*4.1;
        const mx=cx+Math.cos(angle)*r,mz=cz+Math.sin(angle)*r,h=ground(mx,mz);
        if(h>-.76)continue;
        const size=(.18+seed(mx,mz)*1.62)*(1-r*.23);
        dummy.position.set(mx,h-.035,mz);
        dummy.scale.set(size,.33*size,.76*size);
        dummy.rotation.set(.14*seed(mx,b),angle,.17*seed(a,mz));
        dummy.updateMatrix();
        stones.setMatrixAt(count,dummy.matrix);
        stones.setColorAt(count++,col.setHex(i%4?0x395654:0x627069).multiplyScalar(.62+seed(mz,mx)*.62));
      }
    }
    stones.count=count;
    stones.instanceMatrix.needsUpdate=true;
    if(stones.instanceColor)stones.instanceColor.needsUpdate=true;
    stones.computeBoundingSphere();
  };
}

export function waterMotion(scene,sea,nozzles){
  const seabed=shoals(scene);
  const field=sea.userData.wake;
  const count=field.n===80?440:840;
  const mesh=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const traits=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const motion=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  mesh.setAttribute('position',positions);mesh.setAttribute('traits',traits);mesh.setAttribute('motion',motion);
  const material=new T.ShaderMaterial({
    depthWrite:false,transparent:true,uniforms:{day:sea.userData.lighting.uniforms.daylight},
    vertexShader:`
      attribute vec3 traits,motion;
      varying vec2 streak;
      varying vec2 v;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        v=traits.yz;
        gl_Position=projectionMatrix*p;
        vec3 speed=mat3(modelViewMatrix)*motion;
        vec2 travel=speed.xy+p.xy*speed.z/max(.4,-p.z);
        streak=travel*vec2(1.,-1.)/max(.001,length(travel));
        gl_PointSize=clamp(traits.x*projectionMatrix[1][1]/max(.45,-p.z),1.,traits.z<0.?50.:28.);
        if(v.x<=0.)gl_Position=vec4(3.,3.,3.,1.);
      }`,
    fragmentShader:`
      varying vec2 v;
      varying vec2 streak;
      uniform float day;
      void main(){
        vec2 q=gl_PointCoord*2.-1.;
        if(v.y==0.&&dot(streak,streak)>.5)q=vec2(dot(q,streak),3.45*dot(q,vec2(-streak.y,streak.x)));
        float r=dot(q,q);
        if(r>1.)discard;
        float a=(1.-smoothstep(.08,.95,r))*(1.-.6*r);
        if(v.y<0.)a*=.37+.48*fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.39,47.21)))*1504.13);
        vec3 c=vec3(.74,.94,1.);
        if(v.y>.5){
          a=.14+.77*exp(-abs(r-.65)*9.)+.85*exp(-28.*dot(q+vec2(.24,.47),q+vec2(.24,.47)));
          a*=1.-smoothstep(.74,1.,r);
          c=vec3(.37,.85,.97);
        }
        gl_FragColor=vec4(c*(.39+.87*day),a*v.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const spray=new T.Points(mesh,material);
  spray.frustumCulled=false;spray.visible=false;scene.add(spray);
  const cloud=Array.from({length:count},()=>({p:new T.Vector3(),v:new T.Vector3(),ttl:0}));
  let next=0,carry=0,bubbles=0,burst=0,pressure=0;
  const rand=Math.random,origin=new T.Vector3(),axis=new T.Vector3();
  function emit(x,y,z,vx,vy,vz,radius,alpha,duration,bubble=false,age=0){
    const q=cloud[next++%count];
    q.p.set(x+vx*age,y+vy*age,z+vz*age);
    q.v.set(vx,vy,vz);q.radius=radius;q.alpha=alpha;q.bubble=bubble;
    q.ttl=q.duration=duration;
  }
  function hit(point,velocity,exit=false){
    const force=clamp(velocity.length()/24,.42,1);
    field.follow(point.x,point.z);
    field.stamp(point.x,point.z,2.6+force,exit?-.62:.68,1.47);
    burst=exit?.74:1;
    // An expanding crown of ballistic droplets, with smaller spray breaking
    // from the rim. Preserve some of the incoming horizontal momentum.
    for(let i=0;i<count*.38;i++){
      const a=rand()*2*Math.PI,x=Math.cos(a),z=Math.sin(a);
      const radial=1.7+rand()*(2.2+force*2),size=rand()**3,range=.25+.66*rand();
      emit(point.x+x*range,.13,point.z+z*range,x*radial+velocity.x*.27,2+rand()*5.7+force,
        z*radial+velocity.z*.27,12+size*90,.92-size*.6,.38+rand()*.67);
    }
  }
  function clear(){
    field.reset();next=carry=bubbles=burst=pressure=0;
    for(const q of cloud)q.ttl=0;
    spray.visible=false;
  }
  function update(dt,pilot,active,falling){
    const {pos:p,vel:v,skim,water}=pilot;
    seabed(p,active&&pilot.submerged);
    const speed=Math.hypot(v.x,v.z),fast=smoothstep(speed,0,74);
    pressure=active&&!falling?skim*(.21+.79*fast):0;
    field.advance(dt,p,v,pressure);
    burst=Math.max(0,burst-dt*1.5);
    if(pressure>0){
      const dirX=speed>.6?v.x/speed:pilot.forward.x,dirZ=speed>.6?v.z/speed:pilot.forward.z;
      carry+=dt*pressure*count*1.86;
      while(carry>=1){
        const sign=rand()<.5?-1:1,side=sign*(.65+rand()*.63),age=rand()*dt;
        const width=sign*(1.2+rand()*4.6)*(.5+.76*fast),size=rand()**3;
        const back=.26+rand()*.76;
        const a=rand()*Math.PI*2;
        const outwardX=fast*dirZ*width+(1-fast)*Math.sin(a)*2;
        const outwardZ=-fast*dirX*width+(1-fast)*Math.cos(a)*2;
        emit(p.x-v.x*age+side*dirZ-dirX*back,pilot.wave+.11+rand()*.17,p.z-v.z*age-side*dirX-dirZ*back,
          outwardX+v.x*.58,1.42+rand()*(1.26+4.2*fast),outwardZ+v.z*.58,8+size*119,
          (.84-.71*size)*skim,.28+rand()*.53,false,age);
        carry--;
      }
    }
    if(active&&!falling&&water>.04){
      bubbles+=dt*water*count*(.32+.52*fast);
      while(bubbles>=1){
        const nozzle=nozzles[Math.floor(rand()*nozzles.length)];
        nozzle.getWorldPosition(origin);
        axis.set(0,-1,0).transformDirection(nozzle.matrixWorld);
        const age=rand()*dt,k=1+rand()*3;
        emit(origin.x-v.x*age,origin.y-v.y*age,origin.z-v.z*age,
          axis.x*k+rand()-.5,axis.y*k+rand(),axis.z*k+rand()-.5,
          6+rand()**2*30,.29+rand()*.52,.51+rand()*.87,true,age);
        bubbles--;
      }
    }
    let alive=0;
    const drag=Math.exp(-dt*1.6),resistance=Math.exp(-dt*3.1);
    for(const q of cloud){
      if(q.ttl<=0)continue;
      q.ttl-=dt;
      if(q.bubble){
        q.v.multiplyScalar(resistance);
        q.v.y+=dt*4.8;
      }else{
        q.v.x*=drag;q.v.z*=drag;q.v.y-=dt*9.81;
      }
      q.p.addScaledVector(q.v,dt);
      if(q.ttl<=0||(q.bubble?q.p.y>.08:q.p.y<-.17)){q.ttl=0;continue;}
      positions.setXYZ(alive,q.p.x,q.p.y,q.p.z);
      motion.setXYZ(alive,q.v.x-v.x,q.v.y-v.y,q.v.z-v.z);
      traits.setXYZ(alive++,q.radius,q.alpha*smoothstep(q.ttl/q.duration,0,.56),q.bubble?1:q.radius>46?-1:0);
    }
    spray.visible=alive>0;
    if(alive){
      mesh.setDrawRange(0,alive);
      positions.needsUpdate=traits.needsUpdate=motion.needsUpdate=true;
    }
  }
  return {update,clear,hit,get pressure(){return pressure;},get burst(){return burst;}};
}
