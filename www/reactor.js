// XC sound engine. One graph per Electron renderer. The analyser is input-only.
window.createXCReactor = function (stage, choice, save, initial = {}, saveMix = () => {}) {
  if (window.XCAudio) return window.XCAudio;
  const mix = { master: 92, arc: 64, air: 58, ui: 65, notify: 68, voice: 100, jets: 68, mute: false };
  for (const key of Object.keys(mix)) {
    if (key === 'mute') mix.mute = initial?.mute === true;
    else if (Number.isFinite(initial?.[key])) mix[key] = Math.min(100, Math.max(0,initial[key]));
  }
  const buses = {}, last = new Map(), sounding = new Map();
  let ctx, main, bed, motor, noise, rotor, previous, panel, asleep, shutting = false, lastMod = -1;
  const output = () => mix.mute ? 0 : mix.master / 100;
  const preset = () => choice.value === 'off' ? 0 : choice.value === 'normal' ? 1 : .57;
  const flight = () => document.body.classList?.contains('in-flight');
  function target(param, value, tau = .04) {
    param.setTargetAtTime(value,ctx.currentTime,tau);
  }
  function gain(destination, value = 0) {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(destination);
    return g;
  }
  // A voice is an envelope with finite lifetime. Stop other copies of its cue
  // before retriggering, including scheduled tails from a previous state.
  function release(name) {
    for (const part of sounding.get(name) || []) {
      const now = ctx.currentTime;
      part.env.gain.cancelScheduledValues(now);
      part.env.gain.setTargetAtTime(0,now,.009);
      part.src.stop(now+.045);
    }
    sounding.delete(name);
  }
  function tone(name,bus,hz,endHz,length,peak,attack=.01,delay=0,noiseQ=0) {
    const t = ctx.currentTime+delay, env = gain(buses[bus]);
    const src = noiseQ ? ctx.createBufferSource() : ctx.createOscillator();
    let filter, pitch;
    if (noiseQ) {
      src.buffer = noise;
      filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = noiseQ;
      src.connect(filter);
      filter.connect(env);
      pitch = filter.frequency;
    } else {
      src.connect(env);
      pitch = src.frequency;
    }
    pitch.setValueAtTime(hz,t);
    pitch.exponentialRampToValueAtTime(endHz,t+length);
    env.gain.setValueAtTime(0,t);
    env.gain.linearRampToValueAtTime(peak,t+attack);
    env.gain.exponentialRampToValueAtTime(.00001,t+length);
    const group = sounding.get(name) || new Set(), part = {src,env};
    group.add(part);
    sounding.set(name,group);
    src.onended = () => { group.delete(part); src.disconnect(); filter?.disconnect(); env.disconnect(); };
    src.start(t);
    src.stop(t+length+.01);
  }

  function event(name) {
    if (!ctx || ctx.state !== 'running' || shutting || !output() || document.hidden) return;
    const gap = {hover:.105,click:.055,notify:.32,tick:.76,scan:.36,spark:.25,speak:1.15,mic:.82,ring:.24}[name] || .11;
    if (ctx.currentTime - (last.get(name) ?? -99) < gap) return;
    last.set(name,ctx.currentTime);
    release(name);
    const arc = (...p) => tone(name,'arc',...p);
    const ui = (...p) => tone(name,'ui',...p);
    const bell = (...p) => tone(name,'notify',...p);
    switch(name) {
      case 'ignite':
        arc(98,39,1.75,.42,.045);
        arc(480,105,.32,.26,.01,0,.9);
        arc(1500,330,.12,.28,.003,.09,1.8);
        break;
      case 'ring':
        arc(138,370,1.28,.063,.18);
        arc(320,4800,1.3,.13,.41,0,3);
        arc(190,60,.42,.24);
        break;
      case 'charge':
        arc(54,107,4.15,.105,2.7);
        arc(178,722,4.1,.037,3.19);
        arc(220,3800,4.1,.13,3.4,0,5);
        break;
      case 'core':
        arc(106,44,1.55,.35,.032);
        arc(2700,390,.67,.19,.017,0,3.8);
        arc(260,521,1.86,.048,.41,.07);
        arc(508,1049,1.93,.019,.66,.1);
        break;
      case 'seal':
        arc(190,52,.72,.24,.023);
        arc(1800,188,.54,.31,.055,.03,1.2);
        arc(4700,1410,.124,.24,.004,.49,2.1);
        arc(118,48,.43,.32,.006,.51);
        arc(406,1710,1.28,.085,.73,.04,5);
        break;
      case 'ready':
        arc(89,48,.95,.27,.012);
        bell(552,554,.47,.078,.014);
        bell(831,830,.76,.066,.016,.16);
        bell(1662,1660,.31,.012,.007,.16);
        break;
      case 'rotation': arc(164,112,.55,.031,.074); break;
      case 'spark': arc(6100,1030,.095,.101,.004,0,1.8); arc(2450,990,.05,.061,.001,.042,.95); break;
      case 'tick': arc(3200,1300,.043,.048,.002,0,4); break;
      case 'pulse': arc(81,39,.83,.26,.042); arc(940,220,.73,.076,.042,0,2.4); break;
      case 'scan': arc(880,281,.36,.03,.026); arc(225,91,.24,.11); break;
      case 'click': ui(432,212,.105,.077,.003); ui(4300,820,.062,.11,.002,0,2); break;
      case 'hover': ui(1380,1550,.081,.014,.008); break;
      case 'open': case 'close': case 'nav': {
        const up=name!=='close';
        ui(up?218:411,up?411:197,.32,.044,.045);
        ui(up?640:2600,up?3700:380,.33,.118,.06,0,2);
        break;
      }
      case 'mic': bell(467,701,.21,.047,.019); arc(135,365,.48,.033,.096); break;
      case 'thinking': arc(53,82,1.8,.19,1.01); arc(480,1900,1.61,.095,.46,0,5); break;
      case 'speak': bell(613,615,.21,.036,.006); bell(922,922,.16,.019,.006,.025); break;
      case 'notify': bell(782,783,.4,.055); bell(1174,1174,.6,.041,.013,.094); break;
      case 'launch': tone(name,'jets',58,134,1.01,.29,.07); tone(name,'jets',248,1680,.94,.35,.21,0,.9); break;
      case 'boost': tone(name,'jets',158,36,.78,.33,.014); tone(name,'jets',510,3800,.65,.34,.056,0,1.1); break;
      case 'brake': tone(name,'jets',530,106,.44,.084,.024); tone(name,'jets',1800,240,.52,.22,.034,0,.74); break;
      case 'roll': tone(name,'jets',284,645,.54,.056,.24); tone(name,'jets',480,2430,.68,.21,.28,0,1); break;
      case 'sonic':
        tone(name,'jets',1640,105,.22,.5,.003,0,.59);
        tone(name,'jets',118,28,.96,.41,.009);
        tone(name,'jets',430,44,1.5,.48,.064,.11,.65);break;
      case 'footstep':
        tone(name,'jets',124,53,.135,.135,.004);
        tone(name,'jets',1290,242,.095,.129,.004,0,.84);
        tone(name,'jets',2600,960,.065,.048,.003,.028,1.8);break;
      case 'touchdown':
        tone(name,'jets',143,42,.31,.24,.005);
        tone(name,'jets',830,122,.25,.27,.014,0,.93);break;
      case 'splash':
        tone(name,'jets',142,32,.58,.33,.009);
        tone(name,'jets',580,2600,.49,.4,.034,0,.64);
        tone(name,'jets',2700,434,1.22,.36,.089,.13,.76);break;
      case 'branch':
        tone(name,'jets',830,139,.18,.41,.003,0,.72);
        tone(name,'jets',3800,540,.49,.23,.016,.04,1.03);break;
      case 'bounce': tone(name,'jets',532,69,.25,.22,.004,0,.67);break;
      case 'breach':
        tone(name,'jets',170,810,.3,.21,.018,0,.63);
        tone(name,'jets',1860,620,.76,.29,.032,.04,.82);break;
      case 'impact': tone(name,'jets',107,36,.46,.27,.003); tone(name,'jets',1800,80,.29,.39,.008,0,.82); break;
      case 'gate': bell(413,622,.43,.075,.033); bell(1246,1246,.31,.023,.015,.08); break;
      case 'shutdown':
        arc(161,36,.88,.27,.038);
        arc(1850,82,.89,.185,.075,0,1.7);
        arc(370,87,.65,.061,.048);
        arc(1930,295,.104,.25,.002,.78,1);
        arc(154,69,.118,.22,.003,.794);
        break;
    }
  }

  function modulate(energy, phase, mic) {
    if (!motor || shutting || ctx.currentTime - lastMod < .041 || document.hidden) return;
    lastMod = ctx.currentTime;
    const drive = previous === 'thinking' ? .22 : previous === 'listening' ? .08 : 0;
    target(motor.playbackRate,1+drive+.018*Math.cos(phase),.17);
    target(rotor.frequency,51+drive*64+energy*4+mic*11,.095);
    target(bed.gain,.105+energy*.033+.017*Math.sin(phase)+mic*.029,.07);
  }
  function update() {
    if (!ctx || shutting) return;
    const mode = stage.dataset.mode, game = flight();
    const tray = document.body.classList?.contains('in-tray');
    const hidden = !window.xcDesktop && (document.hidden || tray) && !document.body.classList?.contains('tray-voice');
    const hud = !document.hidden && !tray && !game && document.body.dataset.screen === 'voice';
    const duck = mode === 'speaking' ? .068 : mode === 'listening' ? .097 : 1;
    target(main.gain,hidden ? 0 : output(),.012);
    for (const name of Object.keys(buses)) {
      const ambience = name === 'air' || name === 'arc';
      const volume = mix[name]/100 * (ambience ? (hud ? preset()*duck : 0) : 1);
      target(buses[name].gain,volume,ambience && duck===1 && hud ? .19 : .014);
    }
    clearTimeout(asleep);
    if (hidden || !output()) asleep = setTimeout(()=>ctx.suspend().catch(()=>{}),140);
    else if (ctx.state === 'suspended') void ctx.resume().catch(()=>{});
    const current = game ? 'game' : [document.body.dataset.screen,document.body.classList?.contains('has-chat'),
      document.body.classList?.contains('has-clock')].join('/');
    if (panel && current !== panel) {
      if (current==='voice/false/false') event('close');
      else event(panel==='voice/false/false' ? 'open' : 'nav');
    }
    panel=current;
    if (mode !== previous) {
      if (previous === 'thinking') { release('thinking'); release('scan'); }
      if (mode === 'thinking') event('thinking');
      if (mode === 'listening') event('mic');
      if (mode === 'speaking') event('speak');
      previous=mode;
    }
  }
  function shutdown() {
    if (!ctx || shutting) return;
    for (const name of sounding.keys()) release(name);
    target(bed.gain,0,.17);
    if (motor) target(motor.playbackRate,.31,.23);
    target(buses.arc.gain,preset()*mix.arc/100,.012);
    event('shutdown');
    shutting=true;
  }
  const api = window.XCAudio = {
    event, modulate, shutdown, update,
    get context(){return ctx;},
    get voiceBus(){return buses.voice;},
    get jetsBus(){return buses.jets;},
    get noiseBuffer(){return noise;},
    get voiceVolume(){return output()*mix.voice/100;},
    get levels(){return {...mix};}
  };
  function change() {
    saveMix({...mix});
    if (!api.voiceVolume) window.dispatchEvent(new Event('xc-silence'));
    update();
  }
  for (const input of document.querySelectorAll('[data-mix]')) {
    const key=input.dataset.mix;
    input.value=mix[key];
    const paint=()=>{ input.nextElementSibling.value=input.value+'%'; };
    paint();
    input.addEventListener('input',()=>{mix[key]=Number(input.value); paint(); change();});
  }
  const mute=document.querySelector('#mix-mute');
  if (mute) {
    mute.checked=mix.mute;
    mute.addEventListener('change',()=>{ mix.mute=mute.checked; change(); });
  }
  choice.addEventListener('change',()=>{ save(choice.value); update(); });
  try {
    ctx = new AudioContext({latencyHint:'interactive'});
    main = gain(ctx.destination);
    for (const key of ['arc','air','ui','notify','voice','jets']) buses[key]=gain(main);
    bed=gain(buses.air,.12);
    const hum=gain(bed,.62);
    rotor=ctx.createOscillator();
    rotor.frequency.value=51;
    rotor.connect(hum);
    rotor.start();
    // One precomputed noise buffer. Shape short non-tonal transients at playback.
    noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*4.25),ctx.sampleRate);
    const samples=noise.getChannelData(0);
    let seed=7153;
    for(let i=0;i<samples.length;i++) {
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      samples[i]=seed/2147483648-1;
    }
    // Original XC motor sample. Play the start once and loop the aligned sustain only.
    api.ready = fetch('./assets/reactor.wav').then(r=>r.arrayBuffer()).then(bytes=>ctx.decodeAudioData(bytes)).then(buffer=>{
      if (shutting) return;
      motor=ctx.createBufferSource();
      motor.buffer=buffer;
      motor.loopStart=3;
      motor.loop=true;
      motor.connect(bed);
      motor.start();
    }).catch(()=>{choice.title="The sampled layer is unavailable. Synthesized sound remains active.";});
  } catch {
    choice.title='Web Audio is unavailable on this device.';
    ctx=null;
    return api;
  }
  const watch=new MutationObserver(update);
  watch.observe(stage,{attributes:true,attributeFilter:['data-mode']});
  watch.observe(document.body,{attributes:true,attributeFilter:['data-screen','class']});
  document.addEventListener('visibilitychange',update);
  for(const key of ['pointerdown','keydown']) document.addEventListener(key,e=>{
    if(ctx.state==='suspended') update();
    if(!e.repeat && e.target.closest?.('button,summary,select') &&
       (key==='pointerdown' || ['Enter',' '].includes(e.key))) event('click');
  },{passive:true});
  document.addEventListener('pointerover',e=>{
    const button=e.target.closest?.('button,summary');
    if (e.pointerType==='mouse' && button && !button.contains(e.relatedTarget)) event('hover');
  },{passive:true});
  update();
  return api;
};
