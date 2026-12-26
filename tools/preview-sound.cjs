// Bundle the existing 25fps WebP frames as VP8 with XC's own sound graph.
const {app,BrowserWindow,session}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert');
const release=path.resolve(__dirname,"../release"),checks=path.join(release,"checks"),web=path.resolve(release,'../www');
const log=s=>fs.appendFileSync(path.join(checks,"demo.log"),s+"\n");
fs.writeFileSync(path.join(checks,"demo.log"),"");
app.setPath('userData',fs.mkdtempSync(path.join(checks,"demo-")));
app.disableHardwareAcceleration();
const cat=Buffer.concat;
const integer=(n,len=Math.max(1,Math.ceil(Math.log2(n+1)/8)))=>{const b=Buffer.alloc(len);b.writeUIntBE(n,0,len);return b};
const tag=(id,...contents)=>{
  const data=cat(contents.map(c=>typeof c==="number"?integer(c):Buffer.from(c)));
  let n=1;while(data.length>=2**(7*n)-1)n++;
  return cat([Buffer.from(id,'hex'),integer(2**(7*n)+data.length,n),data]);
};
function mux(audio) {
  const frameData=fs.readFileSync(path.join(release,'XC-boot.webp'));
  const blocks=[];
  let ms=0;
  for(let i=12;i<frameData.length;){
    const size=frameData.readUInt32LE(i+4);
    if(frameData.toString('ascii',i,i+4)==='ANMF'){
      const d=i+24;assert.equal(frameData.toString('ascii',d,d+4),'VP8 ');
      blocks.push([ms,1,frameData.subarray(d+8,d+8+frameData.readUInt32LE(d+4))]);
      ms+=frameData.readUIntLE(i+20,3);
    }
    i+=8+size+(size%2);
  }
  assert.equal(ms,16000);assert.equal(blocks.length,400);
  audio.forEach((packet,i)=>blocks.push([20*i,2,Buffer.from(packet,'base64')]));
  const real=n=>{const b=Buffer.alloc(8);b.writeDoubleBE(n);return b};
  const ebml=tag("1a45dfa3",tag("4286",1),tag("42f7",1),tag("42f2",4),tag("42f3",8),tag("4282","webm"),tag("4287",4),tag("4285",2));
  const info=tag("1549a966",tag("2ad7b1",1000000),tag("4489",real(ms)),tag("4d80","XC"),tag("5741","XC"));
  const tracks=tag("1654ae6b",
    tag("ae",tag("d7",1),tag("73c5",1),tag("83",1),tag("86","V_VP8"),tag("23e383",40000000),tag("e0",tag("b0",1088),tag("ba",612))),
    tag("ae",tag("d7",2),tag("73c5",2),tag("83",2),tag("86","A_OPUS"),
      tag("63a2",Buffer.from("4f707573486561640101380180bb0000000000","hex")),
      tag("56aa",6500000),tag("56bb",80000000),tag("e1",tag("b5",real(48000)),tag("9f",1))));
  const cluster=tag("1f43b675",tag("e7",0),...blocks.sort((a,b)=>a[0]-b[0]).map(([t,k,data])=>tag("a3",Buffer.from([128+k,t>>8,t&255,128]),data)));
  return cat([ebml,tag("18538067",info,tracks,cluster)]);
}
async function demo(){
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
 const page=win.webContents;
 page.setAudioMuted(true);
 session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')||d.resourceType==='script'}));
 await win.loadFile(path.join(web,'index.html'));
 const run=code=>page.executeJavaScript(code);
 const wav=fs.readFileSync(path.join(web,'assets/reactor.wav')).toString('base64');
 const sound=fs.readFileSync(path.join(web,'reactor.js'),'utf8');
 const result=await run("(async()=>{"+sound+"\nconst cues="+fs.readFileSync(path.join(checks,"cues.json"),"utf8")+";const data='"+wav+"';"+(async function render(){
   const rate=48000,ctx=new OfflineAudioContext(1,rate*16,rate);
   window.AudioContext=function(){return ctx};
   window.fetch=async()=>({ok:true,arrayBuffer:async()=>Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer});
   Object.defineProperty(document,'hidden',{get:()=>false});
   // OfflineAudioContext suspensions are our sample-accurate scheduling points.
   Object.defineProperty(ctx,'state',{get:()=>"running"});
   const stage=document.querySelector('#orb-stage');
   const choice=document.querySelector('#reactor-sound');choice.value="normal";
   const mixer=window.createXCReactor(stage,choice,()=>{});
   await mixer.ready;
   const times=new Map();
   for (const [ms,key,val] of cues) {
     if(!times.has(ms)) times.set(ms,[]);
     times.get(ms).push([key,val]);
   }
   for(const [ms,actions] of times){
     ctx.suspend(ms/1000).then(async()=>{
       for(const [key,val] of actions){
         if(key==="modulate")mixer.modulate(...val);
         else if(key==="shutdown")mixer.shutdown();
         else if(key==="state"){stage.dataset.mode=val;mixer.update();}
         else mixer.event(key);
       }
       await Promise.resolve();
       await ctx.resume();
     });
   }
   const samples=(await ctx.startRendering()).getChannelData(0);
   let peak=0;
   for(let i=0;i<samples.length;i++){
     samples[i]*=Math.min(1,(samples.length-i)/11000)*1.8;
     peak=Math.max(peak,Math.abs(samples[i]));
   }
   const packets=[];let error;
   const enc=new AudioEncoder({output:chunk=>{
     const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);packets.push(btoa(String.fromCharCode(...bytes)));
   },error:e=>error=e.message});
   enc.configure({codec:'opus',numberOfChannels:1,sampleRate:rate,bitrate:96000,opus:{frameDuration:20000}});
   for(let i=0;i<samples.length;i+=960){
     const frame=new AudioData({format:"f32",sampleRate:rate,numberOfFrames:960,numberOfChannels:1,timestamp:Math.round(i*1e6/rate),data:samples.slice(i,i+960)});
     enc.encode(frame);frame.close();
   }
   await enc.flush();enc.close();
   return {peak,packets,error};
 }).toString().replace('async function render(){','').slice(0,-1)+"})()");
 log([result.peak,result.packets.length,result.error]);
 assert(result.peak>.05 && result.peak<1 && result.packets.length>=800);
 const video=mux(result.packets);
 fs.writeFileSync(path.join(release,'XC-boot.webm'),video);
 const check=await run(`new Promise((resolve,reject)=>{
   const player=document.createElement("video");
   player.src="../release/XC-boot.webm";player.muted=true;player.volume=0;document.body.appendChild(player);
   player.onerror=()=>reject(Error("Video failed to load"));
   player.onended=()=>resolve([player.duration,player.videoWidth,player.videoHeight,player.webkitDecodedFrameCount,player.webkitAudioDecodedByteCount]);
   player.play().catch(reject);
 })`);
 log(JSON.stringify(check));assert.equal(check[1],1088);assert(check[3]>0 && check[4]>0);log("PASS");
}
app.whenReady().then(demo).then(()=>app.exit(0)).catch(e=>{log(e.stack);app.exit(1)});
setTimeout(()=>{log("timeout");app.exit(1)},150000);
