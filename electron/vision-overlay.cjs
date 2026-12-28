const {ipcRenderer}=require('electron');
window.addEventListener('DOMContentLoaded',()=>{
  const status=document.createElement('div');
  status.style.cssText='position:absolute;top:8px;left:50%;transform:translateX(-50%);background:#091728;padding:7px 13px;border:1px solid #ff4757;border-radius:6px';
  status.textContent='●  XC sharing screen  ·  Stop from tray';
  document.body.append(status);
  ipcRenderer.on('xc:boxes',(_,boxes)=>{
    document.body.replaceChildren(status);
    for(const b of boxes){
      const box=document.createElement('div'),label=document.createElement('span');
      box.style.cssText='position:absolute;outline:2px solid #00e5ff;box-shadow:0 0 14px #0088ff80';
      Object.assign(box.style,{left:b.x*100+'%',top:b.y*100+'%',width:b.w*100+'%',height:b.h*100+'%'});
      label.style.cssText='position:absolute;left:0;background:#052133;padding:3px;color:#82f8ff;white-space:nowrap';
      label.style.top=b.y>.05?'-24px':'100%';label.textContent=b.label;
      box.append(label);document.body.append(box);
    }
  });
});
