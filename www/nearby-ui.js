// Pair in person. No session codes, filenames or pixels enter assistant history.
(()=>{
  const d=document.createElement('dialog');
  d.id='xc-nearby';d.setAttribute('aria-labelledby','near-heading');
  d.innerHTML=`<div class="transfer-title"><h2 id="near-heading">Transfers</h2><span id="n-phase">Ready</span></div>
    <p class="transfer-hint">Use the same Wi-Fi or hotspot. Keep XC open and pair in person.</p>
    <div id="n-summary">
      <span>Sent<b id="n-sent">0</b></span><span>Received<b id="n-received">0</b></span><span>Verified<b id="n-total">0 B</b></span>
    </div>
    <small>Verified transfers since XC started · Large files require direct disk access</small>
    <div id="n-detail" hidden><strong id="n-name"></strong><span id="n-size"></span></div>
    <p id="n-msg" role="status"></p>
    <div id="n-roles">
      <button id="n-send"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 22V3m-8 8 8-8 8 8M4 18v9l2 2h20l2-2v-9"/></svg>Send</button>
      <button id="n-receive"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2v19m-8-8 8 8 8-8M4 18v9l2 2h20l2-2v-9"/></svg>Receive</button>
      <button id="n-remote"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M13 23H4l-2-2V6l2-2h22l2 2v3M8 28h7m-4 0v-5M19 12h10v17H19zM23 26h2"/></svg>PC remote</button>
    </div>
    <div id="n-pad" hidden>
      <button data-media="previous">Previous</button> <button data-media="play">Play / pause</button> <button data-media="next">Next</button>
      <button data-media="down">Volume −</button> <button data-media="mute">Mute</button> <button data-media="up">Volume +</button>
    </div>
    <canvas hidden aria-label="Local pairing code" id="n-qr"></canvas>
    <video hidden muted playsinline id="n-video"></video>
    <button id="n-scan" hidden>Scan peer code</button>
    <details id="n-manual" hidden><summary>Exchange code as text</summary>
      <label>Your temporary code<textarea readonly id="n-out"></textarea></label>
      <label>Other device’s code<textarea id="n-in" maxlength="950"></textarea></label><button id="n-use">Pair</button>
    </details>
    <strong id="n-code"></strong>
    <button id="n-match" hidden>Both codes match</button>
    <label hidden id="n-file">Choose a file<input type="file" id="n-pick"></label>
    <button id="n-accept" hidden>Accept file</button>
    <progress hidden id="n-progress" max="1" aria-label="Transfer progress"></progress>
    <button id="n-save" hidden>Save verified file</button>
    <button id="n-close">Cancel</button>`;
  document.body.append(d);
  const el=k=>d.querySelector('#n-'+k),msg=s=>el('msg').textContent=s;
  const bridge=a=>window.xcDesktop?.vision(a,a==='live'?'camera':undefined);
  let peer,send,stream,poll,url,version=0,reader,scanId=0,content;
  let remote=false,authId='',expires;
  const counts={sent:0,received:0,total:0};
  let size=0;
  const format=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GiB':n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(2)+' MiB';
  function detail(file){
    size=file.size;el('detail').hidden=false;
    el('name').textContent=file.name;el('size').textContent=format(size);
  }
  function complete(direction){
    el(direction).textContent=String(++counts[direction]);
    counts.total+=size;el('total').textContent=format(counts.total);
  }
  const desktop=window.xcDesktop;
  el('remote').hidden=!(desktop?.authorizeRemote||window.xcAndroid?.verifyRemoteUser);
  const pad=busy=>el('pad').querySelectorAll('button').forEach(b=>b.disabled=busy);
  function stopCamera(){
    scanId++;clearTimeout(poll);
    stream?.getTracks().forEach(t=>t.stop());stream=null;el('video').srcObject=null;el('video').hidden=true;
    if(d.open)bridge('stop');
  }
  function clear(){
    size=0;el('detail').hidden=true;el('name').textContent=el('size').textContent='';
    el('phase').textContent='Ready';el('progress').value=0;
    if(remote)desktop?.endRemote?.();
    remote=false;authId='';clearTimeout(expires);el('pad').hidden=true;
    version++;stopCamera();peer?.close();peer=null;
    if(url)URL.revokeObjectURL(url);url=null;content=null;
    for(const k of ['qr','scan','manual','match','file','accept','progress','save'])el(k).hidden=true;
    el('save').disabled=false;
    el('manual').open=false;el('code').textContent=el('pick').value=el('out').value=el('in').value='';
    el('out').parentElement.hidden=false;
    el('qr').width=1;el('roles').hidden=false;el('close').textContent='Cancel';
  }
  function close(){if(d.open){clear();d.close();window.dispatchEvent(new Event('xc-near-toggle'));}}
  function pairing(text){
    const z=window.ZXing;
    const bits=new z.QRCodeWriter().encode(text,z.BarcodeFormat.QR_CODE,500,500,new Map());
    const canvas=el('qr');canvas.width=bits.getWidth();canvas.height=bits.getHeight();
    const g=canvas.getContext('2d');g.fillStyle='white';g.fillRect(0,0,canvas.width,canvas.height);
    g.fillStyle='black';
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)if(bits.get(x,y))g.fillRect(x,y,1,1);
    canvas.hidden=false;
  }
  function ui(event,value){
    const phase={verify:'Verify',file:'Paired',offer:'Paired',wait:'Offered',accept:'Incoming',progress:'Transferring',sent:'Verified',save:'Verified',control:'PC remote',authorize:'Approve'};
    if(phase[event])el('phase').textContent=phase[event];
    if(event==='stored'){complete('received');el('phase').textContent='Verified';msg('File verified and saved to disk.');el('close').textContent='Done';return;}
    if(event==='accept')detail(value);
    if(event==='sent'||event==='save')complete(event==='sent'?'sent':'received');
    if(event==='authorize'){
      if(!send){msg('Waiting for approval on the PC.');return;}
      const id=version;
      msg('Approve this session on your PC.');
      desktop.authorizeRemote().then(ok=>{
        if(id!==version)return;
        if(!ok)return ui('error','PC approval declined or unavailable.');
        peer.allow();msg('PC media remote active for up to 10 minutes. Cancel to disconnect.');
        expires=setTimeout(close,600000);
      }).catch(()=>{if(id===version)ui('error','Could not authorize this PC.');});
      return;
    }
    if(event==='media')return document.getElementById('device-enabled')?.value!=='off'&&desktop.mediaKey(value);
    if(event==='control'){el('pad').hidden=false;pad(false);msg('Connected. Media and volume only.');return;}
    if(event==='result'){pad(false);msg(value?'Media key sent.':'PC declined this command.');return;}
    if(event==='error'){clear();el('phase').textContent='Stopped';msg(value);return;}
    if(event==='qr'){
      el('out').parentElement.hidden=false;
      el('out').value=value;el('manual').hidden=false;el('scan').hidden=!send;
      el('in').parentElement.hidden=el('use').hidden=!send;
      msg(send?'Let the receiver scan this code. Then scan their answer.':'Let the sender scan this reply code.');
      if(window.ZXing)try{pairing(value);}catch{el('manual').open=true;msg('QR unavailable. Exchange temporary codes as text in person.');}
    }else if(event==='verify'){
      stopCamera();
      el('manual').hidden=el('scan').hidden=el('qr').hidden=true;
      msg('Compare every group on both screens. Cancel if any group differs.');
      el('code').textContent=value;el('match').hidden=false;
    }else if(event==='file'){
      el('file').hidden=false;msg('Paired. Selecting a file sends its name, size and checksum for approval.');
    }else if(event==='offer')msg('Paired. Waiting for a file offer.');
    else if(event==='wait')msg('Waiting for the receiver to accept.');
    else if(event==='accept'){
      el('accept').hidden=false;msg('Receive “'+value.name+'” ('+value.size+' bytes)? Files are saved as .bin. Only accept files you trust.');
    }else if(event==='progress'){
      el('progress').hidden=false;el('progress').value=value;
      el('size').textContent=format(Math.round(value*size))+' / '+format(size);
      msg(value===1?'Checking integrity…':Math.floor(value*100)+'% transferred');
    }else if(event==='sent'){msg('Receiver verified the file.');el('close').textContent='Done';}
    else if(event==='save'){
      content=value;el('save').hidden=false;msg('Integrity verified. Save a local .bin copy or cancel to discard.');
    }
  }
  async function start(sender,control=false){
    clear();const id=version;send=sender;remote=control;el('roles').hidden=true;
    el('phase').textContent=control?'PC remote':sender?'Sending':'Receiving';
    msg('Preparing a private connection…');
    if(!window.ZXing)await new Promise(resolve=>{
      const script=document.createElement('script');script.src='./vendor/vision/zxing.js';
      script.onload=script.onerror=resolve;document.head.append(script);
    });
    if(id!==version)return;
    try{
      peer=XCNearby.peer(send,(e,v)=>{if(id===version)return ui(e,v);},remote);
      if(send)await peer.start();
      else{
        msg('Scan the sender’s XC pairing code. The camera is used locally for pairing only.');
        el('out').parentElement.hidden=true;
        el('manual').hidden=el('in').parentElement.hidden=el('use').hidden=false;
        el('scan').hidden=!window.ZXing;
      }
    }catch{ui('error','Direct transfer unavailable on this device.');}
  }
  function use(code){
    stopCamera();el('manual').hidden=el('scan').hidden=el('qr').hidden=true;
    msg('Connecting locally…');peer.scan(code);
  }
  async function scan(){
    const id=++scanId,v=el('video');
    el('scan').hidden=true;el('qr').hidden=true;
    msg('Waiting for camera permission…');
    try{
      if(window.xcDesktop&&!await bridge('camera'))throw Error();
      if(scanId!==id)return;
      const obtained=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
      if(scanId!==id){obtained.getTracks().forEach(t=>t.stop());return;}
      stream=obtained;
      if(window.xcDesktop&&!await bridge('live'))throw Error();
      if(scanId!==id)return;
      v.srcObject=stream;v.hidden=false;await v.play();
      if(scanId!==id)return;
      msg('Camera on · Center the entire peer code. No upload.');
      const c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true});
      const z=window.ZXing;
      reader=new z.QRCodeReader();
      const read=()=>{
        if(scanId!==id)return;
        const side=Math.min(v.videoWidth,v.videoHeight);
        c.width=c.height=Math.min(800,side);
        try{
          g.drawImage(v,(v.videoWidth-side)/2,(v.videoHeight-side)/2,side,side,0,0,c.width,c.height);
          const data=g.getImageData(0,0,c.width,c.height).data;
          const gray=new Uint8ClampedArray(data.length/4);
          for(let i=0;i<gray.length;i++)gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
          const code=reader.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray,c.width,c.height)))).getText();
          if(code.startsWith('["XC1",'))return use(code);
        }catch{/* Wait for a complete code. */}
        poll=setTimeout(read,240);
      };
      stream.getVideoTracks()[0].onended=()=>{if(scanId===id)ui('error','Camera stopped. Retry pairing.');};
      read();
    }catch{if(scanId===id){stopCamera();el('scan').hidden=false;msg('Camera unavailable. Retry or exchange codes manually.');}}
  }
  el('save').onclick=()=>{
    if(!content)return;
    if(window.xcAndroid){
      let s='';for(let n=0;n<content.length;n+=16384)s+=String.fromCharCode(...content.subarray(n,n+16384));
      el('save').disabled=true;msg('Confirm the save on your device.');
      window.xcAndroid.saveVerifiedFile(btoa(s),String(version));
    }else{
      if(url)URL.revokeObjectURL(url);
      url=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}));
      const a=document.createElement('a');a.href=url;a.download='XC-'+crypto.randomUUID()+'.bin';a.click();
      msg('Download requested. Check your downloads before closing.');
    }
  };
  window.addEventListener('xc-save-result',e=>{
    if(e.detail.id!==String(version)||!d.open)return;
    el('save').disabled=false;msg(e.detail.text?'Saved in Downloads as '+e.detail.text:'Save canceled or unavailable.');
  });
  el('pick').onchange=()=>{const file=el('pick').files[0];if(file){detail(file);el('file').hidden=true;peer.file(file);}};
  el('use').onclick=()=>use(el('in').value.trim());
  el('remote').onclick=()=>{
    if(desktop&&document.getElementById('device-enabled')?.value==='off')return msg('Enable device controls first.');
    start(!!desktop,true);
  };
  el('pad').onclick=e=>{
    const key=e.target.dataset.media;
    if(!key||!remote||send||!peer)return;
    pad(true);peer.control(key);
  };
  el('match').onclick=()=>{
    el('match').hidden=true;
    if(remote&&!send){
      msg('Verify using your phone biometric.');
      authId=String(version);window.xcAndroid.verifyRemoteUser(authId);return;
    }
    msg('Waiting for the other person to confirm.');peer.confirm();
  };
  window.addEventListener('xc-auth',e=>{
    if(!authId||!remote||send||authId!==e.detail.id||!d.open)return;
    authId='';
    if(e.detail.type!=='verified')return ui('error','Biometric check canceled or unavailable. Pair again to retry.');
    msg('Verified. Waiting for the PC.');peer.confirm();
  });
  el('accept').onclick=()=>{el('accept').hidden=true;peer.accept(async()=>{
      if(!window.showSaveFilePicker)throw Error('Use a desktop receiver with direct disk access for files over 4 MiB.');
      try {
        const handle=await window.showSaveFilePicker({suggestedName:'XC-'+crypto.randomUUID()+'.bin'});
        if(!handle.name.toLowerCase().endsWith('.bin'))throw Error();
        return await handle.createWritable();
      }catch{throw Error('Save canceled or unavailable. Choose a writable .bin destination.');}
    });};
  el('send').onclick=()=>start(true);el('receive').onclick=()=>start(false);
  el('scan').onclick=scan;el('close').onclick=close;
  d.oncancel=e=>{e.preventDefault();close();};
  window.addEventListener('xc-back',e=>{if(d.open){e.preventDefault();e.stopImmediatePropagation();close();}},true);
  window.addEventListener('pagehide',close);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&d.open&&(remote||stream||!el('video').hidden||el('msg').textContent.startsWith('Waiting for camera')))close();
  });
  window.xcDesktop?.stopVision?.(close);
  window.xcDesktop?.onTray?.(state=>{if(state.hidden)close();});
  document.querySelector('#transfer-open').onclick=document.querySelector('#near-open').onclick=()=>{
    clear();el('save').disabled=false;
    const available=!!(window.RTCPeerConnection&&crypto.subtle&&
      (window.xcDesktop||window.xcAndroid?.verifyRemoteUser||window.xcAndroid?.saveVerifiedFile&&window.xcAndroid.canSaveFile()));
    el('receive').hidden=!!window.xcAndroid&&!window.xcAndroid.canSaveFile?.();
    el('roles').hidden=!available;
    msg(available?'Compare pairing codes before accepting a connection.':'Nearby is unavailable on this device.');
    d.showModal();window.dispatchEvent(new Event('xc-near-toggle'));
  };
})();
