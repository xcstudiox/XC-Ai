// Each optical layer is drawn just once per resolution. The moving beam,
// concentric tracks and two independent rotors coast through mode changes.
window.XCHud = (() => {
  const TAU = Math.PI * 2, DEG = TAU / 360;
  const { min, max, sin, cos, abs, exp, floor } = Math;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const white = "#f5fcff", ice = "#95eaff", cyan = "#00c8ff", blue = "#087bff";
  const clip = x => min(1, max(0, x));
  function ease(x) { x=clip(x); return x*x*(3-2*x); }
  const towards = (a,b,dt,lag) => b + (a-b)*exp(-dt/lag);
  const cue = name => window.XCAudio?.event?.(name);

  function surface(canvas, extent, cap=2) {
    const {clientWidth:w,clientHeight:h}=canvas;
    if (!w || !h) return;
    const ratio=min(cap,max(1.5,devicePixelRatio));
    canvas.width=Math.round(w*ratio);
    canvas.height=Math.round(h*ratio);
    const c=canvas.getContext("2d");
    if(!c)return;
    if(extent)c.translate(canvas.width/2,canvas.height/2);
    const k=canvas.width/(extent || w);
    c.scale(k,k);
    return c;
  }
  function line(c,points,color,width=1) {
    c.strokeStyle=color;
    c.lineWidth=width;
    c.beginPath();
    c.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
    c.stroke();
  }
  function arc(c,r,a,b,color,width=1) {
    c.strokeStyle=color;
    c.lineWidth=width;
    c.beginPath();
    c.arc(0,0,r,(a-90)*DEG,(b-90)*DEG);
    c.stroke();
  }
  function gradient(g,stops) {
    for (const [at,color] of stops)g.addColorStop(at,color);
    return g;
  }
  function glow(c,x,y,r,color,aspect=1) {
    c.save();
    c.translate(x,y);
    c.scale(1,aspect);
    c.fillStyle=gradient(c.createRadialGradient(0,0,0,0,0,r),[
      [0,color],[.32,color.slice(0,7)+"40"],[1,color.slice(0,7)+"00"]
    ]);
    c.fillRect(-r,-r,2*r,2*r);
    c.restore();
  }
  function randomSource() {
    let seed=1289;
    return ()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  }

  // Mirrored beveled chassis. Draw grain on a small repeatable plate to avoid
  // running a full-screen shader, especially at mobile pixel densities.
  function chassis(canvas) {
    const c=surface(canvas,0,1.4);
    if(!c)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,mid=w/2;
    const small=h<550, d=small?8:min(27,h*.027);
    const random=randomSource();
    const plate=document.createElement("canvas");
    plate.width=plate.height=128;
    const grain=plate.getContext("2d");
    const texture=grain.createImageData(128,128);
    for(let i=0;i<texture.data.length;i+=4){
      texture.data[i]=texture.data[i+1]=texture.data[i+2]=random()>.5?255:0;
      texture.data[i+3]=random()*6;
    }
    grain.putImageData(texture,0,0);
    const pattern=c.createPattern(plate,"repeat");
    c.fillStyle=pattern;
    c.fillRect(0,0,w,h);
    for(const top of [true,false]){
      c.save();
      if(!top){c.translate(0,h);c.scale(1,-1);}
      const depth=top?d:d*.7, seat=min(w*.11,150), lip=depth*.32;
      const edge=(y,p=inset)=>[0,y,mid-p-lip,y,mid-p,y+lip,mid+p,y+lip,mid+p+lip,y,w,y];
      const inset=seat*.73;
      c.fillStyle=gradient(c.createLinearGradient(0,0,0,depth*1.95),[
        [0,"#020407"],[.36,"#111923"],[.49,"#05080d"],[.55,"#262f38"],[.89,"#0c1016"],
        [.96,"#1d2c3a"],[1,"#020408"]
      ]);
      c.fillRect(0,0,w,depth*1.95);
      c.fillStyle=pattern;
      c.fillRect(0,0,w,depth*2);
      const y=depth*.56;
      line(c,edge(y+.6), "#030406",5);
      c.shadowBlur=13;c.shadowColor="#228eff";
      line(c,edge(y),top?"#259cff":"#6a80a3",top?3:1.5);
      c.shadowColor="#67baff";
      line(c,edge(y),top?"#ffffff":"#b9d3e1",top?2:1);
      c.shadowBlur=0;
      line(c,edge(1.47*depth,seat),"#000000df",3);
      line(c,edge(1.47*depth-1,seat),"#627080ad");
      line(c,[0,1.95*depth,w,1.95*depth],"#62819a80");
      line(c,edge(depth*2.2,seat*1.13),"#8ab7dc45");
      const pin=seat*1.13;
      line(c,[mid-pin-lip-18,depth*2.2,mid-pin-lip,depth*2.2,mid-pin,depth*2.2+lip,mid+pin,depth*2.2+lip,mid+pin+lip,depth*2.2,mid+pin+lip+18,depth*2.2],"#a9c6de98");
      c.restore();
    }
    // A few points of reference on the periphery, without text or readouts.
    if(w>980)for(const x of [26,w-26]){
      for(let i=-13;i<=13;i++){
        const y=h*.44+i*min(10,h*.012);
        const len=i%6?1.5:5;
        line(c,[x-len,y,x+len,y],i%6?"#85baff46":"#b2e0f9aa");
      }
    }
  }

  function marks(c,r,a,b,step,depth,color,width=1){
    c.save();
    c.rotate(a*DEG);
    for(let i=a;i<b-.001;i+=step){
      line(c,[0,-r,0,depth-r],color,width);
      c.rotate(step*DEG);
    }
    c.restore();
  }

  function paintLens(canvas) {
    const c=surface(canvas,1000);
    if(!c)return;
    // Nested glass annuli, soft blue scatter and an almost clear central lens.
    c.fillStyle=gradient(c.createRadialGradient(0,0,0,0,0,496),[
      [0,"#01122040"],[.36,"#02091440"],[.466,"#091a34bb"],[.51,"#0059bb99"],
      [.535,"#018bfaac"],[.56,"#03172edf"],[.6,"#005aae99"],[.67,"#072e56a8"],
      [.68,"#21496e92"],[.733,"#0622416f"],[.76,"#00336e60"],[.835,"#075ebd2a"],
      [1,"#087bff00"]
    ]);
    c.fillRect(-500,-500,1000,1000);
    for(let a=0;a<360;a+=90){
      c.save();
      c.rotate(a*DEG);
      line(c,[0,-495,0,-284],"#2264a456",1.2);
      line(c,[-9,-443,9,-443],"#62a3cd80",1.6);
      line(c,[0,-496,0,-481],"#aadaffbc",2.2);
      line(c,[-3,-377,3,-377],white,2);
      line(c,[0,-349,0,-282],"#86e2ff66",1.5);
      c.restore();
    }
    for(const r of [238,296,311,333,358,387])arc(c,r,0,360,r===358?"#82c5ff77":"#48a8ff60",1.3);
    for(const [w,color] of [[89,"#006eff1c"],[55,"#0062ee30"],[29,"#0b8dff50"],[14,"#04caff6d"],[8,cyan],[4,"#deffff"]]){
      arc(c,251,0,360,color,w);
    }
    arc(c,268,0,360,"#7edfffaa",2.5);
    arc(c,273,0,360,"#9ee5ff",1.3);
    c.globalCompositeOperation="lighter";
    for(const [r,w,color,blur] of [[253,9,blue,35],[251,5,cyan,11],[251,2,white,4]]){
      c.shadowBlur=blur*canvas.width/1000;c.shadowColor=color;
      arc(c,r,0,360,color,w);
    }
  }

  function rotorLayer(canvas) {
    const c=surface(canvas,1000);
    if(!c)return;
    arc(c,375,0,360,"#357bb14f");
    marks(c,373,0,360,2,5,"#70bef159",1.4);
    marks(c,377,0,360,10,12,"#95e6ff80",1.6);
    for(const [a,b] of [[3,59],[83,162],[165,215],[249,303],[306,346]]){
      arc(c,347,a,b,"#0b284383",18);
      arc(c,356,a,b,"#4cb1ff8f",1.6);
      arc(c,336,a,b,"#206eac7d",2.2);
      arc(c,355,a,a+4,"#90d8ffbf",3);
      marks(c,351,a+2,a+12,1.3,7,"#90cfff6f",2.4);
    }
    // A bright sapphire counterweight and its smaller secondary index.
    for(const [a,b,w] of [[236,267,13],[57,71,6]]){
      c.shadowColor="#3bafff";c.shadowBlur=canvas.width*.018;
      arc(c,388,a,b,"#429aff",w+3);
      arc(c,388,a,b,white,w);
      c.shadowBlur=0;
      arc(c,388,b+2,b+3,ice,w);
    }
    arc(c,390,135,179,"#a5d3ff88",1.7);
  }

  function irisLayer(canvas) {
    const c=surface(canvas,1000);
    if(!c)return;
    for(let a=0;a<360;a+=45){
      arc(c,282,a+1,a+44,"#087bff52",14);
      arc(c,286,a+1,a+44,"#b1e6ffaa",2);
      arc(c,275,a+2,a+30,"#0079eebd",3);
      marks(c,306,a+1,a+22,1.1,6,"#84ddff74",1.4);
      arc(c,295,a+31,a+41,"#6fb3e58e",1.2);
    }
    for(const [a,b] of [[-82,4],[16,49],[96,124],[139,200],[225,251]]){
      arc(c,324,a,b,"#59acff8e",1.8);
      arc(c,324,a,a+8,ice,2.4);
      arc(c,324,b+1,b+1.6,white,9);
    }
    arc(c,324,143,235,"#ecf8ff",3.6);
    arc(c,279,-48,14,"#abf4ff",4);
    arc(c,270,77,98,white,6);
  }

  function beamLayer(canvas,inner){
    const c=surface(canvas,1000);
    if(!c)return;
    if(inner)c.scale(-1,1);
    const r=inner?249:271, length=inner?97:133;
    // The taper is baked into the beam before it moves. Render it additively
    // so the two beams can cross and briefly light up the coupler.
    for(let i=0;i<80;i++){
      const u=i/80, a=(u-1)*length, b=a+length/80+.14;
      c.globalAlpha=u*u*.2;
      arc(c,r,a,b,blue,72);
      c.globalAlpha=u*.7;
      arc(c,r,a,b,cyan,12+u*7);
      c.globalAlpha=u;
      arc(c,r,a,b,"#bff9ff",3+u*6);
    }
    c.globalAlpha=1;
    c.globalCompositeOperation="lighter";
    glow(c,0,-r,65,"#0088ffa8");
    glow(c,0,-r,50,"#00ccfffe",.44);
    glow(c,0,-r,23,"#f5ffff");
    glow(c,0,-r,119,"#cafaff8e",.026);
    arc(c,r,-6,1,white,8);
  }

  function prepareWordmark(canvas){
    // Use the very same outlines as the header. The cool enamel face and
    // machined edges are rendered at display density, without rotating the type.
    const path=new Path2D(document.querySelector(".hud-brand path").getAttribute("d"));
    const stamp=document.createElement("canvas");
    stamp.width=stamp.height=canvas.width;
    const c=stamp.getContext("2d");
    const k=stamp.width/560;
    c.translate(stamp.width/2,stamp.height/2-2*k);
    c.scale(2.52*k,2.52*k);
    c.translate(-51.5,-18);
    c.lineJoin="round";
    c.save();
    c.shadowBlur=23*k;
    c.shadowColor="#2488ff";
    c.fillStyle="#acddff";
    c.fill(path);
    c.restore();
    for(let i=2.7;i>=.1;i-=.25){
      c.save();
      c.translate(0,i);
      c.fillStyle=i>2?"#214570":i>1?"#65abd9":"#3a6282";
      c.fill(path);
      c.restore();
    }
    c.strokeStyle="#addefc";c.lineWidth=.6;c.stroke(path);
    c.fillStyle=gradient(c.createLinearGradient(0,1,0,35),[
      [0,"#faffff"],[.08,"#ceebff"],[.39,white],[.51,white],[.53,"#cce8ff"],[1,"#f6feff"]
    ]);
    c.fill(path);
    return stamp;
  }

  function createDynamics(rotor,iris,scanner,collector){
    const rng=randomSource();
    const particles=Array.from({length:205},(_,i)=>({
      angle:rng()*TAU, r:305+rng()*176, speed:(i%5===1?-1:1)*(.034+rng()*.23),
      size:rng()**2*3.5+.8, phase:rng()*TAU, flicker:rng()*1.4+.7
    }));
    const rings=[
      {node:rotor,base:12.7,angle:0,lag:.55},
      {node:iris,base:-24.8,angle:0,lag:.42},
      {node:scanner,base:64,angle:17,lag:.24},
      {node:collector,base:-92,angle:-178,lag:.21}
    ];
    return {
      time:0,particles,rings,mode:"idle",energy:0,focus:0,think:0,spin:0,bloom:0,
      response:100,pulse:100,spark:100,discharge:0,process:0,arc:0,wave:0,
      envelope:new Float32Array(40),sample:0,burst:0,previous:0
    };
  }

  function advance(s,mode,dt,level,engage,active){
    if(s.mode!==mode){
      if(mode==="speaking" && active)s.response=0;
      s.energy=0;
      s.envelope.fill(0);
      s.mode=mode;
      s.process=0;
    }
    s.time+=dt;
    s.response+=dt;
    s.pulse+=dt;
    s.spark+=dt;
    s.energy=towards(s.energy,level,dt,level>s.energy?.04:.13);
    s.focus=towards(s.focus,mode==="listening"?1:0,dt,.19);
    s.think=towards(s.think,mode==="thinking"?1:0,dt,.33);
    s.sample+=dt;
    while(s.sample>=.02){
      s.sample-=.02;
      s.envelope.copyWithin(1,0);
      s.envelope[0]=s.energy;
    }
    const scale=engage*(mode==='resting'?.46:1)*(1+.35*s.focus+1.43*s.think+.26*s.focus*s.energy);
    const [outer,,beam,reverse]=s.rings;
    const oldTurn=floor(beam.angle/360), contact=floor((beam.angle-reverse.angle)/720);
    const oldIndex=floor(outer.angle/60);
    for(const ring of s.rings){
      ring.speed=towards(ring.speed??0,ring.base*scale,dt,ring.lag);
      ring.angle+=ring.speed*dt;
      ring.node.style.transform="rotate("+ring.angle+"deg)";
    }
    const flow=dt*scale;
    s.spin+=flow;
    s.wave+=dt*(.56+.64*s.energy+s.think*.21);
    for(const p of s.particles)p.angle+=flow*p.speed;
    if(mode==="thinking")s.process+=dt;
    // Each event is tied to a physical crossing. The two collectors discharge
    // once per pair of alignments, and every other discharge throws an arc.
    if(active){
      if(oldTurn!==floor(beam.angle/360))cue("rotation");
      if(oldIndex!==floor(outer.angle/60))cue("tick");
      if(floor(s.process/1.66)!==floor((s.process-dt)/1.66) && s.process>=1.66)cue("scan");
      if(contact!==floor((beam.angle-reverse.angle)/720)){
        s.pulse=0;
        cue("pulse");
        if(++s.discharge%2===1){
          s.spark=0;
          s.arc=beam.angle;
          cue("spark");
        }
      }
    }
    s.bloom=clip(.13+.1*sin(s.time*1.26)+.18*s.focus+.28*s.think+.38*s.energy+
      .65*exp(-4*s.pulse)+.68*exp(-3*s.response));
  }

  function paintCore(c,s,stamp,reveal){
    if(!c || !stamp)return;
    c.clearRect(-280,-280,560,560);
    if(reveal<=0)return;
    c.save();
    c.globalAlpha=reveal;
    c.globalCompositeOperation="lighter";
    c.globalAlpha=reveal*(.2+s.bloom*.72);
    c.fillStyle=c.rimGlow;
    c.fillRect(-280,-280,560,560);
    c.globalAlpha=reveal*(.35+s.bloom*.65);
    glow(c,0,0,239,"#0856b446",.51);
    glow(c,0,0,215,"#058aff60",.018);
    const flash=exp(-s.response*5);
    c.globalAlpha=reveal;
    c.globalCompositeOperation="source-over";
    c.drawImage(stamp,-280,-280,560,560);
    if(flash>.01){
      c.globalCompositeOperation="lighter";
      c.globalAlpha=flash;
      c.drawImage(stamp,-280,-280,560,560);
      glow(c,0,0,242,"#c4ecffa0",.49);
      glow(c,0,0,249,white,.035);
    }
    if(s.think>.02){
      c.globalAlpha=s.think;
      const y=432*((s.process/1.66)%1)-216, x=Math.sqrt(224**2-y*y);
      glow(c,0,y,x,"#37acffb0",.07);
      line(c,[-x,y,x,y],"#6dd4ffbe",1.6);
    }
    c.restore();
  }

  function paintField(c,s,spectrum,opening,visibility){
    if(!c)return;
    c.clearRect(-500,-500,1000,1000);
    if(opening<1){
      c.save();
      c.globalAlpha=ease(opening*5)*ease((1-opening)*3);
      const r=26+148*opening, length=360*ease((opening-.14)*1.24);
      glow(c,0,0,r,"#087bff");
      glow(c,0,0,r*.32,cyan);
      glow(c,0,0,16,white);
      glow(c,0,0,r*2,ice,.015);
      if(length>0){
        arc(c,388,0,length,blue,10);
        arc(c,388,0,length,ice,4);
        const angle=length*DEG,x=388*sin(angle),y=-388*cos(angle);
        glow(c,x,y,63,"#1e91ff");
        glow(c,x,y,27,white);
        glow(c,x,y,128,ice,.023);
      }
      c.restore();
    }
    if(visibility<=0)return;
    c.save();
    c.globalCompositeOperation="lighter";
    c.globalAlpha=visibility;
    c.fillStyle=c.halo;
    c.globalAlpha=visibility*(.22+s.bloom*.77);
    c.fillRect(-500,-500,1000,1000);
    c.fillStyle="#6ddcff";
    for(const p of s.particles){
      const wave=sin(p.phase+s.time*p.flicker);
      const r=p.r+wave*10, x=r*sin(p.angle), y=-r*cos(p.angle);
      c.globalAlpha=visibility*(.52+.43*wave);
      c.fillRect(x,y,p.size,p.size);
      if(p.size>3.7){
        c.fillStyle=white;
        c.fillRect(x,y,p.size*.66,p.size*.66);
        c.fillStyle="#6ddcff";
      }
    }
    // Sequential radial telemetry follows the outward flow.
    c.save();
    c.rotate(-s.spin*.06);
    c.fillStyle=ice;
    for(let i=0;i<96;i++){
      const a=i*TAU/96;
      const hot= Math.pow(.5+.5*cos(a*4-s.spin*2.7),14);
      c.globalAlpha=visibility*(.11+.7*hot);
      c.fillRect(-.9,-410,1.8,3+hot*10);
      c.rotate(TAU/96);
    }
    c.restore();
    if(s.spark<.38){
      const f=s.spark/.38;
      c.save();
      c.globalAlpha=visibility*sin(Math.PI*f);
      c.rotate((s.arc+24*f)*DEG);
      const points=[];
      for(let j=0;j<=12;j++){
        const r=248+f*72+j*5.8;
        points.push(6*sin(11*j+f*22)+2*sin(j*j*13+f*5),-r);
      }
      line(c,points,"#009cff6b",7);
      line(c,points,white,2);
      glow(c,points.at(-2),points.at(-1),24,"#bbf9ff");
      c.restore();
    }
    if(s.think>.02){
      c.save();
      c.globalAlpha=visibility*s.think;
      const angle=347*(1-exp(-s.process*.81));
      arc(c,429,0,360,"#278dff4f",3);
      arc(c,429,0,angle,ice,4.5);
      glow(c,429*sin(angle*DEG),-429*cos(angle*DEG),18,white);
      c.restore();
    }
    if(s.focus>.02 || s.mode==="speaking"){
      const isMic=s.mode==="listening";
      const gain=(isMic?s.focus:1)*visibility;
      for(let i=0;i<2;i++){
        const t=(s.wave+i*.5)%1;
        c.globalAlpha=gain*sin(t*Math.PI)*(.14+.66*s.energy);
        arc(c,273+t*209,0,360,ice,2.2-t);
      }
      for(const side of [-1,1]){
        c.save();
        c.rotate(side*90*DEG);
        for(let i=-22;i<=22;i++){
          const index=Math.round(abs(i)/22*min(52,(spectrum?.length||2)-1));
          const v=isMic && spectrum ? spectrum[index]/255 : s.envelope[abs(i)];
          const weight=cos(i/45*Math.PI);
          const power=weight*clip(v*1.14+s.energy*.34);
          c.globalAlpha=gain*weight*(.42+power*.55);
          const theta=i*DEG*1.2, d=338+power*57;
          line(c,[338*sin(theta),-338*cos(theta),(d+6)*sin(theta),-(d+6)*cos(theta)],ice,3.5);
        }
        c.restore();
      }
    }
    for(const t of [s.pulse,s.response]){
      if(t>=1)continue;
      c.globalAlpha=visibility*(1-t)**2;
      const r=249+(1-(1-t)**2)*239;
      arc(c,r,0,360,"#0088ff77",16*(1-t));
      arc(c,r,0,360,white,3);
    }
    c.restore();
  }

  function trace(c,s,output,muted){
    if(!c)return;
    const {clientWidth:w,clientHeight:h}=c.canvas;
    if(!w || !h)return;
    const y=h/2;
    c.clearRect(0,0,w,h);
    const live=s.mode===(output?"speaking":"listening") && !muted;
    line(c,[0,y,w,y],"#66b6f938");
    c.save();
    if(output){c.translate(w,0);c.scale(-1,1);}
    for(let i=0;i<31;i++){
      const x=i*w/30,d=i%5===0?4:1;
      line(c,[x,y-d,x,y+d],"#9cc9f167");
    }
    c.globalCompositeOperation="lighter";
    for(let i=0;i<4;i++){
      c.beginPath();
      for(let px=0;px<=w;px+=1){
        const u=px/w;
        const k=sin(u*TAU*3.1-s.spin*2.6+i*.55)*sin(u*TAU*1.26+s.spin*1.3+i*.34);
        const amplitude=muted?0:h*(live?.13+.33*s.envelope[floor(u*32)]:.054);
        c.lineTo(px,y+amplitude*k*sin(u*Math.PI));
      }
      c.strokeStyle=i===1?live?"#a4f1ff":"#81c7f8c4":"#008dff74";
      c.lineWidth=i===1?1.6:1;
      c.stroke();
    }
    glow(c,w-3,y,6,"#06a4ff");
    c.fillStyle=white;
    c.fillRect(w-5,y-1.4,3,3);
    c.restore();
  }

  function start(stage,readLevel,readSpectrum){
    const find=s=>document.querySelector(s);
    const root=document.documentElement,body=document.body;
    const startup=find("#startup-screen"), visor=find(".visor"), dial=find(".orb-dial");
    const rotor=find(".rotor"), iris=find(".iris"), laser=find(".scanner"), pickup=find(".collector");
    const lens=find(".ring-one"), core=find(".plasma"), mic=find("#mic-button");
    const traces=[find("#input-trace"),find("#output-trace")];
    const field=document.createElement("canvas");
    field.className="energy-field";
    dial.insertBefore(field,core);
    const s=createDynamics(rotor,iris,laser,pickup);
    const time=find("#hud-time"), seconds=document.createElement("small");
    time.replaceChildren(document.createTextNode(""),seconds);
    const two=n=>String(n).padStart(2,"0");
    function tick(){
      if(document.hidden || body.dataset.screen!=="voice")return;
      const now=new Date();
      time.firstChild.data=(now.getHours()%12||12)+":"+two(now.getMinutes())+(now.getHours()<12?' AM':' PM');
      seconds.textContent='';
    }
    tick();

    const begin=performance.now();
    const sequence=startup?[[.58,"ignite"],[1.25,"ring"],[2.36,"charge"],[5.65,"core"],[7.76,"seal"],[9.24,"ready"]]:[];
    let spark,plasma,logo,pickupTrace=[],last=null,frame=0,rasterWidth=0;
    let live=!startup, closing=null, offset=0;
    const reduced=()=>root.dataset.motion==="reduced" || (root.dataset.motion!=="full" && motion.matches);
    function prepare(){
      const width=lens.clientWidth;
      if(!width || (width<=rasterWidth*1.22 && width>=rasterWidth*.7))return;
      rasterWidth=width;
      paintLens(lens);
      rotorLayer(rotor);
      irisLayer(iris);
      beamLayer(laser,false);
      beamLayer(pickup,true);
      spark=surface(field,1000,1.5);
      plasma=surface(core,560);
      if(!spark || !plasma)return;
      logo=prepareWordmark(core);
      plasma.rimGlow=gradient(plasma.createRadialGradient(0,0,74,0,0,276),[
        [0,"#0088ff00"],[.71,"#128aff14"],[.94,"#219aff8e"],[1,"#219aff00"]
      ]);
      spark.halo=gradient(spark.createRadialGradient(0,0,160,0,0,490),[
        [0,"#0088ff00"],[.24,"#087cff92"],[.34,"#117bff70"],[.61,"#006cff21"],[1,"#0088ff00"]
      ]);
    }
    // Boot the actual instrument. There is no swap between splash and live HUD.
    function powerUp(t,still) {
      if(live)return;
      // Restore gracefully after a minimize or sleep without replaying old cues.
      while(sequence.length && t>=sequence[0][0]){
        const [at,name]=sequence.shift();
        if(t-at<.48)cue(name);
      }
      const grid=ease((t-.08)/1.04), chrome=ease((t-8.85)/1.1);
      root.style.setProperty("--hud-panel",chrome);
      root.style.setProperty("--hud-grid",grid);
      root.style.setProperty("--hud-case",ease((t-7.6)/1.82));
      const gap=still?0:offset*(1-ease((t-7.8)/1.52));
      dial.style.transform="translateY("+gap+"px)";
      lens.style.opacity=ease((t-2.36)/1.53);
      const offsets=[2.08,3.1,4.0,4.7];
      for(let i=0;i<s.rings.length;i++)s.rings[i].node.style.opacity=ease((t-offsets[i])/.8);
      if(!startup.classList.contains("instrument-boot"))startup.classList.add("instrument-boot");
      const readout=startup.querySelector("#boot-readout");
      if(readout) {
        const label=t<2.36?"Initializing XC":t<5.65?"Charging reactor":t<7.76?"Core online":"Systems ready";
        if(readout.firstElementChild.textContent!==label)readout.firstElementChild.textContent=label;
        readout.style.opacity=ease((t-.7)/.8)*(1-ease((t-8.48)/.46));
        readout.style.setProperty("--charge",clip(t/8.48));
      }
      if(t>=10){
        live=true;
        dial.style.removeProperty("transform");
        for(const prop of ["--hud-grid","--hud-case","--hud-panel"])root.style.removeProperty(prop);
        for(const node of [lens,rotor,iris,laser,pickup])node.style.removeProperty("opacity");
      }
    }

    function draw(now,force=false){
      frame=0;
      const shutdown=body.classList.contains("xc-shutdown");
      if(document.hidden || body.classList.contains("in-tray") || body.classList.contains("in-flight") || body.classList.contains("in-vision") || !stage.clientWidth ||
          getComputedStyle(stage).visibility==="hidden"){
        last=null;
        return;
      }
      if(shutdown && closing===null)closing=now;
      const still=reduced(),mode=stage.dataset.mode;
      const t=live?10:max(0,(now-begin)/1000);
      const elapsed=last===null?0:max(0,now-last);
      const threshold=live && ["idle","offline","resting"].includes(mode) && !shutdown ? 23 : 14;
      if(force || last===null || mode!==s.mode || elapsed>=threshold){
        const dt=still?0:min(.1,elapsed/1000);
        const level=still?0:clip(readLevel(mode)||0);
        const opening=still?1:ease((t-.55)/2.4);
        const visible=ease((t-3.82)/1.06);
        const mark=ease((t-5.65)/1.29);
        const power=shutdown?1-ease((now-closing)/940):1;
        powerUp(t,still);
        advance(s,mode,dt,level,ease((t-2.9)/1.45)*power,live && !shutdown);
        paintField(spark,s,mode==="listening" && !still ? readSpectrum?.():null,opening,visible);
        paintCore(plasma,s,logo,mark);
        trace(pickupTrace[0],s,false,mic.getAttribute("aria-pressed")==="false");
        trace(pickupTrace[1],s,true,false);
        if(!shutdown){
          window.XCAudio?.modulate?.(s.bloom*visible,s.rings[2].angle*DEG,mode==="speaking"?0:level);
        }else{
          root.style.setProperty("--hud-power",power);
          if(!still)dial.style.transform="scale("+(power*.22+.78)+")";
        }
        last=now;
      }
      if(!still || !live || (shutdown && now-closing<1000))frame=requestAnimationFrame(draw);
    }
    function refresh(){
      if(frame)cancelAnimationFrame(frame);
      frame=requestAnimationFrame(now=>draw(now,true));
    }
    const observer=new ResizeObserver(entries=>{
      for(const {target,contentRect:rect} of entries){
        if(!rect.width || !rect.height)continue;
        if(target===visor)chassis(visor);
        if(target===lens)prepare();
        if(target===traces[0])pickupTrace=traces.map(canvas=>surface(canvas,0));
      }
      if(!live){
        // Layout offsets exclude the temporary translation applied during boot.
        offset=visor.clientHeight/2-stage.offsetTop-dial.offsetTop-dial.clientHeight/2;
      }
      if(frame)cancelAnimationFrame(frame);
      draw(performance.now(),true);
    });
    for(const target of [visor,lens,traces[0]])observer.observe(target);
    const state=new MutationObserver(refresh);
    for(const [target,attributeFilter] of [
      [root,["data-motion"]],[stage,["data-mode"]],[mic,["aria-pressed"]],[body,["class","data-screen"]]
    ])state.observe(target,{attributes:true,attributeFilter});
    motion.addEventListener("change",refresh);
    document.addEventListener("visibilitychange",()=>{tick();refresh();});
    setInterval(()=>{
      tick();
      if(!document.hidden && !reduced() && !body.classList.contains("in-flight") && !body.classList.contains("in-vision") &&
          stage.clientWidth && (last===null || performance.now()-last>500))refresh();
    },1000);
  }
  return {start};
})();
