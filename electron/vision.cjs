const {ipcMain,desktopCapturer,screen,BrowserWindow,session,app,nativeImage,systemPreferences}=require('electron');
const path=require('node:path');

// Display capture grants last for a single getDisplayMedia call. No thumbnails
// are requested during source selection and no frame ever passes through IPC.
module.exports=({trustedFrame,window,icon,tray})=>{
  let activity='idle',sharing='',cameraUntil=0,selected,display,overlay,grantTimer;
  const colors={speaking:[255,185,46],hearing:[0,222,255],mic:[19,232,129],thinking:[173,136,255]};
  const labels={idle:'Standing by',mic:'Mic on',hearing:'Hearing you',speaking:'Speaking',thinking:'Thinking'};
  const icons=new Map();
  function paint(){
    const item=tray();
    if(!item||item.isDestroyed())return;
    const id=activity+sharing;
    if(!icons.has(id)){
      const image=nativeImage.createFromPath(icon).resize({width:32,height:32});
      const data=image.toBitmap();
      function badge(cx,cy,color){
        if(!color)return;
        for(let y=0;y<32;y++)for(let x=0;x<32;x++){
          const d=Math.hypot(x-cx,y-cy);
          if(d>8)continue;
          const [r,g,b]=d<6?color:[14,19,26];
          data.set([b,g,r,255],4*(y*32+x));
        }
      }
      badge(25,25,colors[activity]);if(sharing)badge(25,6,[255,68,89]);
      icons.set(id,nativeImage.createFromBitmap(data,{width:32,height:32}));
    }
    item.setImage(icons.get(id));
    item.setToolTip(['XC',labels[activity],sharing].filter(Boolean).join('  •  '));
  }
  ipcMain.on('xc:voice-status',(e,state)=>{
    if(!trustedFrame(e)||!Object.hasOwn(labels,state))return;
    activity=state;paint();
  });
  function reset(){
    selected=null;display=null;sharing='';cameraUntil=0;
    clearTimeout(grantTimer);
    if(overlay&&!overlay.isDestroyed())overlay.destroy();
    overlay=null;paint();
  }
  function present(boxes){
    if(!display)return;
    if(!overlay){
      const panel=overlay=new BrowserWindow({...display.bounds,show:false,frame:false,transparent:true,
        skipTaskbar:true,focusable:false,hasShadow:false,alwaysOnTop:true,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'vision-overlay.cjs')}});
      panel.setIgnoreMouseEvents(true);panel.setContentProtection(true);
      panel.setAlwaysOnTop(true,'screen-saver');
      panel.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<body style="margin:0;overflow:hidden;color:white;font:600 14px Segoe UI,sans-serif"></body>'))
        .then(()=>{if(overlay===panel)panel.showInactive();}).catch(reset);
    }
    if(!overlay.webContents.isLoading())overlay.webContents.send('xc:boxes',boxes);
  }
  ipcMain.handle('xc:vision',async(e,action,data)=>{
    if(!trustedFrame(e))return false;
    if(action==='stop'){reset();return true;}
    if(action==='boxes'){
      if(display && sharing && Array.isArray(data))present(data.slice(0,16).filter(b=>
        b&&['x','y','w','h'].every(k=>Number.isFinite(b[k])&&b[k]>=0&&b[k]<=1))
        .map(({x,y,w,h,label})=>({x,y,w,h,label:String(label).slice(0,70)})));
      return true;
    }
    if(!window().isVisible()||window().isMinimized())return false;
    if(action==='camera'){
      if(process.platform==='darwin'&&!await systemPreferences.askForMediaAccess('camera'))return false;
      cameraUntil=Date.now()+30000;return true;
    }
    if(action==='live'){
      if(data==='camera' && cameraUntil>Date.now()){sharing='Camera on';cameraUntil=0;}
      else if(data==='screen'&&sharing==='Selecting screen'){sharing='Sharing screen';if(display)present([]);}
      else return false;
      paint();return true;
    }
    if(action==='sources'){
      const list=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:0,height:0},fetchWindowIcons:false});
      return list.filter(s=>s.id!==window().getMediaSourceId()).map(s=>({id:s.id,name:s.name}));
    }
    if(action==='select'&&typeof data==='string'){
      selected=data;clearTimeout(grantTimer);grantTimer=setTimeout(()=>{selected=null;},15000);return true;
    }
    return false;
  });
  function install(origin){
    session.defaultSession.setDisplayMediaRequestHandler(async(req,cb)=>{
      const id=selected;selected=null;
      if(!id||!req.videoRequested||req.audioRequested||req.frame!==window()?.webContents.mainFrame||
        new URL(req.frame.url).origin!==origin)return cb({});
      try{
        const sources=await desktopCapturer.getSources({types:[id.startsWith('screen:')?'screen':'window'],thumbnailSize:{width:0,height:0}});
        const source=sources.find(s=>s.id===id);
        if(!source||source.id===window().getMediaSourceId())return cb({});
        display=source.display_id && source.id.startsWith('screen:')?
          screen.getAllDisplays().find(d=>String(d.id)===source.display_id):null;
        sharing='Selecting screen';cb({video:source});
      }catch{cb({});}
    });
    app.on('before-quit',reset);
    app.on('render-process-gone',(_,wc)=>{if(window()?.webContents===wc)reset();});
    for(const event of ['display-removed','display-metrics-changed']){
      screen.on(event,()=>{if(display){window()?.webContents.send('xc:vision-stop');reset();}});
    }
  }
  return {install,cameraAllowed:()=>Date.now()<cameraUntil};
};
