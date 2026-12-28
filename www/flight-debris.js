import * as T from './vendor/three.module.js';

// Reusable streaks for solid impacts. Water uses the dedicated wake solver.
export function impacts(scene){
  const count=72;
  const pools=Array.from({length:3},()=>{
    const lines=new T.BufferGeometry(),vertices=new T.BufferAttribute(new Float32Array(count*6),3);
    lines.setAttribute('position',vertices.setUsage(T.DynamicDrawUsage));
    const spray=new T.LineSegments(lines,new T.LineBasicMaterial({
      transparent:true,depthWrite:false,toneMapped:false
    }));
    spray.visible=false;
    spray.frustumCulled=false;
    scene.add(spray);
    const velocities=Array.from({length:count},()=>new T.Vector3());
    return {spray,vertices,velocities,age:0};
  });
  let index=0;
  function burst(kind,point,n){
    const pool=pools[index++%pools.length],{spray,velocities}=pool;
    pool.age=0;
    const leaves=kind==='tree',minor=kind==='bounce';
    pool.duration=leaves?.92:minor?.29:.61;
    spray.position.copy(point);
    spray.material.color.set(leaves?0xb4cb56:0xffb457);
    spray.material.blending=leaves?T.NormalBlending:T.AdditiveBlending;
    spray.visible=true;
    spray.geometry.setDrawRange(0,2*(minor?15:count));
    for(const v of velocities){
      v.randomDirection().multiplyScalar(.8+Math.random()*(leaves?3:6));
      v.addScaledVector(n,Math.max(0,-v.dot(n))+2+Math.random()*2);
      v.y+=1;
    }
  }
  function update(dt){
    for(const pool of pools){
      const {spray,vertices,velocities,duration}=pool;
      if(!spray.visible)continue;
      const t=pool.age+=dt,k=t/duration;
      if(k>=1){spray.visible=false;continue;}
      const prev=Math.max(0,t-.022);
      for(let i=0;i<count;i++){
        const {x,y,z}=velocities[i];
        vertices.setXYZ(2*i,t*x,t*(y-6*t),t*z);
        vertices.setXYZ(2*i+1,prev*x,prev*(y-6*prev),prev*z);
      }
      vertices.needsUpdate=true;
      spray.material.opacity=Math.min(1,1.6*(1-k));

    }
  }
  return {burst,update,clear:()=>pools.forEach(p=>p.spray.visible=false)};
}
