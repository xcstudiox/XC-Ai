import * as T from './vendor/three.module.js';
import {HDRLoader} from './vendor/HDRLoader.js';

export const presets={
  Low:       {pixels:620000,  shadow:512, mirror:256,  rate:10, cloud:3, horizon:510, near:78,  detail:81, probe:0,  anisotropy:1},
  Medium:    {pixels:1320000, shadow:1024,mirror:384,  rate:18, cloud:6, horizon:720, near:135, detail:145,probe:0,  anisotropy:2},
  High:      {pixels:2180000, shadow:1536,mirror:640,  rate:24, cloud:9, horizon:890, near:174, detail:200,probe:64, anisotropy:4},
  Ultra:     {pixels:3660000, shadow:2048,mirror:896,  rate:36, cloud:13,horizon:1080,near:218, detail:260,probe:128,anisotropy:8},
  Cinematic: {pixels:8294400, shadow:3072,mirror:1280, rate:60, cloud:18,horizon:1360,near:272, detail:340,probe:256,anisotropy:12}
};

export async function loadMaterials(signal,progress){
  const src='./assets/meridian/',loader=new T.TextureLoader(),textures=[];
  let done=0;
  signal.addEventListener('abort',()=>textures.forEach(t=>t.dispose()),{once:true});
  function keep(t){
    if(signal.aborted){t.dispose();signal.throwIfAborted();}
    textures.push(t);progress(++done);return t;
  }
  async function load(id){
    const [map,normalMap,arm]=await Promise.all([id==='brick_wall_001'?'diffuse':'diff','nor_gl','arm'].map(async kind=>{
      const t=keep(await loader.loadAsync(src+id+'_'+kind+'_1k.jpg'));
      t.wrapS=t.wrapT=T.RepeatWrapping;
      return t;
    }));
    map.colorSpace=T.SRGBColorSpace;
    return {map,normalMap,roughnessMap:arm,aoMap:arm,metalnessMap:arm};
  }
  const [hdr,concrete,asphalt,brick,terrain]=await Promise.all([
    new HDRLoader().loadAsync(src+'industrial_sunset_02_puresky_1k.hdr').then(keep),
    load('concrete'),load('asphalt_02'),load('brick_wall_001'),load('rocky_terrain_02')]);
  hdr.mapping=T.EquirectangularReflectionMapping;
  return {hdr,concrete,asphalt,brick,terrain,textures};
}

