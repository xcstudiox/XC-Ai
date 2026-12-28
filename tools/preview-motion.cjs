// Render XC's real HUD in isolation, using scripted voice levels and a fixed timestep.
// No provider, microphone, speech, credentials or user profile are involved.
const {app, BrowserWindow, session} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const checks = path.join(root, "release", "checks");
fs.mkdirSync(checks, {recursive:true});
app.setPath("userData", fs.mkdtempSync(path.join(checks,"preview-")));
app.disableHardwareAcceleration();
const log = msg => fs.appendFileSync(path.join(checks,"motion.log"),msg+"\n");
fs.writeFileSync(path.join(checks,"motion.log"),"");

// Combine Chromium-encoded WebP frames without a second compression pass.
function chunk(id, data) {
  const header=Buffer.alloc(8);
  header.write(id);
  header.writeUInt32LE(data.length,4);
  return Buffer.concat([header,data,Buffer.alloc(data.length%2)]);
}
function webp(width,height,images,delay) {
  const info=Buffer.alloc(10);
  info[0]=2;
  info.writeUIntLE(width-1,4,3);
  info.writeUIntLE(height-1,7,3);
  const frame=Buffer.alloc(16);
  frame.writeUIntLE(width-1,6,3);
  frame.writeUIntLE(height-1,9,3);
  frame.writeUIntLE(delay,12,3);
  frame[15]=2;
  const profile=[];
  const frames=images.map((image,index)=>{
    assert.equal(image.toString("ascii",8,12),"WEBP");
    const data=[frame];
    let compressed=false;
    // Chromium can include an extended header and a color profile. The animation
    // shares one profile, while each ANMF contains only its compressed pixels.
    for(let offset=12;offset<image.length;) {
      const tag=image.toString("ascii",offset,offset+4);
      const length=image.readUInt32LE(offset+4);
      const end=offset+8+length+(length%2);
      assert.ok(end<=image.length);
      const bytes=image.subarray(offset,end);
      if(tag==="ICCP"&&!index) {profile.push(bytes);info[0]|=32;}
      if(tag==="ALPH") {data.push(bytes);info[0]|=16;}
      if(tag==="VP8 "||tag==="VP8L") {data.push(bytes);compressed=true;}
      offset=end;
    }
    assert.ok(compressed);
    return chunk("ANMF",Buffer.concat(data));
  });
  return chunk("RIFF",Buffer.concat([Buffer.from("WEBP"),chunk("VP8X",info),...profile,chunk("ANIM",Buffer.alloc(6)),...frames]));
}

