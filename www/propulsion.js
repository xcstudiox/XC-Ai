// One continuous engine for each flight session. No network, samples or timers.
// The envelope follows the same normalized thrust that drives the suit emitters.
export function propulsion(mixer, signal) {
  const ctx=mixer?.context;
  if(!ctx || !mixer.jetsBus || !mixer.noiseBuffer)return ()=>{};
  const nodes=[], sources=[];
  const make=node=>(nodes.push(node),node);
  const gain=(to,value=0)=>{
    const unit=make(ctx.createGain());
    unit.gain.value=value;
    unit.connect(to);
    return unit;
  };
  // Only the flight soundscape goes through the water filter. Keep the
  // copilot and controls clear while the suit is submerged.
  const medium=make(ctx.createBiquadFilter());
  medium.type='lowpass';medium.Q.value=.58;medium.frequency.value=19000;
  medium.connect(mixer.jetsBus);
  const master=gain(medium,0);
  const panner=make(ctx.createStereoPanner());
  panner.connect(master);
  const shutoff=gain(panner,0),flame=gain(shutoff,1);
  function oscillator(bus,frequency,amount,type='sine'){
    const source=make(ctx.createOscillator()),amp=gain(bus,amount);
    source.type=type;
    source.frequency.value=frequency;
    source.connect(amp);
    source.start();sources.push(source);
    return {pitch:source.frequency,level:amp.gain};
  }
  function roar(bus,offset,freq,q,pan) {
    const source=make(ctx.createBufferSource()),filter=make(ctx.createBiquadFilter());
    const side=make(ctx.createStereoPanner()),amp=gain(bus);
    side.pan.value=pan;
    source.buffer=mixer.noiseBuffer;
    source.loop=true;
    filter.type='bandpass';filter.Q.value=q;filter.frequency.value=freq;
    source.connect(filter);filter.connect(side);side.connect(amp);
    source.start(0,offset);sources.push(source);
    return {pitch:filter.frequency,level:amp.gain,pan:side.pan,rate:source.playbackRate};
  }
  const bass=oscillator(flame,49,.04),turbine=oscillator(flame,168,.01,'triangle');
  const compressor=oscillator(flame,340,.01);
  const flutter=oscillator(flame.gain,35,.14);
  oscillator(flame.gain,13.1,.09);
  const exhaust=roar(flame,.18,182,.69,0);
  const left=roar(flame,1.18,1440,.64,-.55),right=roar(flame,2.65,1474,.76,.55);
  // Separate fan and hot exhaust spools. The fan lags throttle changes.
  const fan=roar(flame,1.72,790,3.9,-.17),burn=roar(flame,.83,154,.51,.17);
  const blades=oscillator(flame,365,.002),whine=oscillator(flame,702,.001);
  const wind=roar(master,3.55,700,.38,0);
  const tide=roar(master,1.1,1100,.55,-.18),traffic=roar(master,2.44,286,.63,.21);
  const trees=roar(master,1.92,2560,.4,.26),pass=roar(master,2.9,430,1.16,0);
  const wash=roar(master,1.28,1950,.68,0);
  const current=roar(master,2.12,246,.9,0);
  let boostWas=false,braking=false,next=0;
  const tune=(p,v,t=.066)=>p.setTargetAtTime(v,ctx.currentTime,t);
  signal.addEventListener('abort',()=>{
    tune(master.gain,0,.025);
    const end=ctx.currentTime+.16;
    sources[0].onended=()=>nodes.forEach(n=>n.disconnect());
    for(const s of sources)s.stop(end);
    // A muted/suspended context may not reach the scheduled stop time.
    if(ctx.state!=='running')nodes.forEach(n=>n.disconnect());
  },{once:true});
  return ({altitude=38,shore=47,near=1e6,park=1e6,wake=1e6,pan=0,touch=0,running,talking=false,water=0,spray=0,thrust,speed,lift,bank,boost,brake})=>{
    if(boost && !boostWas)mixer.event('boost');
    if(brake && !braking && speed>12)mixer.event('brake');
    boostWas=boost;braking=brake;
    if(ctx.currentTime<next || signal.aborted)return;
    next=ctx.currentTime+.027;
    const v=Math.min(speed/73,1),power=Math.min(1,thrust*.85+Math.abs(lift)*.18+(boost?.22:0));
    tune(master.gain,(running?.76:.25)*(talking?.34:1),talking?.04:.18);
    tune(shutoff.gain,Math.max(0,1-touch)*(running?1:.38),.055);
    const air=Math.min(1,speed/385),rpm=.13+.55*power+.32*Math.sqrt(air);
    const spool=280+rpm*940;
    tune(fan.pitch,spool*.83,.23);tune(fan.level,.018+.16*rpm,.13);
    tune(fan.rate,.65+air*.65,.12);
    tune(blades.pitch,spool,.32);tune(blades.level,.001+rpm*.005,.12);
    tune(whine.pitch,spool*1.985+7.4,.38);tune(whine.level,.0004+.002*rpm,.14);
    tune(burn.pitch,116+air*246+90*power,.18);
    tune(burn.rate,.65+air*.88,.14);tune(burn.level,.075+power*.57+(boost?.22:0),.08);
    tune(panner.pan,bank*.33);
    tune(bass.pitch,43+power*47+v*15);
    tune(bass.level,.034+.041*power);
    tune(turbine.pitch,132+147*power+234*v,.17);
    tune(turbine.level,.011+power*.016);
    tune(compressor.pitch,317+310*power+540*v,.21);
    tune(compressor.level,.002+power*.007);
    tune(flutter.pitch,20+power*39);
    tune(exhaust.level,.31+.66*power);
    tune(exhaust.pitch,121+165*power);
    tune(exhaust.rate,.68+v*.5);
    for(const jet of [left,right]){
      tune(jet.pitch,793+power*1250+v*500);
      tune(jet.level,.047+power*.126+(boost?.061:0));
    }
    tune(medium.frequency,19000*Math.pow(.041,water),.077);
    tune(wash.level,.38*spray,.065);
    tune(wash.pitch,980+v*1340+Math.sin(ctx.currentTime*9)*182);
    tune(wash.pan,-bank*.43);
    tune(current.level,water*(.26+.54*v+.05*Math.sin(ctx.currentTime*8)),.11);
    tune(current.pitch,174+v*360+18*Math.sin(ctx.currentTime*6));
    tune(tide.level,.18*Math.exp(-wake/29)+.16*Math.exp(-altitude/17)*(1-v*.72),.35);
    tune(tide.pitch,850+Math.sin(ctx.currentTime*.94)*320,.25);
    const close=Math.exp(-near/26);
    tune(pass.pan,Math.max(-1,Math.min(1,pan)),.12);
    tune(pass.pitch,314+201*close+Math.min(speed,130),.095);
    tune(pass.level,.37*close,.096);
    tune(trees.level,(.14+.035*Math.sin(ctx.currentTime*1.5))*Math.exp(-park/27),.38);
    tune(traffic.level,.23*Math.exp(-Math.hypot(altitude,shore)/43),.29);
    tune(traffic.pitch,261+Math.sin(ctx.currentTime*.53)*74+v*113,.3);
    tune(wind.level,(1-water)*(v*v*.25+Math.min(.31,speed*.00078)),.14);
    tune(wind.pitch,235+v*920+Math.min(speed,430)*2.92,.14);
    tune(wind.pan,-bank*.53,.08);
    tune(wind.rate,.75+speed*.0021,.11);
  };
}
