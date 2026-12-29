// Never use the real profile, microphone or provider. Exercise real WebGL in a hidden renderer.
const {app,BrowserWindow,session}=require('electron');
const {createAppServer}=require('../server');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const action=process.argv.includes('--action');
const views=action||process.argv.includes('--views'),benchmark=process.argv.includes('--benchmark');
const logFile=action?'action.log':benchmark?'benchmark.log':views?'views.log':process.argv.includes('--roll-only')?'roll.log':'flight.log';
const dir=path.resolve('release/checks'),log=t=>fs.appendFileSync(path.join(dir,logFile),t+'\n');
fs.writeFileSync(path.join(dir,logFile),'');
app.setPath('userData',fs.mkdtempSync(path.join(dir,'flight-')));
for(const flag of ['mute-audio','use-fake-device-for-media-stream','enable-unsafe-swiftshader']) app.commandLine.appendSwitch(flag);
if(benchmark||action)for(const name of ['disable-background-timer-throttling','disable-backgrounding-occluded-windows','disable-renderer-backgrounding'])app.commandLine.appendSwitch(name);
if(!benchmark&&!action)app.commandLine.appendSwitch('use-angle','swiftshader');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  const server=createAppServer();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  session.defaultSession.setPermissionRequestHandler((c,p,done)=>done(false));
  const external=[],clips=new Set();
  let watch=false;
  session.defaultSession.webRequest.onBeforeRequest((d,cb)=>{
    const cancel=! /^(?:blob:)?http:\/\/127\.0\.0\.1:/.test(d.url);
    if(watch&&cancel)external.push(new URL(d.url).hostname);
    if(watch&&d.url.includes('/assets/copilot/'))clips.add(d.url);
    cb({cancel});
  });
  const w=new BrowserWindow({show:false,width:1120,height:700,useContentSize:true,webPreferences:{offscreen:benchmark||action,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
  const p=w.webContents,js=code=>p.executeJavaScript(code);
  p.setAudioMuted(true);
  if(benchmark||action){p.setFrameRate(120);p.on('paint',()=>{});}
  p.on('console-message',d=>log(d.level+' '+d.message+' '+d.sourceId+' '+d.lineNumber));
  async function capture(name){
    await js("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))");
    p.invalidate();
    await p.capturePage();
    await sleep(200);
    const img=await p.capturePage();
    fs.writeFileSync(path.join(dir,name+'.png'),img.toPNG());
    log(name+' '+JSON.stringify(img.getSize()));
  }
  await p.loadURL('http://127.0.0.1:'+server.address().port+'/');
  await js(`Object.defineProperty(document,'hidden',{get:()=>false});
      dispatchEvent(new Event("resize"));document.dispatchEvent(new Event('visibilitychange'));
      speechSynthesis.speak=u=>{u.onstart?.();u.onend?.()};
      window.errors=[];addEventListener('error',e=>errors.push(e.message));
      window.by=q=>document.querySelector(q);
      window.key=(code,down=true)=>document.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true}));
      void 0`);
  await js(`window.ask=text=>{by('#message-input').value=text;by('#message-input').form.requestSubmit()};
    window.mode=choice=>{by('#memory-choice').value=choice;by('#memory-choice').dispatchEvent(new Event('change'))};
    ask("Remember that my dog is named Pepper")`);
  await sleep(300);
  assert.ok(await js("localStorage.getItem('xec.conversation.v1').includes('Pepper')"));
  await js("mode('off');ask('Remember that my dog is named Basil')");
  await sleep(250);
  assert.ok(await js("!localStorage.getItem('xec.conversation.v1').includes('Basil')"));
  await js('mode("on");ask("What is my dog’s name?")');
  assert.ok(await js("by('#messages').lastElementChild.textContent.includes('Pepper')"));
  await js("by('#clear-button').click()");
  assert.equal(await js("localStorage.getItem('xec.conversation.v1')"),"[]");
  log('Restored earlier fact, excluded temporary conversation, cleared memory');
  await sleep(9950);
  if(benchmark)log('Baseline rAF '+await js("new Promise(done=>{let n=0;const t=performance.now();const step=()=>{n++;const d=performance.now()-t;if(d>2000)done(n*1000/d);else requestAnimationFrame(step)};requestAnimationFrame(step)})"));
  await js(`import('./flight-model.js').then(({Pilot})=>{
    const move=Pilot.prototype.move;
    Pilot.prototype.move=function(...args){window.pilot=this;return move.apply(this,args)};
    window.choose=(id,v)=>{by(id).value=v;by(id).dispatchEvent(new Event('change'))};
  })`);
  // Deterministic snapshots on slow software GPUs. Only advance requested
  // frames, leaving all scene rendering and controller code in the app.
  if(views)await js(`import('./vendor/three.module.js').then(T=>{
    Object.defineProperty(T.WebGLRenderer.prototype,'setAnimationLoop',{configurable:true,set(original){
      Object.defineProperty(this,'setAnimationLoop',{configurable:true,value:fn=>{
        window.draw=fn;window.gl=this.getContext();
        if(!fn)original.call(this,null);
      }});
    }});
    const look=T.PerspectiveCamera.prototype.lookAt;
    T.PerspectiveCamera.prototype.lookAt=function(...args){
      if(window.sideView && this.layers.mask===1 && this.far===2400){
        this.position.copy(pilot.pos).add(new T.Vector3(2.91,-.72,1.05));
        this.fov=39;
        return look.call(this,pilot.pos);
      }
      return look.apply(this,args);
    };
    window.now=500;window.frames=async n=>{
      for(let i=0;i<n;i++)await new Promise(r=>requestAnimationFrame(()=>{
        window.draw(now+=100);
        const px=new Uint8Array(4);gl.readPixels(2,2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);window.sample=Array.from(px);r();
      }));
    };
  })`);
  const benchmarkTier=process.argv.includes('--high')?'High':'Low';
  if(benchmark){
    await js("localStorage.setItem('xec.preferences.v1',JSON.stringify({flight:{quality:'"+benchmarkTier+"'}}))");
    await p.loadURL('http://127.0.0.1:'+server.address().port+'/');
    await js("Object.defineProperty(document,'hidden',{get:()=>false});window.by=s=>document.querySelector(s);window.key=code=>document.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true}));window.choose=(id,v)=>{by(id).value=v;by(id).dispatchEvent(new Event('change'))};void 0");
    await sleep(10600);
  }
  if(action){
    const folder=path.resolve('www/assets/copilot');
    const cueNames=Object.fromEntries(fs.readdirSync(folder).map(n=>[fs.statSync(path.join(folder,n)).size,n]));
    watch=true;
    await js(`window.spoken=[];window.liveSpeech=[];
      speechSynthesis.speak=u=>{liveSpeech.push(u.text);u.onstart?.();u.onend?.()};
      const cues=${JSON.stringify(cueNames)},decoded=new WeakMap();
      const decode=AudioContext.prototype.decodeAudioData;
      AudioContext.prototype.decodeAudioData=async function(bytes,...args){
        const file=cues[bytes.byteLength];
        const audio=await decode.call(this,bytes,...args);
        if(file)decoded.set(audio,file);
        return audio;
      };
      const startAudio=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(decoded.has(this.buffer))spoken.push(decoded.get(this.buffer));
        return startAudio.apply(this,args);
      };
      window.peak=0;
      const voiceMeter=XCAudio.context.createAnalyser(),wave=new Float32Array(voiceMeter.fftSize);
      XCAudio.voiceBus.connect(voiceMeter);
      window.measureVoice=setInterval(()=>{
        voiceMeter.getFloatTimeDomainData(wave);
        for(const a of wave)peak=Math.max(peak,Math.abs(a));
      },20);
      void 0`);
  }
  await js("by('#message-input').value='Open flight game';by('#message-input').form.requestSubmit()");
  for(let i=0;i<180;i++){
    if(await js("!by('#launch').disabled || by('#flight-info').textContent.includes('WebGL')"))break;
    await sleep(260);
  }
  log(await js("by('#flight-info').textContent"));
  assert.ok(await js("!by('#launch').disabled"));
  await js(`window.meter=XCAudio.context.createAnalyser();
    XCAudio.jetsBus.connect(meter);
    window.jetPeak=()=>{const arr=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(arr);return Math.max(...arr.map(Math.abs))};
    void 0`);
  if(benchmark){
    const gpu=(await app.getGPUInfo('basic')).gpuDevice?.find(d=>d.active);
    log('Adapter '+JSON.stringify({vendor:gpu?.vendorId,device:gpu?.deviceId}));
    const tier=benchmarkTier;
    log('Tier '+tier);
    await js("choose('#flight-quality','"+tier+"');by('#free-flight').click();key('KeyW');void 0");
    const metric=await js(`new Promise(done=>{
      const start=performance.now();let n=0,last=0,peak=0,intervals=[],prev=0;
      const step=t=>{
        const now=performance.now();peak=Math.max(peak,jetPeak());
        if(!last&&now-start>3600)last=now;
        else if(last){n++;intervals.push(Math.round(now-prev));}
        prev=now;
        if(last&&now-last>=8000){
          const context=Array.from(document.querySelectorAll('canvas')).map(x=>x.getContext('webgl2')).find(g=>g&&g.getExtension("WEBGL_debug_renderer_info"));
          const samples=intervals.slice().sort((a,b)=>a-b);
          done({fps:n*1000/(now-last),peak,frames:n,p95ms:samples[Math.floor(samples.length*.95)],buffer:[context.drawingBufferWidth,context.drawingBufferHeight],dt:intervals.slice(-13),renderer:context?.getParameter(context.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)});return;
        }
        requestAnimationFrame(step);
      };requestAnimationFrame(step);
    })`);
    log(JSON.stringify(metric));assert(metric.fps>0&&metric.peak>0);
    app.exit(0);return;
  }
  if(views){
    const frames=async n=>{
      await js('frames('+n+')');
      assert.ok(await js('!gl.isContextLost() && sample[3]>0'));
    };
    await frames(3);
    if(action){
      await js(`Promise.all([import('./flight-ragdoll.js'),import('./flight-look.js')]).then(([{SuitRagdoll},{ChaseLook}])=>{
        const start=SuitRagdoll.prototype.start,update=ChaseLook.prototype.update;
        SuitRagdoll.prototype.start=function(...args){window.tumble=this;return start.apply(this,args)};
        ChaseLook.prototype.update=function(...args){window.look=this;return update.apply(this,args)};
        peak=0;
      })`);
      await sleep(850);
      await capture('action-menu');
      await js("by('#motion-open').click()");
      await frames(5);
      assert.equal(await js("by('#motion-select').options.length"),106);
      assert.ok(await js("!by('#motion-panel').hidden && by('#motion-seek').valueAsNumber>0"));
      await capture('action-motion');
      await js("by('#motion-play').click();by('#motion-select').selectedIndex=0;by('#motion-select').dispatchEvent(new Event('change'));by('#motion-prev').click()");
      await frames(3);
      assert.equal(await js("by('#motion-count').textContent"),'106 / 106');
      assert.equal(await js("by('#motion-seek').valueAsNumber"),0);
      await js("by('#motion-next').click();by('#motion-play').click()");
      await frames(3);
      assert.equal(await js("by('#motion-count').textContent"),'1 / 106');
      assert.ok(await js("by('#motion-seek').valueAsNumber>0"));
      await js("by('#motion-back').click()");
      assert.ok(await js("by('#motion-panel').hidden && !by('#flight-intro').hidden"));
      await js("choose('#flight-light','12');choose('#flight-quality','Medium');by('#free-flight').click();void 0");
      await frames(3);
      assert.equal(await js('document.elementFromPoint(560,350).tagName'),'CANVAS');
      p.sendInputEvent({type:'mouseDown',x:530,y:350,button:'left',clickCount:1});
      p.sendInputEvent({type:'mouseMove',x:735,y:274,button:'left',modifiers:['leftButtonDown']});
      p.sendInputEvent({type:'mouseUp',x:735,y:274,button:'left',clickCount:1});
      await sleep(120);
      await frames(3);
      log(await js("JSON.stringify({yaw:look.yaw,pitch:look.pitch,spoken,errors})"));
      assert.ok(await js("look.yaw<-.35&&look.pitch>.1"));
      await js("key('KeyW')");
      await frames(6);
      assert.ok(await js("pilot.yaw<-.2&&pilot.pos.x>0&&pilot.pos.y>38"));
      await js("key('KeyR');key('KeyF');pilot.pos.set(0,9,-195);pilot.vel.set(0,0,-64);pilot.speed=64;key('KeyW')");
      await frames(5);
      log(await js("JSON.stringify({crash:window.tumble?.kind,pos:pilot.pos,spoken,errors})"));
      assert.ok(await js("tumble.active&&tumble.kind==='bridge'"));
      await capture('action-bridge');
      await js("key('KeyW',false)");
      await frames(12);
      log(await js("JSON.stringify({wet:tumble.wet,active:tumble.active,pos:pilot.pos,spoken})"));
      assert.ok(await js("tumble.wet&&tumble.active"));
      await capture('action-water');
      await js("key('Space')");
      await frames(10);
      assert.ok(await js("!tumble.active&&pilot.pos.y>2.7"));
      await js("key('Space',false);choose('#flight-quality','Low')");
      for(const [kind,spawn,n] of [
        ['tree','pilot.pos.set(49.2,4.34,15);pilot.vel.set(0,0,-45);pilot.speed=45;key("KeyW")',4],
        ['building','pilot.pos.set(76,14,-31);pilot.vel.set(0,0,-56);pilot.speed=56;key("KeyW")',5],
        ['highway','pilot.pos.set(363,15,-54);pilot.vel.set(0,-26,-53);pilot.speed=59;key("KeyW");key("KeyC")',4],
        ['fall','pilot.pos.set(0,10.97,-208);pilot.grounded=true;pilot.touch=1;key("KeyW");key("ShiftLeft")',16]
      ]){
        await js("key('KeyR');"+spawn+";void 0");
        await frames(n);
        log(kind+' '+await js("JSON.stringify({type:tumble.kind,pos:pilot.pos,caption:by('#flight-radio').textContent})"));
        assert.equal(await js("tumble.kind"),kind);
        if(kind==='tree')await capture('action-tree');
      }
      await js("key('KeyW',false);key('ShiftLeft',false)");
      await frames(14);
      assert.ok(await js('tumble.wet'));
      await js("by('#retry-flight').click();choose('#flight-quality','High');by('#free-flight').click();pilot.pos.set(0,2.8,0);key('KeyC');key('KeyW');void 0");
      await frames(5);
      await js("key('KeyC',false)");
      await frames(8);
      log(await js("JSON.stringify({skim:pilot.skim,pos:pilot.pos,errors})"));
      assert.ok(await js("pilot.skim>.7&&!pilot.submerged&&!tumble.active&&!by('#flight-drone')&&!spoken.includes('risk-terrain.wav')"));
      await capture('action-skim');
      await js("key('KeyC')");
      await frames(11);
      log(await js("JSON.stringify({depth:pilot.pos.y,submerged:pilot.submerged,speed:pilot.speed,errors})"));
      assert.ok(await js("pilot.submerged&&pilot.pos.y< -2&&pilot.speed<42&&by('#speed').textContent.includes('DEEP')"));
      await js("key('KeyC',false)");
      await frames(4);
      await capture('action-dive');
      await js("key('Space')");
      for(let i=0;i<18;i++){
        await frames(1);
        if(!await js('pilot.submerged'))break;
      }
      assert.ok(await js("!pilot.submerged&&!tumble.active"));
      await frames(1);
      await capture('action-breach');
      await js("key('Space',false);key('KeyW',false);key('KeyV');key('KeyR');window.prevSpeech=spoken.length;pilot.pos.set(0,5,0);key('KeyC');void 0");
      await frames(16);
      assert.ok(await js("pilot.submerged&&spoken.length===prevSpeech&&by('#flight-radio').textContent.includes('flight')"));
      await js("key('KeyC',false)");
      log(await js("JSON.stringify({spoken,errors})"));
      assert.ok(await js("spoken.includes('launch.wav')&&spoken.includes('splash.wav')"));
      await js("by('#retry-flight').click()");
      await js("by('#rescue-flight').click();key('KeyK');void 0");
      await frames(9);
      await capture('action-rescue');
      log(await js("JSON.stringify({hud:by('#rescue-hud').textContent,shots:pilot.combat?.guns.map(g=>g.hp),errors})"));
      assert.ok(await js("pilot.combat?.guns[0].hp<100 && pilot.combat.energy<100"));
      await js("key('KeyK',false);key('KeyT');key('KeyG')");
      await frames(14);
      assert.ok(await js("pilot.combat.guns[1].hp<100"));
      await js("key('KeyG',false);by('#retry-flight').click();by('#walk-flight').click();key('KeyX');void 0");
      await frames(5);
      assert.ok(await js("pilot.grounded&&pilot.pos.x>50.06"));
      await js("key('KeyX',false);key('KeyJ')");
      await frames(3);
      assert.ok(await js("pilot.jumping&&pilot.pos.y>4"));
      await js("key('KeyJ',false);by('#retry-flight').click();by('#free-flight').click();pilot.pos.set(76,4.1,-6);pilot.elapsed=2;void 0");
      await frames(6);
      await capture('action-park');
      await js("by('#retry-flight').click()");
      w.setContentSize(390,844);await frames(4);await sleep(870);
      await capture('action-phone');
      await js("by('#motion-open').click();const slider=by('#motion-seek');slider.value=460;slider.dispatchEvent(new Event('input'))");
      await frames(3);
      assert.ok(await js("by('#motion-play').textContent==='Play' && by('#motion-seek').value==='460' && by('#motion-panel').scrollWidth<=by('#motion-panel').clientWidth"));
      await capture('action-phone-motion');
      await js("by('#motion-back').click()");
      log('Offline voice '+await js("JSON.stringify({peak,liveSpeech})")+' files '+clips.size+' outside requests '+external.length);
      assert.equal(clips.size,29);
      assert.deepEqual(external,[]);
      assert.ok(await js("clearInterval(measureVoice);peak>.01&&liveSpeech.length===0"));
      watch=false;
      await js("by('#flight-exit').click()");
      assert.ok(await js("by('#flight').hidden&&!by('#flight canvas')&&by('#flight-radio').hidden"));
      assert.deepEqual(await js('errors'),[]);
      assert.doesNotMatch(fs.readFileSync(path.join(dir,logFile),'utf8'),/shader error|INVALID_OPERATION|INVALID_ENUM|FRAMEBUFFER_INCOMPLETE/i);
      log('PASS');app.exit(0);return;
    }
    await capture('meridian-menu');
    await js("choose('#flight-light','12');choose('#flight-quality','Medium');by('#walk-flight').click();key('KeyW')");
    await frames(4);
    assert.ok(await js("pilot.grounded && pilot.pos.z < -33.26 && pilot.walk>.7 && by('#gates').textContent==='WALKING'"));
    await capture('meridian-walk');
    await js("key('ShiftLeft');key('KeyD')");
    await frames(2);
    assert.ok(await js('pilot.speed>2 && pilot.yaw<0'));
    await js("key('KeyD',false);key('ShiftLeft',false);key('KeyW',false);key('Space')");
    await frames(2);
    assert.ok(await js('!pilot.grounded && pilot.vel.y>0'));
    await js("by('#retry-flight').click();choose('#flight-light','12');choose('#flight-quality','Ultra');by('#free-flight').click()");
    await frames(1);
    for(const [name,x,y,z] of [['eastbank',831,63,-90],['vaults',-710,20,-841],['river',-921,114,-910],['alpine',300,226,-1760]]){
      await js("pilot.pos.set("+x+","+y+","+z+");pilot.vel.set(0,0,0);pilot.elapsed=2;void 0");
      await frames(2);await capture('meridian-'+name);
    }
    await js("pilot.pos.set(55,3.74,-32);pilot.elapsed=2;pilot.touch=1;void 0");
    await frames(2);await capture('meridian-street');
    assert.ok(await js('pilot.grounded'));
    await js("key('Space')");await frames(2);
    assert.ok(await js("!pilot.grounded"));
    await js("by('#retry-flight').click();choose('#flight-light','23');choose('#flight-quality','Cinematic');by('#free-flight').click()");
    await frames(1);
    await js("pilot.pos.set(45,93,-84); pilot.elapsed=1; void 0");
    await frames(2);await capture('meridian-night');
    await js("by('#retry-flight').click();choose('#flight-quality','Medium');choose('#flight-light','cycle');by('#free-flight').click();key('KeyW');key('ShiftLeft')");
    await frames(1);
    await js("for(let i=0;i<15;i++)pilot.move(.06,{forward:1,lift:0,turn:0,boost:true},()=>false,()=>{});void 0");
    await frames(2);await capture('meridian-boost');
    assert.ok(await js('pilot.speed>140'));
    await js('window.sideView=true');
    await frames(1);await capture('meridian-profile');
    await js('window.sideView=false');
    for(const direction of [-1,1]){
      const code=direction<0?'KeyA':'KeyD';
      await js("key('KeyR');key('KeyW');key('"+code+"');pilot.elapsed=1.25;pilot.pos.y=67;void 0");
      await frames(5);
      assert.ok(await js("pilot.yaw*"+direction+"<0 && pilot.bank*"+direction+">.8 && pilot.pos.x*"+direction+">0"));
      await capture(direction<0?'meridian-left':'meridian-right');
      await js("key('"+code+"',false);key('KeyW',false)");
    }
    await js("by('#retry-flight').click();choose('#flight-quality','Low');choose('#flight-light','6.55')");
    w.setContentSize(390,844);await frames(2);await capture('meridian-portrait');
    await js("by('#walk-flight').click()");await frames(1);
    await capture('meridian-touch-walk');
    assert.ok(await js("['#walk-flight','#free-flight','#launch'].every(sel=>by(sel).disabled===false)"));
    assert.ok(await js("by('[data-key=Space]').textContent==='FLY' && by('[data-key=ShiftLeft]').textContent==='RUN'"));
    await js("by('#flight-exit').click()");
    assert.deepEqual(await js('errors'),[]);
    assert.doesNotMatch(fs.readFileSync(path.join(dir,logFile),'utf8'),/shader error|INVALID_OPERATION|INVALID_ENUM|FRAMEBUFFER_INCOMPLETE/i);
    log('PASS');app.exit(0);return;
  }
  await capture('flight-title');
  if(process.argv.includes('--roll-only')){
    await js("by('#free-flight').click();key('KeyW');key('ShiftLeft')");
    for(let i=0;i<65 && !await js("parseInt(by('#speed').textContent)>180");i++)await sleep(175);
    assert.ok(await js("parseInt(by('#speed').textContent)>180"));
    await js("key('KeyQ');key('Space');key('KeyD')");
    await capture('flight-roll');
    await js("by('#flight-exit').click()");
    assert.deepEqual(await js("errors"),[]);
    assert.doesNotMatch(fs.readFileSync(path.join(dir,logFile),'utf8'),/shader error|INVALID_OPERATION/i);
    log('PASS');
    app.exit(0);return;
  }
  await js("by('#launch').click();key('KeyW')");
  await capture('flight-air');
  for(let i=0;i<100;i++){
    if(await js("by('#gates').textContent.startsWith('1 ')"))break;
    await sleep(260);
  }
  await js("key('KeyW',false)");
  await capture('flight-gate');
  assert.ok(await js("by('#gates').textContent.startsWith('1 ')"));
  await js("by('#retry-flight').click();by('#free-flight').click();key('KeyW');key('ShiftLeft')");
  for(let i=0;i<75 && !await js("by('#flight').classList.contains('overdrive') && parseInt(by('#speed').textContent)>180");i++)await sleep(175);
  assert.ok(await js("by('#flight').classList.contains('overdrive') && by('#gates').textContent==='FREE FLIGHT'"));
  log("Boost speed "+await js("by('#speed').textContent"));
  await capture('flight-boost');
  const peak=await js('jetPeak()');
  log('Web Audio engine output '+peak);assert.ok(Number.isFinite(peak) && peak>.001);
  await js("XCAudio.jetsBus.disconnect(meter);void 0");
  await js("key('KeyD');key('KeyQ');key('Space')");
  await capture('flight-roll');
  await js("for(const code of ['KeyW','KeyD','KeyQ','ShiftLeft','Space'])key(code,false);key('KeyR')");
  await js("by('#retry-flight').click(); choose('#flight-light','12');choose('#flight-quality','Ultra');by('#free-flight').click()");
  await js("pilot.pos.set(55,4.12,-32);key('KeyC');void 0");
  await capture('flight-street');
  assert.ok(await js("pilot.grounded"));
  await js("key('KeyC',false);key('Space')");
  await capture('flight-takeoff');
  assert.ok(await js("!pilot.grounded"));
  await js("by('#retry-flight').click(); choose('#flight-light','23');choose('#flight-quality','Cinematic');by('#free-flight').click()");
  await js("pilot.pos.set(40,112,-84);pilot.yaw=-.64;void 0");
  await capture('flight-night');
  await js("by('#retry-flight').click();choose('#flight-quality','Low');choose('#flight-light','6.55');by('#free-flight').click()");
  await capture('flight-dawn');
  await js("by('#retry-flight').click();choose('#flight-quality','Medium');choose('#flight-light','cycle');by('#free-flight').click()");
  w.setContentSize(390,844);
  await js("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))");
  assert.ok(await js("Number(by('#flight canvas').dataset.aspect) < .5"));
  await capture('flight-mobile');
  await js("by('#retry-flight').click()");
  await capture('flight-touch');
  await js("by('#flight-exit').click()");
  assert.ok(await js("by('#flight').hidden && !by('#flight canvas') && !by('.app-shell').inert"));
  assert.deepEqual(await js("errors"),[]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,logFile),'utf8'),/shader error|INVALID_OPERATION|INVALID_ENUM|FRAMEBUFFER_INCOMPLETE/i);
  log('PASS');
  app.exit(0);
}).catch(e=>{log(e.stack);app.exit(1)});
setTimeout(()=>{log('Timeout');app.exit(1);},1200000);
