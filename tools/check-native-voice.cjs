// Run with Electron on Windows. Exercise Chromium's actual capture API and XC's
// permission handler with a synthetic file as the only microphone.
const {app,BrowserWindow,session,ipcMain}=require("electron");
const fs=require("node:fs"),path=require("node:path");
const {fixture}=require("./check-listening.cjs");
const checks=path.resolve(__dirname,"../release/checks");
fs.mkdirSync(checks,{recursive:true});
const profile=fs.mkdtempSync(path.join(checks,"native-"));
app.setPath("userData",profile);
const audio=path.join(profile,"question.wav");
const logPath=path.join(checks,"native-voice.log");
const log=s=>fs.appendFileSync(logPath,s+"\n");
fs.writeFileSync(logPath,"");
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-file-for-fake-audio-capture",audio);
for(const k of Object.keys(process.env))if(k.endsWith("_API_KEY"))delete process.env[k];
BrowserWindow.prototype.show=function(){};
const fail=e=>{log(e.stack||e.message);app.exit(1);};
app.on("browser-window-created",(_,win)=>{
  const page=win.webContents;
  page.setAudioMuted(true);
  page.setBackgroundThrottling(false);
  page.once("did-finish-load",async()=>{
    try {
      await page.executeJavaScript('('+function(){
        Object.defineProperty(document,"hidden",{get:()=>false});
        window.speechSynthesis.getVoices=()=>[{voiceURI:"test",localService:true,name:"test",lang:"xx"}];
        window.speechSynthesis.speak=u=>{window.lastTestAnswer=u.text;u.onstart?.();u.onend?.();};
        const mode=document.querySelector("#orb-stage");
        window.historyModes=[];
        document.dispatchEvent(new Event('visibilitychange'));
        new MutationObserver(()=>{
          if(historyModes.at(-1)!==mode.dataset.mode)historyModes.push(mode.dataset.mode);
        }).observe(mode,{attributes:true,attributeFilter:["data-mode"]});
      }.toString()+')()');
      const start=Date.now();
      let previous;
      while(Date.now()-start<60000){
        await new Promise(r=>setTimeout(r,180));
        const data=await page.executeJavaScript('({modes:historyModes.join(" "),hint:document.querySelector("#mic-hint").textContent,answer:window.lastTestAnswer||"",notice:document.querySelector("#toast").textContent})');
        if(data.notice.startsWith("Connect an AI provider"))throw Error("Local question was not recognized");
        const info=JSON.stringify(data);
        if(info!==previous){log(info);previous=info;}
        if(data.modes.includes("listening") && /for you/i.test(data.answer)){
          log("PASS - virtual capture to Windows recognition to spoken local answer");
          app.quit();return;
        }
      }
      throw new Error("No spoken time answer");
    } catch(e){fail(e);}
  });
});
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest((d,done)=>done({cancel:!/^http:\/\/127\.0\.0\.1:/.test(d.url)}));
  const sample=await fixture();
  const data=Buffer.concat([Buffer.alloc(96000),sample,Buffer.alloc(128000)]);
  const wav=Buffer.from("524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000","hex");
  wav.writeUInt32LE(data.length+36,4);wav.writeUInt32LE(data.length,40);
  fs.writeFileSync(audio,Buffer.concat([wav,data]));
  require("../electron/main.cjs");
  ipcMain.removeHandler("xc:device");
  ipcMain.handle("xc:device",()=>"blocked");
}).catch(fail);
setTimeout(()=>fail(Error("Voice check timed out")),100000);
