// Regression test the real main/preload bridge and tray, with a hidden renderer.
const {app,BrowserWindow,Tray,Menu,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve('release/checks');
fs.mkdirSync(dir,{recursive:true});
app.setPath('userData',fs.mkdtempSync(path.join(dir,'tray-')));
const output=path.join(dir,'tray.log');
fs.writeFileSync(output,'');
const log=s=>fs.appendFileSync(output,s+'\n');
for(const k of ['GEMINI_API_KEY','OPENAI_API_KEY','ANTHROPIC_API_KEY','CLAUDE_API_KEY'])delete process.env[k];
for(const flag of ['mute-audio','use-fake-device-for-media-stream'])app.commandLine.appendSwitch(flag);
app.disableHardwareAcceleration();
process.argv.push('--background');
let menu,icon,shown=0,quitRequested=false;
let testStartup=false,updates=0;
if(process.platform==='win32'){
  // Intercept Electron's settings calls. The user's Windows startup list stays intact.
  app.getLoginItemSettings=item=>{
    assert.deepEqual(item,{path:process.execPath,args:['--background']});
    return {openAtLogin:testStartup};
  };
  app.setLoginItemSettings=item=>{
    assert.equal(item.path,process.execPath);
    assert.deepEqual(item.args,['--background']);
    assert.equal(typeof item.openAtLogin,'boolean');
    testStartup=item.openAtLogin;
    updates++;
  };
  Object.defineProperty(app,'isPackaged',{value:true});
}
const badges=[],tip=Tray.prototype.setToolTip;
Tray.prototype.setToolTip=function(label){badges.push(label);return tip.call(this,label);};
const orig=Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu=function(m){menu=m;icon=this;return orig.call(this,m);};
BrowserWindow.prototype.show=function(){shown++;};
BrowserWindow.prototype.focus=function(){};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.on('browser-window-created',(_,win)=>{
  const page=win.webContents,js=s=>page.executeJavaScript(s);
  page.setAudioMuted(true);
  page.on('console-message',e=>{if(e.level==='error')log(e.message);});
  page.once('did-finish-load',async()=>{
    try{
      const until=async expr=>{
        for(let i=0;i<60;i++){if(await js(expr))return;await sleep(115);}
        throw Error(expr);
      };
      const hidden="document.body.classList.contains('in-tray')";
      const listening="document.querySelector('#mic-button').classList.contains('listening')";
      await until(hidden);
      assert.ok(menu && !win.isVisible() && !shown);
      assert.equal(Menu.getApplicationMenu(),null);
      assert.equal(win.isMenuBarVisible(),false);
      await js(`window.inputs=0;window.live=0;
        window.syntheticDevice=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia=async options=>{
          if(options.video)return syntheticDevice(options);
          inputs++;const ctx=window.testCtx ||=new AudioContext();await ctx.resume();
          const source=ctx.createMediaStreamDestination();
          const track=source.stream.getAudioTracks()[0],stop=track.stop.bind(track);
          live++;track.stop=()=>{live--;stop()};
          return source.stream;
        };void 0`);
      await sleep(850);
      assert.ok(await js('!inputs && !live && !('+listening+')'));
      log('Background launch hidden with no microphone or application menu');
      if(process.platform==='win32'){
        await until("!document.querySelector('#start-at-login').parentElement.hidden");
        assert.equal(updates,0);
        for(const requested of [true,false]){
          await js("document.querySelector('#start-at-login').click()");
          await until("!document.querySelector('#start-at-login').disabled");
          assert.equal(testStartup,requested);
          assert.equal(await js("document.querySelector('#start-at-login').checked"),requested);
        }
        assert.equal(updates,2);
        log('Windows sign-in switch invokes --background only on explicit change (mocked OS settings)');
      }
      const toggle=menu.items.find(i=>i.type==='checkbox');
      const clickToggle=()=>toggle.click(undefined,win,{});
      clickToggle();
      await until("document.body.classList.contains('tray-voice') && live===1");
      await until(listening);
      await sleep(250);assert(badges.some(s=>s.includes('Mic on')),JSON.stringify(badges));
      log('Live microphone tray badge verified');
      clickToggle();
      await until("!document.body.classList.contains('tray-voice') && live===0");
      log('Tray microphone opt-in started one simulated input and released it on disable');
      icon.emit('click');
      await until('!'+hidden);
      assert.equal(shown,1);
      // The test window never comes to the foreground. Chromium supplies a virtual camera.
      const visible=win.isVisible;
      win.isVisible=()=>true;
      await js("Object.defineProperty(document,'hidden',{get:()=>false});window.field=name=>document.querySelector('#v-'+name);void 0");
      const before=await js("syntheticDevice({video:true}).then(s=>{s.getTracks().forEach(t=>t.stop());return 'granted'},e=>e.name)");
      assert.equal(before,'NotAllowedError');
      await js("document.querySelector('#open-vision').click();field('camera').click();void 0");
      await until("field('live').textContent==='Camera on'");
      assert.ok(badges.some(s=>s.includes('Camera on')));
      await js("window.virtualTrack=document.querySelector('#xc-vision video').srcObject.getVideoTracks()[0];void 0");
      menu.items.find(i=>i.label==='Stop visual sharing').click(undefined,win,{});
      await until("virtualTrack.readyState==='ended'&&!window.XCVision.active");
      win.isVisible=visible;
      log('Unapproved camera denied, virtual camera granted only after selection, tray indicator and stop verified');
      win.close();
      await until(hidden);
      assert.ok(!win.isDestroyed() && !win.isVisible());
      app.emit('second-instance',{},['XC.exe']);
      await until('!'+hidden);
      assert.equal(shown,2);
      await js('window.xcDesktop.exit()');
      await until(hidden);
      assert.equal(BrowserWindow.getAllWindows().length,1);
      log('Tray restore, window close, second-instance restore and XC hide passed');
      quitRequested=true;
      menu.items.find(i=>i.label==='Quit XC').click(undefined,win,{});
    }catch(e){log(e.stack);app.exit(1);}
  });
});
app.on('will-quit',()=>{if(quitRequested)log('PASS Quit XC');});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((q,cb)=>cb({cancel:! /^(?:blob:)?http:\/\/127\.0\.0\.1:/.test(q.url)})));
setTimeout(()=>{log('Timeout');app.exit(1);},125000);
require('../electron/main.cjs');