async function render() {
  const width=1088, height=612, delay=40;
  session.defaultSession.webRequest.onBeforeRequest((details,done)=>{
    const url=new URL(details.url);
    const allowed=url.protocol==="file:" && (details.resourceType!=="script" || url.pathname.endsWith("/hud.js"));
    done({cancel:!allowed});
  });
  const win=new BrowserWindow({
    show:false,frame:false,width,height,useContentSize:true,
    webPreferences:{backgroundThrottling:false,contextIsolation:true,sandbox:true}
  });
  const page=win.webContents;
  page.setAudioMuted(true);
  const run=code=>page.executeJavaScript(code);
  await win.loadFile(path.join(root,"www","index.html"));
  await run(`(async()=>{
    const el=selector=>document.querySelector(selector);
    document.documentElement.dataset.motion="full";
    window.cues=[];
    window.XCAudio={event:name=>window.cues.push([current,name]),
      modulate:(...values)=>{if(current%120===0) window.cues.push([current,"modulate",values])}};
    el(".app-shell").inert=false;
    Object.defineProperty(document,"hidden",{get:()=>false});
    const stage=el(".orb-stage");
    const raf=window.requestAnimationFrame.bind(window);
    const pending=new Map();
    let current=0, id=0, level=0;
    window.requestAnimationFrame=fn=>{pending.set(++id,fn);return id;};
    window.cancelAnimationFrame=token=>pending.delete(token);
    window.setInterval=()=>0;
    performance.now=()=>current;
    window.XCHud.start(stage,()=>level);
    const base=Date.now();
    const canvas=document.createElement("canvas");
    const g=canvas.getContext("2d",{alpha:false});
    canvas.width=innerWidth; canvas.height=innerHeight;
    const next=()=>new Promise(resolve=>raf(resolve));
    window.encode=async data=>{
      const encoded=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"image/png"}));
      g.drawImage(encoded,0,0,innerWidth,innerHeight);
      encoded.close();
      return canvas.toDataURL("image/webp",.91).split(",")[1];
    };
    window.step=async ms=>{
      current=ms;
      const t=ms/1000;
      const mode=t<10.36?"idle":t<11.76?"listening":t<13.28?"thinking":t<14.68?"speaking":"idle";
      if(t>=10)el("#startup-screen")?.remove();
      if(stage.dataset.mode!==mode){stage.dataset.mode=mode;window.cues.push([ms,"state",mode]);}
      if(ms===15000){document.body.classList.add("xc-shutdown");window.cues.push([ms,"shutdown"]);}
      el("#voice-status").textContent=mode==="idle"?"STANDING BY":mode.toUpperCase();
      el("#orb-caption-text").textContent=({idle:"Ready when you are",listening:"I’m listening",thinking:"Let me think that through",speaking:"Systems are online, sir."})[mode];
      el("#mic-button").classList.add("listening");
      el("#mic-hint").textContent=mode==="listening"?"HEARING YOU":"MIC ON";
      const clock=new Date(base+ms);
      const pad=n=>String(n).padStart(2,"0");
      el("#hud-time").firstChild.data=pad(clock.getHours())+":"+pad(clock.getMinutes());
      el("#hud-time small").textContent=":"+pad(clock.getSeconds());
      level=mode==="speaking"||mode==="listening"?
        (.5+.25*Math.sin(t*13)+.18*Math.cos(t*29))*(.5+.5*Math.abs(Math.sin(t*4.7))):0;
      el("#mic-hint").style.setProperty("--input-gap",mode==="listening"?(100-level*100)+"%":"100%");
      await Promise.resolve();
      const queue=Array.from(pending.values());pending.clear();
      for(const fn of queue)fn(ms);
      for(const light of document.getAnimations()) {
        if(light.effect.getTiming().iterations!==Infinity)continue;
        light.pause();
        light.currentTime=(light.xcTime||0)+(ms-(light.xcLast||0))*light.playbackRate;
        light.xcLast=ms;light.xcTime=light.currentTime;
      }
      await next(); await next();
      return el(".iris").style.transform;
    };
    await next();await next();
  })()`);
  const frames=[],poses=new Set();
  for(let i=0;i<400;i++) {
    poses.add(await run("step("+i*delay+")"));
    const shot=await page.capturePage();
    const png=shot.toPNG();
    if(i%50===0){
      log("Frame "+i+" / 400");
      fs.writeFileSync(path.join(checks,"motion-"+i+".png"),png);
    }
    const data=await run("encode("+JSON.stringify(png.toString("base64"))+")");
    frames.push(Buffer.from(data,"base64"));
    if(i===0)webp(width,height,frames,delay);
  }
  assert.ok(poses.size>200);
  fs.writeFileSync(path.join(checks,'cues.json'),JSON.stringify(await run("cues")));
  const clip=webp(width,height,frames,delay);
  fs.writeFileSync(path.join(root,"release","XC-boot.webp"),clip);
  await run("window.clipParts=[];void 0;");
  for(let k=0;k<clip.length;k+=300000) {
    const part=clip.subarray(k,k+300000).toString("base64");
    await run("clipParts.push("+JSON.stringify(part)+")");
  }
  const decoded=await run(`(async()=>{
    const data=Uint8Array.from(atob(clipParts.join("")), c=>c.charCodeAt(0));
    const dec=new ImageDecoder({data,type:"image/webp"});
    await dec.tracks.ready;
    const n=dec.tracks.selectedTrack.frameCount;
    const {image}=await dec.decode({frameIndex:n-1});
    const result=[n,image.displayWidth,image.displayHeight];
    image.close();dec.close();
    return result;
  })()`);
  assert.deepEqual(decoded,[frames.length,width,height]);
  log("PASS "+frames.length+" frames, "+clip.length+" bytes");
}
app.whenReady().then(render).then(()=>app.exit(0)).catch(error=>{log(error.stack);app.exit(1);});
