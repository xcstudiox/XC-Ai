import * as T from './vendor/three.module.js';
import {channel} from './flight-water.js';

import {lighting} from './flight-sky.js';
import {buildDistrict} from './flight-blocks.js';
import {streetLife} from './flight-life.js';

// Metre-based facade grids with anti-aliased mullions, reflected sky, recessed
// spandrels, shadowing at the base, and correlated room and floor occupancy.
export function curtainWall(lighting,brick=false,cylinder=false){
  const mat=new T.MeshStandardMaterial({metalness:.33,roughness:.31,envMapIntensity:1.05});
  mat.customProgramCacheKey=()=>brick?'masonry':cylinder?'drum':'curtain';
  mat.onBeforeCompile=shader=>{
    for(const k of ['daylight','sunDir','skyFog','streetView','viewStrength'])shader.uniforms[k]=lighting.uniforms[k];
    shader.uniforms.wallAlbedo={value:lighting.assets[brick?'brick':'concrete'].map};
    shader.uniforms.wallArm={value:lighting.assets[brick?'brick':'concrete'].aoMap};
    shader.uniforms.wallNormal={value:lighting.assets[brick?'brick':'concrete'].normalMap};
    shader.vertexShader='varying vec3 vSite,vWorld,vSize,vFace;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vSite=instanceMatrix[3].xyz;
      vWorld=(instanceMatrix*vec4(position,1.)).xyz;
      vSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vFace=normal;`);
    shader.fragmentShader=`
      varying vec3 vSite,vWorld,vSize,vFace;
      uniform sampler2D wallAlbedo,wallArm,wallNormal;
      uniform samplerCube streetView;
      uniform float daylight,viewStrength;
      uniform vec3 sunDir,skyFog;
      float randomCell(vec2 p) {
        vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 site=floor(vSite.xz);
      float style=randomCell(site);
      float historic=${brick?'1.':'0.'};
      vec2 local=vWorld.xz-vSite.xz;
      vec2 coord=vec2(dot(local,vec2(vFace.z,-vFace.x)),vWorld.y-2.5);
      ${cylinder?'coord.x=atan(vFace.x,vFace.z)*vSize.x*.5;':''}
      vec2 uv=coord/vec2(1.34+1.11*style+historic*.76,3.02+style*.96);
      vec2 wallUV=coord*.248+site*.618;
      vec3 grain=texture2D(wallAlbedo,wallUV).rgb;
      vec3 orm=texture2D(wallArm,wallUV).rgb;
      vec2 relief=texture2D(wallNormal,wallUV).rg*2.-1.;
      vec2 aa=max(vec2(.003),fwidth(uv));
      vec2 grid=floor(uv);
      vec2 f=abs(fract(uv)-.5);
      float floorId=randomCell(vec2(grid.y,vSite.x+vSite.z));
      float panel=randomCell(site+grid);
      float room=randomCell(site+vec2(floor(grid.x*.48),grid.y));
      float low=1.-smoothstep(.26,.84,max(aa.x,aa.y));
      vec2 width=vec2(.481-.061*step(.68,style),.365+.084*style)-historic*vec2(.145,.103);
      vec2 panes=1.-smoothstep(width-aa*.55,width+aa*.55,f);
      float glass=mix(.61,panes.x*panes.y,low)*(1.-abs(vFace.y));
      float vertical=mod(abs(grid.x),3.)<.5 && style<.34 ? .22 : 1.;
      glass*=vertical;
      float h=clamp((vWorld.y-vSite.y)/vSize.y+.5,0.,1.);
      float access=.52+.48*smoothstep(0.,.22,h);
      float baseLight=.6+.4*smoothstep(0.,32.,vWorld.y);
      vec3 frame=mix(vec3(.047,.061,.089),vec3(.42,.356,.303),style*style);
      vec3 tint=mix(vec3(.017,.047,.09),vec3(.081,.144,.16),floorId*.46+style*.35+panel*.19);
      frame=mix(frame*(.38+grain*2.25),grain*.93,historic);
      diffuseColor.rgb*=mix(frame*orm.r,tint*(.67+.41*room),glass)*baseLight*access;
      // Recessed reveals, alternate blinds, and room depth at street level.
      vec2 reveal=width-f;
      float recess=smoothstep(.0,.083,min(reveal.x,reveal.y));
      float shade=mix(1.,.66+.34*recess,glass*low);
      float blinds=step(.72,panel)*step(.62,fract(uv.y))*low;
      diffuseColor.rgb*=shade*(1.+blinds*.94);
      vec3 R=reflect(normalize(vWorld-cameraPosition),normalize(vFace));
      R.y+=.017*(panel-.5)*low;
      vec3 reflected=textureCube(streetView,R).rgb;
      float edge=pow(1.-clamp(abs(dot(normalize(vWorld-cameraPosition),normalize(vFace))),0.,1.),4.);
      vec3 shine=reflected*glass*viewStrength*(.28+.73*edge)*(1.-blinds*.51);
      float lit=smoothstep(.54+daylight*.31,.68+daylight*.29,room*.77+floorId*.27);
      vec3 office=mix(vec3(1.52,.76,.29),vec3(.59,.94,1.25),step(.76,panel));
      vec3 interior=shine+office*lit*glass*(.18+.51*panel)*(.24+.76*low)*(1.-blinds*.58);
      interior+=vec3(.45,.24,.105)*glass*(1.-smoothstep(3.,5.,vWorld.y));
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(orm.g,.14+.118*panel,glass);
    `).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      metalnessFactor=mix(orm.b,.63,glass);
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 grainAxis=normalize(cross(abs(normal.y)>.95?vec3(1,0,0):vec3(0,1,0),normal));
      normal=normalize(normal+(.64-.63*glass)*low*(grainAxis*relief.x+cross(normal,grainAxis)*relief.y));
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      totalEmissiveRadiance+=interior;
    `).replace('#include <fog_fragment>',`
      // Optical depth along a ray in a height-dependent marine haze.
      float ray=length(vWorld-cameraPosition);
      vec3 dir=normalize(vWorld-cameraPosition);
      float thick=exp(-.005*(vWorld.y+cameraPosition.y));
      float phase=pow(max(0.,dot(dir,sunDir)),8.);
      vec3 fogTint=mix(pow(skyFog,vec3(.455)),vec3(1.,.734,.55),phase*daylight*.65);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fogTint,1.-exp(-ray*(.00076+.00166*thick)));
    `);
  };
  return mat;
}

export function world(scene,renderer,signal,assets,settings){
  const sky=lighting(scene,renderer,signal,assets,settings);
  sky.assets=assets;
  const sea=channel(scene,renderer,signal,sky.uniforms,settings);
  sea.userData.settings=settings;
  sea.userData.lighting=sky;
  const blocks=buildDistrict(scene,sea,sky,settings,signal,curtainWall);
  sea.userData.parks=blocks.parks;
  const life=streetLife(scene,settings,blocks);
  sea.userData.update=(time,camera,pilot,economy)=>{
    blocks.stream(pilot.pos);
    const day=sky.update(time,pilot.pos,economy,pilot.submerged);
    const listener=life(time,pilot.pos,camera,day,pilot);
    sea.userData.refresh(camera,time,economy);
    return listener;
  };
  return sea;
}
