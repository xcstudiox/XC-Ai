// Render XC's actual propulsion graph into stereo PCM without using a mic or speakers.
const { app, BrowserWindow, session }=require('electron');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const dir=path.resolve('release/checks');
fs.mkdirSync(dir,{recursive:true});
app.setPath('userData',fs.mkdtempSync(path.join(dir,'mix-')));
app.commandLine.appendSwitch('mute-audio');
app.disableHardwareAcceleration();
const logfile=path.join(dir,'engine.log');
fs.writeFileSync(logfile,'');
const log=s=>fs.appendFileSync(logfile,s+'\n');

async function render(){
  const rate=48000,seconds=8,frames=rate*seconds;
  const ctx=new OfflineAudioContext(2,frames,rate);
  window.AudioContext=function(){return ctx;};
  Object.defineProperty(document,'hidden',{get:()=>false});
  Object.defineProperty(ctx,'state',{get:()=>'running'});
  document.body.classList.add('in-flight');
  window.fetch=async()=>{throw Error('No external samples for jets');};
  const mixer=window.createXCReactor(document.body,document.createElement('select'),()=>{});
  const session=new AbortController(),fire=propulsion(mixer,session.signal);
  const smooth=x=>Math.max(0,Math.min(1,x));
  for(let frame=1;frame<seconds*30;frame++){
    const t=frame/30;
    ctx.suspend(t).then(()=>{
      const drive=smooth((t-.8)*2)*smooth((6.84-t)*1.3);
      const boost=t>=3 && t<5.67;
      if(frame===24)mixer.event('launch');
      if(frame===121)mixer.event('roll');
      fire({running:t>.8,thrust:.1+drive*.82,speed:drive*(boost?92:39),boost,
        lift:drive*.25,bank:Math.sin(t*2)*drive,brake:t>=6 && t<6.52});
      if(frame===222)session.abort();
      ctx.resume();
    });
  }
  const result=await ctx.startRendering(),pcm=new Int16Array(frames*2);
  const peaks=[0,0],energy=Array(seconds).fill(0);
  for(let c=0;c<2;c++){
    const data=result.getChannelData(c);
    for(let f=0;f<frames;f++){
      const x=data[f];
      peaks[c]=Math.max(peaks[c],Math.abs(x));
      energy[Math.floor(f/rate)]+=x*x/(2*rate);
      pcm[2*f+c]=Math.round(32767*Math.max(-1,Math.min(1,x)));
    }
  }
  const bytes=new Uint8Array(pcm.buffer),parts=[];
  for(let k=0;k<bytes.length;k+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(k,k+24576))));
  return {parts,peaks,energy};
}
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest((request,next)=>next({cancel:!request.url.startsWith('data:')}));
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadURL('data:text/html,<body></body>');
  const mixer=fs.readFileSync('www/reactor.js','utf8');
  const engine=fs.readFileSync('www/propulsion.js','utf8').replace('export function propulsion','function propulsion');
  const result=await win.webContents.executeJavaScript(mixer+'\n'+engine+'\n('+render.toString()+')()');
  const {peaks,energy}=result;
  log(JSON.stringify({peaks,energy}));
  assert.ok(peaks.every(p=>p>.02 && p<1),'engine volume and clipping');
  assert.ok(energy[4]>energy[0]*2 && energy[7]<energy[4]*.1,'hover, boost and shutdown envelopes');
  const bytes=Buffer.from(result.parts.join(''),'base64');
  const head=Buffer.from('524946460000000057415645666d7420100000000100020080bb000000ee0200040010006461746100000000','hex');
  head.writeUInt32LE(bytes.length+36,4);head.writeUInt32LE(bytes.length,40);
  fs.writeFileSync('release/XC-flight-sound.wav',Buffer.concat([head,bytes]));
  log('PASS stereo launch, boost, roll, braking and fade');
  app.exit(0);
}).catch(e=>{log(e.stack);app.exit(1);});
setTimeout(()=>app.exit(1),90000);
