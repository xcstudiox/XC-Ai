import * as T from './vendor/three.module.js';

import {WakeField} from './flight-wake.js';

// Real-time planar reflection in linear space. Only district layer 1 is visible
// to this camera. Keeping the previous projection with its texture prevents
// the skyline sliding as the pilot banks between reflection updates.
export function channel(scene,renderer,signal,sky,settings) {
  const mirror=new T.PerspectiveCamera(),direction=new T.Vector3();
  mirror.layers.set(1);
  const target=new T.WebGLRenderTarget(settings.preset.mirror,Math.ceil(settings.preset.mirror*.57),{
    type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType
  });
  signal.addEventListener('abort',()=>target.dispose(),{once:true});
  const projection=new T.Matrix4();
  const wake=new WakeField(settings.preset.pixels<1000000?80:112);
  signal.addEventListener('abort',()=>wake.map.dispose(),{once:true});
  const sampleWake=`
    uniform sampler2D contactMap;
    uniform vec4 patchBounds;
    vec4 trailAt(vec2 p){
      vec2 uv=(p-patchBounds.xy)*patchBounds.z;
      float fade=1.-smoothstep(.37,.48,max(abs(uv.x-.5),abs(uv.y-.5)));
      if(fade*patchBounds.w<.001)return vec4(0.);
      vec4 field=texture2D(contactMap,uv);
      return (field-vec4(vec3(128./255.),0.))*(fade*patchBounds.w);
    }
  `;
  const mat=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{contactMap:{value:wake.map},patchBounds:{value:wake.rect},subsurface:{value:0},t:{value:0},lightDir:sky.sunDir,daylight:sky.daylight,skyFog:sky.skyFog,mirrorMap:{value:target.texture},projector:{value:projection}},
    vertexShader:`
      ${sampleWake}
      uniform float t;
      varying vec3 world;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        vec2 q=p.xz;
        p.y+=.104*sin(dot(q,vec2(.21,.38))+t*1.78)
            +.058*sin(dot(q,vec2(-.52,.24))-t*2.16)
            +.028*sin(dot(q,vec2(.87,.13))+t*2.81);
        p.y+=trailAt(q).r*1.159;
        world=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      ${sampleWake}
      uniform float subsurface;
      varying vec3 world;
      uniform float t;
      uniform vec3 lightDir,skyFog;
      uniform float daylight;
      uniform sampler2D mirrorMap;
      uniform mat4 projector;
      vec2 hash(vec2 p){
        vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.xx+a.yz)*a.zy)-.5;
      }
      vec2 noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
          mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=world.xz;
        vec3 v=normalize(cameraPosition-world);
        float dist=distance(cameraPosition,world);
        mat2 rot=mat2(.8,.6,-.6,.8);
        vec2 swell=noise(p*.36+vec2(.17,-.39)*t);
        vec2 chop=noise(rot*p*vec2(1.4,3.8)+swell+vec2(-.38,.63)*t);
        vec2 fine=noise(rot*rot*p*vec2(5.7,7.7)+chop+vec2(.73,.24)*t);
        // Suppress frequencies below a pixel before perturbing the mirror UV.
        float footprint=max(length(dFdx(p)),length(dFdy(p)));
        float detail=1.-smoothstep(.06,.53,footprint);
        float medium=1.-smoothstep(.18,1.4,footprint);
        vec2 slope=swell*.099+chop*(.113*medium)+fine*(.07*detail);
        slope+=.027*cos(dot(p,vec2(.21,.38))+t*1.78);
        slope*=(.15+.85/(1.+dist*.012))*(1.-smoothstep(2.,7.,footprint));
        vec4 track=trailAt(p);
        slope+=track.gb*1.38;
        vec3 normal=normalize(vec3(slope.x,1.,slope.y));
        float crest=track.a+abs(track.r)*.38+length(track.gb)*.54;
        float foam=smoothstep(.1,.92,crest*(1.+.53*fine.x+.78*chop.y))*(.69+.41*fine.y);
        if(subsurface>.5){
          // View toward the sky from within the water. The critical angle
          // confines the transmitted sky to a bright central window.
          vec3 ray=normalize(world-cameraPosition);
          float windowLight=smoothstep(.59,.76,dot(ray,normal));
          float sun=pow(max(0.,dot(ray,lightDir)),20.);
          vec3 water=mix(vec3(.013,.105,.145),vec3(.12,.54,.62),.56+swell.y);
          water+=windowLight*(.36*skyFog+vec3(.1,.29,.36))+sun*vec3(.92,.96,.86);
          water=mix(water,vec3(.55,.86,.9),foam);
          water=mix(vec3(.008,.086,.135),water,exp(-dist*.05))*(.18+.82*daylight);
          gl_FragColor=vec4(water,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        float nv=clamp(dot(normal,v),0.,1.);
        float fresnel=.021+.979*pow(1.-nv,5.);
        vec4 clip=projector*vec4(p.x,0.,p.y,1.);
        vec2 uv=clip.xy/clip.w*.5+.5;
        uv+=slope*vec2(.13,.42);
        float edge=smoothstep(0.,.05,min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
        vec3 sky=mix(vec3(.1,.24,.43),vec3(1.,.55,.29),pow(max(0.,-dot(v,lightDir)),6.));
        sky=mix(skyFog,sky,.78*daylight);
        vec3 refl=mix(sky,texture2D(mirrorMap,clamp(uv,.002,.998)).rgb,edge);
        // Signed distance to the two rectangular quays and bridge footings.
        vec2 bank=abs(vec2(abs(p.x)-211.,p.y+500.))-vec2(164.,770.);
        float shore=length(max(bank,0.));
        float dz=min(min(abs(p.y+208.),abs(p.y+516.)),min(abs(p.y+824.),abs(p.y-122.)));
        shore=min(shore,length(max(vec2(abs(abs(p.x)-41.)-1.,dz-1.75),0.)));
        float depth=1.+min(shore*.46,16.);
        vec3 transmission=exp(-depth*vec3(.46,.19,.12)/max(.39,nv));
        vec3 body=mix(vec3(.004,.038,.074),vec3(.035,.23,.22),transmission);
        vec3 col=mix(body*(.17+.83*daylight),refl,clamp(fresnel+.135,0.,1.));
        float nh=max(0.,dot(normal,normalize(v+lightDir)));
        float a=.0023+.0032*(1.-medium);
        float d=nh*nh*(a-1.)+1.;
        float spec=a/(3.14159*d*d);
        float shadow=.58+.42*smoothstep(3.,14.,dz);
        col+=vec3(1.,.53,.18)*min(3.,spec*.047)*shadow*daylight;
        float froth=(1.-smoothstep(.08,.86,shore+swell.x*.73))*smoothstep(-.16,.44,chop.y+fine.x);
        col=mix(col,vec3(.54,.76,.81),froth*.77);
        col=mix(col,vec3(.72,.92,.98)*(.27+.87*daylight),foam);
        col*=shadow*(.68+.32*smoothstep(.1,3.,shore));
        float haze=1.-exp(-dist*.00158);
        gl_FragColor=vec4(mix(col,sky*.75,haze),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  // Follow the camera on a fixed grid. The centre is dense and the outer
  // intervals expand quadratically toward the horizon, with no mesh seams.
  const n=settings.preset.pixels<1000000?80:matchMedia("(pointer:coarse)").matches?100:160,geometry=new T.PlaneGeometry(2,2,n,n);
  const attr=geometry.attributes.position;
  const warp=x=>x*(32+2600*x*x);
  for(let i=0;i<attr.count;i++)attr.setXY(i,warp(attr.getX(i)),warp(attr.getY(i)));
  const sea=new T.Mesh(geometry,mat);
  sea.userData.wake=wake;
  sea.rotation.x=-Math.PI/2;sea.frustumCulled=false;
  scene.add(sea);
  let previous=-1;
  sea.userData.refresh=(camera,t,economy)=>{
    mat.uniforms.t.value=t;
    sea.position.set(Math.round(camera.position.x),0,Math.round(camera.position.z));
    const underwater=camera.position.y<0;
    mat.uniforms.subsurface.value=underwater?1:0;
    if(underwater){previous=-1;return;}
    const {mirror:width,rate}=settings.preset;
    if(target.width!==width){
      target.setSize(width,Math.ceil(width*.57));previous=-1;
    }
    if(t-previous<(economy?.16:1/rate))return;
    previous=t;
    camera.updateMatrixWorld();
    mirror.position.copy(camera.position);
    mirror.position.y*=-1;
    camera.getWorldDirection(direction);direction.y*=-1;
    mirror.up.set(0,1,0).applyQuaternion(camera.quaternion);mirror.up.y*=-1;
    mirror.lookAt(direction.add(mirror.position));
    mirror.aspect=camera.aspect;mirror.fov=camera.fov+7;
    mirror.near=.25;mirror.far=1550;
    mirror.updateProjectionMatrix();mirror.updateMatrixWorld();
    projection.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    const old=renderer.getRenderTarget(),pending=renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate=false;
    renderer.setRenderTarget(target);
    try {renderer.render(scene,mirror);}
    finally {renderer.setRenderTarget(old);renderer.shadowMap.needsUpdate=pending;}
  };
  return sea;
}
