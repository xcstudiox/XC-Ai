import * as T from './vendor/three.module.js';

// Read back within the GPU, after ACES. Avoid allocating a second scene and
// depth buffer. UV offsets originate at the wrist and boot bones, even in rolls.
export function flightFX(renderer,signal,settings,nozzles){
  const size=new T.Vector2(),point=new T.Vector3();
  const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const uniforms={frame:{value:null},socket:{value:nozzles.map(()=>new T.Vector2())},
    axis:{value:nozzles.map(()=>new T.Vector2())},water:{value:0},crossing:{value:0},wind:{value:0},bank:{value:0},
    texel:{value:new T.Vector2()},aspect:{value:1},t:{value:0},power:{value:0},shock:{value:0}};
  const mat=new T.ShaderMaterial({
    uniforms,toneMapped:false,depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 coord;
      void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      varying vec2 coord;
      uniform sampler2D frame;
      uniform vec2 socket[4],axis[4],texel;
      uniform float wind,bank,water,crossing;
      uniform float aspect,t,power,shock;
      vec3 highlights(vec2 uv){
        vec3 l=texture2D(frame,uv).rgb;
        return l*smoothstep(.77,.98,max(l.r,max(l.g,l.b)));
      }
      void main(){
        vec2 scale=vec2(aspect,1.),p=coord,delta=(p-.5)*scale;
        if(water+crossing>0.){
          vec2 warp=sin(p.yx*21.+t*1.6+sin(p.xy*13.-t*.77)*1.8);
          p+=warp*(.00175*water+.0037*crossing)*smoothstep(.06,.8,length(delta))/scale;
        }
        float heat=0.;
        for(int i=0;i<4;i++){
          vec2 rel=(p-socket[i])*scale;
          vec2 trail=axis[i]*scale;
          float along=clamp(dot(rel,trail)/max(.00001,dot(trail,trail)),0.,1.);
          heat+=smoothstep(0.,.45,along)*(1.-smoothstep(.0,.045,length(rel-trail*along)));
        }
        if(heat>.0){
          vec2 w=sin(p.yx*404.+t*17.+sin(p*152.-t*23.)*2.4);
          p+=power*heat*.00165*w/scale;
        }
        float wave=shock*smoothstep(.0,.56,shock)*(1.-smoothstep(.0,.064,abs(length(delta)-.14-(1.-shock)*1.24)));
        p-=wave*delta*.065;
        vec3 col=texture2D(frame,p).rgb;
        // A short shutter along the optic flow. Keep the pilot and aim point sharp.
        float exposure=wind*smoothstep(.24,.82,length(delta));
        if(exposure>.005){
          vec2 ray=(p-vec2(.5+bank*.075,.56))*.034*exposure;
          col=(col*2.+texture2D(frame,p-ray*.25).rgb+texture2D(frame,p-ray*.5).rgb+
            texture2D(frame,p-ray*.75).rgb+texture2D(frame,p-ray).rgb)/6.;
        }
        vec2 s=texel*2.6;
        vec3 blur=highlights(p+s)+highlights(p-s)+highlights(p+vec2(-s.x,s.y))+highlights(p+vec2(s.x,-s.y));
        col+=(1.-col)*(.053*blur+.57*wave);
        if(water>0.){
          float x=p.x+.25*p.y;
          float shaft=.5+.5*sin(x*37.+t*.58+2.5*sin(x*11.-t*.73));
          shaft*=.45+.55*pow(.5+.5*sin(x*79.-t*.61),2.);
          vec3 depth=col*vec3(.74,.98,1.05)+vec3(.0,.036,.052);
          depth+=vec3(.09,.22,.26)*p.y*p.y*shaft;
          col=mix(col,depth*(1.-.18*dot(delta,delta)),water);
        }
        gl_FragColor=vec4(col,1.);
      }`
  });
  const screen=new T.Mesh(new T.PlaneGeometry(2,2),mat);
  screen.frustumCulled=false;
  let copy;
  signal.addEventListener('abort',()=>{screen.geometry.dispose();mat.dispose();copy?.dispose();},{once:true});
  return (time,view,pilot,thrust,burst=0)=>{
    if(settings.preset.pixels<1000000&&!pilot.burst&&!pilot.submerged&&!burst)return;
    uniforms.crossing.value=reduce?0:burst;
    uniforms.water.value=pilot.submerged?1:0;
    renderer.getDrawingBufferSize(size);
    if(!copy||copy.image.width!==size.x||copy.image.height!==size.y){
      copy?.dispose();
      copy=new T.FramebufferTexture(size.x,size.y);
      copy.minFilter=copy.magFilter=T.LinearFilter;
      uniforms.frame.value=copy;
      uniforms.texel.value.set(1/size.x,1/size.y);
      uniforms.aspect.value=size.x/size.y;
    }
    uniforms.wind.value=reduce?0:T.MathUtils.smoothstep(pilot.speed,48,319);
    uniforms.bank.value=pilot.bank;
    uniforms.power.value=thrust*(1-pilot.touch);
    uniforms.t.value=time;uniforms.shock.value=pilot.burst;
    for(let i=0;i<nozzles.length;i++){
      nozzles[i].getWorldPosition(point).project(view);
      uniforms.socket.value[i].set(.5+point.x*.5,.5+point.y*.5);
      point.set(0,-(.25+.67*thrust),0).applyMatrix4(nozzles[i].matrixWorld).project(view);
      uniforms.axis.value[i].set(.5+point.x*.5,.5+point.y*.5).sub(uniforms.socket.value[i]);
    }
    renderer.copyFramebufferToTexture(copy);
    const clear=renderer.autoClear;
    renderer.autoClear=false;
    try{renderer.render(screen,camera);}finally{renderer.autoClear=clear;}
  };
}