// Periodic, trilinear density field. The cloud layer is integrated through a
// finite slab with directional self-shadowing, in both the sky and the water.
function densityField(){
  const n=64,data=new Uint8Array(n**3);
  let state=1397;
  for(let i=0;i<data.length;i++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    data[i]=state>>>24;
  }
  const t=new T.Data3DTexture(data,n,n,n);
  t.format=T.RedFormat;t.wrapS=t.wrapT=t.wrapR=T.RepeatWrapping;
  t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  return t;
}
export function lighting(scene,renderer,signal,assets,settings){
  const {hdr}=assets;
  scene.environment=hdr;scene.background=hdr;
  const sun=new T.DirectionalLight(),hemi=new T.HemisphereLight(),rim=new T.DirectionalLight();
  sun.castShadow=true;sun.shadow.bias=-.00017;sun.shadow.normalBias=.085;sun.shadow.radius=2.25;
  Object.assign(sun.shadow.camera,{left:-115,right:115,bottom:-99,top:99,near:2,far:720});
  sun.shadow.camera.updateProjectionMatrix();
  rim.position.set(-2,2,3);rim.color.setHex(0xbcdfff);
  scene.add(sun,sun.target,hemi,rim);
  scene.fog=new T.FogExp2(0xb9adad,.0017);
  renderer.shadowMap.enabled=true;renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.type=T.PCFShadowMap;
  const uniforms={
    time:{value:0},sunDir:{value:new T.Vector3()},daylight:{value:1},dusk:{value:1},
    density:{value:densityField()},steps:{value:9},skyFog:{value:new T.Color()},
    streetView:{value:null},viewStrength:{value:0}
  };
  const dome=new T.Mesh(new T.SphereGeometry(1250,40,20),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms,
    vertexShader:`varying vec3 vDirection;
      void main(){
        vDirection=position;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`,
    fragmentShader:`
      precision highp sampler3D;
      uniform sampler3D density;
      uniform vec3 sunDir,skyFog;
      uniform float time,daylight,dusk;
      uniform int steps;
      varying vec3 vDirection;
      float cloud(vec3 p){
        return .59*texture(density,p).r+.27*texture(density,p*2.17).r+
          .105*texture(density,p*5.37).r+.035*texture(density,p*10.8).r;
      }
      void main(){
        vec3 ray=normalize(vDirection);
        float y=max(0.,ray.y);
        float alignment=dot(ray,sunDir);
        float mie=pow(max(0.,alignment),13.);
        float phase=.75*(1.+alignment*alignment);
        vec3 zenith=mix(vec3(.003,.009,.033),vec3(.058,.225,.53),daylight);
        vec3 ground=skyFog*(.76+.23*phase);
        vec3 col=mix(ground,zenith,1.-exp(-y*3.4));
        vec3 solar=mix(vec3(1.,.98,.91),vec3(1.,.49,.155),dusk);
        col+=solar*(mie*.66+pow(max(0.,alignment),270.)*1.25)*daylight;
        float stars=step(.997,texture(density,floor(ray*860.)/64.+.0078125).r);
        col+=stars*(1.-daylight)*smoothstep(.07,.52,y)*.65;
        col+=solar*14.*smoothstep(.99980,.99992,alignment)*daylight;
        col+=vec3(1.4,1.8,2.3)*smoothstep(.99983,.99991,-alignment)*(1.-daylight);
        if(ray.y>.019){
          float opacity=0.;vec3 light=vec3(0.);
          float stride=236./float(steps);
          for(int i=0;i<18;i++){
            if(i>=steps || opacity>.97)break;
            float h=(float(i)+.5)/float(steps);
            vec3 p=cameraPosition+ray*((610.+h*236.-cameraPosition.y)/max(.085,ray.y));
            vec3 uv=p*vec3(.000052,.000132,.000052)+vec3(time*.00043,.25,time*.00016);
            float rho=smoothstep(.54,.765,cloud(uv))*smoothstep(.0,.3,h)*smoothstep(.0,.45,1.-h);
            if(rho<.005)continue;
            float lit=1.-smoothstep(.48,.8,cloud(uv+sunDir*.010));
            float amount=(1.-opacity)*(1.-exp(-rho*stride*.014));
            vec3 tint=mix(vec3(.012,.024,.054),vec3(.42,.48,.58)+solar*(lit*.88+mie*.38),daylight);
            light+=amount*tint;opacity+=amount;
          }
          col=mix(col,col*(1.-opacity)+light,smoothstep(.018,.14,y));
        }
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  dome.frustumCulled=false;dome.renderOrder=100;dome.layers.enable(1);
  scene.add(dome);
  const ambient=new T.Color(),warm=new T.Color(),night=new T.Color(0x26364f);
  let prev=-1,lastPreset,probe,lastProbe=-100;
  const probeAt=new T.Vector3(1e4,0,0),probeMat=new T.MeshLambertMaterial({color:0x78899f});
  signal.addEventListener('abort',()=>{
    uniforms.density.value.dispose();sun.shadow.dispose();probe?.renderTarget.dispose();probeMat.dispose();
  },{once:true});
  function apply(q){
    renderer.shadowMap.type=q.pixels<1000000?T.BasicShadowMap:T.PCFShadowMap;
    sun.shadow.mapSize.setScalar(q.shadow);
    if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
    for(const t of assets.textures)if(t!==hdr){
      t.anisotropy=Math.min(q.anisotropy,renderer.capabilities.getMaxAnisotropy());
      t.needsUpdate=true;
    }
    probe?.renderTarget.dispose();
    probe=q.probe?new T.CubeCamera(1,640,new T.WebGLCubeRenderTarget(q.probe)):null;
    probe?.layers.set(2);
    uniforms.streetView.value=probe?.renderTarget.texture || null;
    uniforms.viewStrength.value=probe?.renderTarget ? .45 : 0;
    probeAt.x=1e4;prev=-1;lastPreset=q;
  }
  function update(time,pos,economy,underwater=false){
    const q=settings.preset;
    if(q!==lastPreset)apply(q);
    const hour=settings.light==='cycle'?(17.38+time/35)%24:Number(settings.light);
    const angle=(hour-6)*Math.PI/12,dir=uniforms.sunDir.value;
    dir.set(.153+.41*Math.sin(angle),.84*Math.sin(angle),Math.cos(angle)).normalize();
    const day=T.MathUtils.smoothstep(dir.y,-.11,.092);
    const sunset=1-T.MathUtils.smoothstep(Math.abs(dir.y),.09,.57);
    uniforms.daylight.value=day;uniforms.dusk.value=sunset;
    uniforms.steps.value=economy?Math.min(q.cloud,5):q.cloud;uniforms.time.value=time;
    ambient.setHex(0xaac9ed);warm.setHex(0xffbb8d);
    scene.fog.color.copy(night).lerp(ambient.lerp(warm,sunset*.77),day);
    scene.fog.density=.00135+.0007*sunset+.0004*(1-day);
    uniforms.skyFog.value.copy(scene.fog.color).multiplyScalar(.93);
    hemi.color.setHex(0x739be6).lerp(ambient.setHex(0xe1ecff),day);
    hemi.groundColor.setHex(day>.5?0x84777a:0x354469);
    hemi.intensity=.54+day*.62;rim.intensity=1.03+day*.36;
    sun.color.setHex(0x98baff).lerp(ambient.setHex(0xfff7e6).lerp(warm,sunset),day);
    sun.intensity=.51+day*(3.6+dir.y*1.16);
    scene.environmentIntensity=.16+day*.95;
    scene.backgroundIntensity=.075+day*.92;
    renderer.toneMappingExposure=1.03+(1-day)*.21;
    if(pos.y<0&&underwater){
      const depth=T.MathUtils.smoothstep(-pos.y,0,9);
      scene.fog.color.setHex(0x167b94).lerp(ambient.setHex(0x043854),depth).multiplyScalar(.28+.72*day);
      scene.fog.density=.037+.022*depth;
      hemi.color.setHex(0x88ddff);
      hemi.groundColor.setHex(0x246579);
      sun.color.setHex(0x94f3ff);
      sun.intensity*=.65;
      scene.environmentIntensity*=.48;
    }
    // Rotate illumination and specular highlights with the moving solar azimuth.
    scene.environmentRotation.y=-Math.atan2(dir.x,-dir.z)+.18;
    if(time-prev>(economy?.2:1/q.rate)){
      prev=time;
      sun.target.position.copy(pos).multiplyScalar(q.shadow/230).round().multiplyScalar(230/q.shadow);
      sun.position.copy(sun.target.position).addScaledVector(dir,dir.y>=0?336:-336);
      renderer.shadowMap.needsUpdate=true;
    }
    if(probe && (probeAt.distanceToSquared(pos)>8100 || time-lastProbe>13) && (lastProbe<0 || time-lastProbe>1.2)){
      // Only the layer-2 architecture goes into the secondary probe. A matte
      // override avoids recursive reflection and skinned or transparent passes.
      const pending=renderer.shadowMap.needsUpdate,override=scene.overrideMaterial;
      renderer.shadowMap.needsUpdate=false;
      probeAt.copy(pos);probe.position.copy(pos);scene.overrideMaterial=probeMat;
      try {probe.update(renderer,scene);}
      finally {scene.overrideMaterial=override;renderer.shadowMap.needsUpdate=pending;}
      lastProbe=time;
    }
    return day;
  }
  return {uniforms,update};
}
