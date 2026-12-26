// Never use the real profile, microphone or provider. Exercise real WebGL in a hidden renderer.
const {app,BrowserWindow,session}=require('electron');
const {createAppServer}=require('../server');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve('release/checks'),log=t=>fs.appendFileSync(path.join(dir,'flight.log'),t+'\n');
fs.writeFileSync(path.join(dir,'flight.log'),'');
app.setPath('userData',fs.mkdtempSync(path.join(dir,'flight-')));
for(const flag of ['mute-audio','use-fake-device-for-media-stream','enable-unsafe-swiftshader']) app.commandLine.appendSwitch(flag);
app.commandLine.appendSwitch('use-angle','swiftshader');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
  const server=createAppServer();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  session.defaultSession.setPermissionRequestHandler((c,p,done)=>done(false));
  session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:! /^(?:blob:)?http:\/\/127\.0\.0\.1:/.test(d.url)}));
  const w=new BrowserWindow({show:false,width:1120,height:700,useContentSize:true,webPreferences:{backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
  const p=w.webContents,js=code=>p.executeJavaScript(code);
  p.setAudioMuted(true);
  p.on('console-message',d=>log(d.level+' '+d.message+' '+d.sourceId+' '+d.lineNumber));
  async function capture(name){
    await sleep(480);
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
  await sleep(6650);
  await js("by('#message-input').value='Open flight game';by('#message-input').form.requestSubmit()");
  for(let i=0;i<180;i++){
    if(await js("!by('#launch').disabled || by('#flight-info').textContent.includes('WebGL')"))break;
    await sleep(260);
  }
  log(await js("by('#flight-info').textContent"));
  assert.ok(await js("!by('#launch').disabled"));
  await capture('flight-title');
  await js("by('#launch').click();key('KeyW')");
  await capture('flight-air');
  for(let i=0;i<100;i++){
    if(await js("by('#gates').textContent.startsWith('1 ')"))break;
    await sleep(260);
  }
  await js("key('KeyW',false)");
  await capture('flight-gate');
  assert.ok(await js("by('#gates').textContent.startsWith('1 ')"));
  w.setContentSize(390,844);
  await js("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))");
  assert.ok(await js("Number(by('#flight canvas').dataset.aspect) < .5"));
  await capture('flight-mobile');
  await js("by('#flight-exit').click()");
  assert.ok(await js("by('#flight').hidden && !by('#flight canvas') && !by('.app-shell').inert"));
  assert.deepEqual(await js("errors"),[]);
  log('PASS');
  app.exit(0);
}).catch(e=>{log(e.stack);app.exit(1)});
setTimeout(()=>{log('Timeout');app.exit(1);},200000);
