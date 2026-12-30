window.XCVision=(()=>{
  const T=window.XCVisualTools,bridge=(action,data)=>window.xcDesktop?.vision?.(action,data);
  const panel=document.createElement('dialog');
  panel.id='xc-vision';panel.setAttribute('aria-label','XC Assistant · Vision');
  panel.innerHTML=`
    <header><strong>XC Assistant <em>· Vision</em></strong><span id="v-sound">Mic off</span><span id="v-live">Capture off</span><button id="v-stop">Close</button></header>
    <main>
      <section id="v-stage">
        <video muted playsinline hidden></video>
        <div id="v-feed" hidden><canvas id="v-image"></canvas><canvas id="v-mark"></canvas><canvas id="v-ink" aria-hidden="true"></canvas></div>
        <div id="v-welcome">
          <div class="v-lens"></div><h2>What should I look at?</h2>
          <p>Choose a source to begin. XC processes live images on this device. Sharing a still with your AI provider requires a separate approval.</p>
          <div><button class="v-primary" id="v-camera">Use camera</button> <button id="v-screen">Share screen</button></div>
          <div id="v-sources" hidden><label>Choose a capture source <select id="v-source"></select></label><button id="v-share">Start sharing</button></div>
        </div>
        <div id="v-options" hidden>
          <button id="v-back">Done</button><h3>Gesture shortcuts</h3>
          <label><input type="checkbox" id="v-gesture"> Track hands and enable gestures</label>
          <p>Gestures only control local selections and scanning. They can never authorize sharing.</p>
          <div id="v-maps"></div>
        </div>
        <div id="v-review" hidden>
          <h3 id="v-title"></h3><p id="v-note"></p><img alt="Still to send" hidden>
          <textarea id="v-question" aria-label="Question sent with this still" maxlength="1200" hidden></textarea>
          <button id="v-approve" class="v-primary">Allow once</button> <button id="v-decline">Cancel</button>
        </div>
      </section>
      <aside>
        <div class="v-row" id="v-tools" hidden>
          <select id="v-mode" aria-label="Vision mode">
            <option value="auto">Auto vision</option><option value="objects">Objects</option><option value="room">Surroundings</option>
            <option value="hands">Hands</option><option value="face">Face mesh</option><option value="outfit">Outfit</option>
            <option value="read">Read text / codes</option><option value="live">Preview only</option>
          </select>
          <button id="v-pause">Pause</button><button id="v-more">Gestures</button>
          <button id="v-translate" aria-pressed="false" hidden>Live translation</button>
        </div>
        <div id="v-controls" class="v-row" hidden>
          <button id="v-switch">Switch camera</button><button id="v-torch" hidden>Light</button>
          <button id="v-region">Crop</button><button id="v-minus" aria-label="Zoom out">−</button><button id="v-plus" aria-label="Zoom in">+</button>
          <button id="v-reset">Reset view</button>
          <button id="v-presence" aria-pressed="false" title="Notify when a person appears in Auto or Objects mode">Presence off</button>
        </div>
        <div class="v-row" id="v-draw" hidden>
          <button id="v-pen" aria-pressed="false">Trace circle</button><button id="v-circle">Add circle</button>
          <button id="v-banana">Banana</button><button id="v-undo">Undo</button><button id="v-erase">Clear drawings</button>
        </div>
        <div id="v-readout"><small id="v-metrics">ON DEVICE</small><div id="v-heard" hidden></div><p id="v-response" role="status"></p></div>
        <div class="v-row" id="v-actions" hidden><button id="v-deep">Review a still with AI</button><button id="v-clear">Clear session</button></div>
        <form><input id="v-input" aria-label="Ask XC Assistant" placeholder="Ask XC or draw a banana…" autocomplete="off" maxlength="1200"><button class="v-primary">Ask</button><button id="v-mic" type="button">Mic</button></form>
      </aside>
    </main>`;
  const $=s=>panel.querySelector(s),el=k=>$('#v-'+k),click=(k,f)=>el(k).onclick=f;
  const video=$('video'),source=el('image'),markers=el('mark'),ctx=source.getContext('2d',{alpha:false});
  const text=s=>el('response').textContent=s;
  const speak=s=>{text(s);hooks.say(s.slice(0,1200));};
  const M=window.XCMotion,pen=M.pen(),ink=el('ink'),items=[];
  let drawing=false,mirror=false,videoCallback,latest=null,orientation='',lastStamp=0,lastOverlay=0,expiry;
  function redraw(){
    M.paint(ink,items,pen.path);
    el('undo').disabled=el('erase').disabled=!items.length;
  }
  function trace(on){
    drawing=on;pen.reset();redraw();el('pen').setAttribute('aria-pressed',String(on));
    el('pen').textContent=on?'Stop tracing':'Trace circle';
    if(on){
      setMode('hands',{target:'hand'});
      text('Hand tracking on. Point with one index finger and slowly trace a circle. Use Add circle without tracking.');
    }else if(mode==='hands')setMode('live');
  }
  function annotate(item){
    if(kind!=='camera')return 'Choose Use camera first.';
    if(review)return 'Finish or cancel the current review first.';
    if(item==='undo')items.pop();
    else if(item==='remove'){
      const n=items.map(i=>i.type).lastIndexOf('banana');
      if(n<0)return 'No banana in this view.';
      items.splice(n,1);
    }else if(item==='clear')items.length=0;
    else{
      if(items.length>=16)items.shift();
      items.push(typeof item==='string'?{type:item,x:.5,y:.5,r:.18}:item);
    }
    pen.reset();redraw();
    return item==='clear'?'Drawings cleared.':item==='undo'?'Undone.':item==='remove'?'Banana removed.':
      (item==='banana'?'Banana':'Circle')+' added as a local 2D overlay.';
  }
  function art(q){
    const m=q.match(/^(?:please )?(?:draw|show|add|place) (?:me )?(?:a |an |the )?(banana|circle)(?: (?:here|on (?:my |the )?(?:screen|camera)))?$/);
    return m?.[1]||(/^(?:remove|erase|delete) (?:the )?banana$/.test(q)?'remove':/^(?:undo|undo (?:that|drawing))$/.test(q)?'undo':/^(?:clear|erase) (?:all )?(?:drawings|annotations|overlays)$/.test(q)?'clear':'');
  }
  const full=()=>({x:0,y:0,w:1,h:1});
  let hooks,stream,kind,engine,ocr,job,sequence=0,revision=0,epoch=0,raf,next=0,lastFrame=0,mode='auto',prefs={};
  let crop=full(),down,pinch,selecting=false,ask='',pending='',focus={},data={},last=null,previous=null,
    paused=false,faceConsent=false,review,cloud,answer='',acquired=0,lost=false,frameTime=100,gesture,index=0;
  const active=()=>panel.open;
  let personSeen=null;
  function heard(words){
    if(!active()||review)return;
    el('heard').hidden=!words;
    el('heard').textContent=words?'You · '+words:'';
    el('readout').scrollTop=0;
  }
  function micState({enabled,listening,detecting,noSignal,error,starting,stopping,busy,recording}){
    const button=el('mic');
    const live=enabled&&listening&&!stopping&&!recording;
    const status=stopping?'Speaking':error?'Mic error':recording?'Recording':!enabled?'Mic off':
      detecting?'Hearing you':busy?'Thinking…':starting?'Starting mic…':
      !live?'Mic waiting':noSignal?'No signal':'Listening';
    el('sound').textContent=status;
    button.textContent=stopping?'Stop':error?'Retry':!enabled?'Mic off':live&&!noSignal?'Mic on':'Pause';
    button.title=stopping?'Stop reply':error?'Retry microphone':enabled?'Pause automatic listening':'Enable automatic listening';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-pressed',String(enabled&&!stopping));
    if(!live)button.style.removeProperty('--level');
    if(active()&&error&&!review)text(error);
  }
  function level(value){
    if(active())el('mic').style.setProperty('--level',Math.round(Math.min(1,value)*100)+'%');
  }
  const report=boxes=>{if(kind==='screen'&&window.xcDesktop)bridge('boxes',boxes.map(b=>({...b,x:crop.x+b.x*crop.w,y:crop.y+b.y*crop.h,w:b.w*crop.w,h:b.h*crop.h})));};
  function show(){
    if(active())return;
    panel.showModal();document.body.classList.add('in-vision');text('Try “Highlight my phone” or “Read this document”.');
    hooks.resumeMic?.();
    el('screen').hidden=!navigator.mediaDevices?.getDisplayMedia;
    el('camera').disabled=!navigator.mediaDevices?.getUserMedia;
  }
  function controls(live){
    for(const k of ['tools','controls','actions','feed'])el(k).hidden=!live;
    el('welcome').hidden=live;el('sources').hidden=true;el('source').replaceChildren();
    el('draw').hidden=kind!=='camera';
    el('switch').hidden=kind!=='camera';el('torch').hidden=true;
    el('stop').textContent=live?'Stop & close':'Close';
    el('live').textContent=live?(kind==='camera'?'Camera on':'Sharing screen'):'Capture off';
    el('live').classList.toggle('on',live);
  }
  function dismiss(){
    el('approve').hidden=false;el('decline').textContent='Cancel';$('img').onclick=null;
    review=null;el('review').hidden=true;el('question').value='';$('img').removeAttribute('src');
    el('options').hidden=true;el('mode').value=mode;
  }
  function invalidate(){
    window.XCTranslate?.reset();
    latest=null;clearTimeout(expiry);pen.reset();redraw();
    revision++;next=0;acquired=performance.now();data={};lost=false;index=0;
    engine?.postMessage({clear:true});report([]);markers.width=markers.width;
    cloud?.abort();cloud=null;dismiss();
  }
  function clear(){
    personSeen=null;el('presence').textContent='Presence off';el('presence').setAttribute('aria-pressed','false');
    el('heard').textContent='';el('heard').hidden=true;
    items.length=0;drawing=false;el('pen').setAttribute('aria-pressed','false');el('pen').textContent='Trace circle';
    invalidate();ocr?.stop();ocr=null;engine?.terminate();engine=null;job=null;
    pending=ask=answer='';last=previous=null;focus={};crop=full();selecting=paused=faceConsent=false;
    el('pause').textContent='Pause';el('region').textContent='Crop';el('input').value='';
    markers.onpointercancel?.();el('gesture').checked=false;gesture=T.gestures(shortcut);
    mode=stream?'live':'auto';el('mode').value=mode;
    el('metrics').textContent='ON DEVICE';text('Visual context cleared.');
  }
  function release(){
    if(videoCallback!=null)video.cancelVideoFrameCallback?.(videoCallback);
    videoCallback=null;orientation='';lastStamp=lastOverlay=0;frameTime=100;
    epoch++;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());stream=null;
    video.srcObject=null;kind='';clear();controls(false);bridge('stop');
    source.width=markers.width=1;el('camera').disabled=false;el('screen').disabled=false;
  }
  function close(){
    if(!active())return;
    release();panel.close();document.body.classList.remove('in-vision');text('');
  }
  function stop(){if(active()){hooks.stopReply();close();}}
  async function capture(type,id){
    const wanted=pending||ask;
    release();const session=epoch;
    el('camera').disabled=el('screen').disabled=true;
    text('Waiting for '+(type==='camera'?'camera':'screen')+' permission…');
    let obtained;
    try{
      if(type==='screen'){
        if(window.xcDesktop&&!await bridge('select',id))throw Error();
        if(session!==epoch)return;
        obtained=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      }else{
        if(window.xcDesktop&&!await bridge('camera'))throw Error();
        if(epoch!==session)return;
        obtained=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1440},height:{ideal:1080},
          frameRate:{ideal:30,max:60},...(id?{deviceId:{exact:id}}:{facingMode:{ideal:'environment'}})},audio:false});
      }
      if(epoch!==session||!active()||document.hidden&&type!=='screen')throw Error();
      stream=obtained;kind=type;video.srcObject=stream;
      const track=stream.getVideoTracks()[0],caps=track.getCapabilities?.()||{};
      track.onended=()=>{if(epoch===session)stop();};
      if(caps.focusMode?.includes('continuous'))track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
      if(window.xcDesktop&&!await bridge('live',type))throw Error();
      await video.play();
      if(epoch!==session)throw Error();
      controls(true);el('torch').hidden=!caps.torch;el('torch').textContent='Light';
      mirror=kind==='camera'&&track.getSettings?.().facingMode==='user';
      el('feed').classList.toggle('mirrored',mirror);
      el('presence').hidden=kind!=='camera';hooks.record?.();setMode('auto');tick();
      text('Tap a target to follow it. Drag a crop to limit the view.');
      if(wanted&&!/^(?:open|activate|start|turn on) (?:my |the )?(?:camera|vision)/i.test(wanted)){
        const result=command(wanted);if(result)speak(result);
      }
    }catch{
      obtained?.getTracks().forEach(t=>t.stop());
      if(epoch===session){release();text('Capture didn’t start. Check permission and device availability, then try again.');}
    }
  }
  async function sources(){
    if(!window.xcDesktop)return capture('screen');
    const session=epoch;
    try{
      const all=await bridge('sources');
      if(session!==epoch)return;
      if(!all?.length)throw Error();
      el('source').replaceChildren(...all.map(s=>new Option(s.name,s.id)));el('sources').hidden=false;
      text('Only the selected source will be shared. Use Crop to analyze a smaller area.');
    }catch{text('Screen sources are unavailable. Check system screen sharing permission.');}
  }
  async function switchCamera(){
    if(kind!=='camera')return;
    const session=epoch;
    try{
      const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');
      if(session!==epoch)return;
      if(devices.length<2)return text('Only one camera is available.');
      const i=devices.findIndex(d=>d.deviceId===stream.getVideoTracks()[0].getSettings().deviceId);
      ask='';capture('camera',devices[(i+1)%devices.length].deviceId);
    }catch{text('Camera switching is unavailable.');}
  }
  function setMode(value,target={}){
    if(drawing&&value!=='hands'){drawing=false;el('pen').setAttribute('aria-pressed','false');el('pen').textContent='Trace circle';}
    if(mode==='read'&&value!=='read'){ocr?.stop();ocr=null;}
    if(mode==='face'&&value!=='face'){engine?.terminate();engine=null;job=null;}
    invalidate();mode=value;el('mode').value=value;focus=target;paused=false;el('pause').textContent='Pause';
    if(mode!=='face')faceConsent=false;
    if(mode==='live')el('metrics').textContent='PREVIEW ONLY';
    if(!drawing&&el('gesture').checked)gesture=T.gestures(shortcut);
  }
  function pause(value){
    paused=value;el('pause').textContent=paused?'Resume':'Pause';
    invalidate();el('metrics').textContent=paused?'SCANNING PAUSED':'ON DEVICE';
  }
  function reframe(r){
    items.length=0;crop=r;setMode('auto');text('View adjusted. Select an object or ask a question.');
  }
  function zoom(factor){
    const ratio=Math.min(1/crop.w,1/crop.h,Math.max(.12/crop.w,.12/crop.h,factor));
    reframe({x:Math.max(0,Math.min(1-crop.w*ratio,crop.x+crop.w*(1-ratio)/2)),
      y:Math.max(0,Math.min(1-crop.h*ratio,crop.y+crop.h*(1-ratio)/2)),w:crop.w*ratio,h:crop.h*ratio});
  }
  function select(pt){
    const b=data.boxes?.filter(b=>T.inside(b,pt)).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
    if(b?.label&&b.score&&mode!=='read')setMode('objects',{target:b.label,anchor:pt,outline:true});
    else setMode('objects',{point:pt,outline:true});
    text('Checking the selection…');navigator.vibrate?.(12);
  }
  function shortcut(name,pt){
    if(drawing||review||!el('gesture').checked||!el('options').hidden)return;
    const action=prefs[name]||T.defaults[name],boxes=data.boxes||[];
    if(action==='Pause'||action==='Resume')pause(action==='Pause');
    else if(action==='Select')select(pt);
    else if(action==='Cancel selection')setMode('auto');
    else if(action==='Zoom in'||action==='Zoom out')zoom(action==='Zoom in'?.72:1.4);
    else if(action==='Read text')command('read this document');
    else if(boxes.length){
      if(action==='Confirm selection'){const b=boxes[index%boxes.length];select({x:b.x+b.w/2,y:b.y+b.h/2});}
      else{index=(index+(action==='Next'?1:-1)+boxes.length)%boxes.length;text('Selected '+boxes[index].label+'. Confirm to track it.');}
    }
  }
  function frame(){
    const w=video.videoWidth,h=video.videoHeight;
    const scale=Math.min(1,(kind==='screen'?2048:1600)/Math.max(w*crop.w,h*crop.h));
    const dw=Math.max(1,Math.round(w*crop.w*scale)),dh=Math.max(1,Math.round(h*crop.h*scale));
    if(source.width!==dw||source.height!==dh){
      source.width=markers.width=ink.width=dw;source.height=markers.height=ink.height=dh;
      redraw();
    }
    const stage=el('stage'),size=Math.min(stage.clientWidth/dw,stage.clientHeight/dh);
    el('feed').style.width=dw*size+'px';el('feed').style.height=dh*size+'px';
    ctx.drawImage(video,crop.x*w,crop.y*h,crop.w*w,crop.h*h,0,0,dw,dh);
  }
  // Replace the pending timestamp and preview pixels together. Only the active
  // job owns a bitmap, so slow inference cannot build up a queue.
  function pump(){
    if(!latest||job||!stream||review||selecting||performance.now()<next)return;
    if((paused||mode==='live')&&!el('gesture').checked||paused&&drawing)return;
    const t=latest;latest=null;
    if(performance.now()-t<450)scan(t);
  }
  function tick(t=performance.now(),meta){
    if(!stream)return;
    if(video.requestVideoFrameCallback)videoCallback=video.requestVideoFrameCallback(tick);
    else raf=requestAnimationFrame(tick);
    if(video.readyState<2||!video.videoWidth||review)return;
    const stamp=meta?.presentationTime??t;
    if(!meta&&t-lastFrame<30||stamp<=lastStamp)return;
    const size=video.videoWidth+'x'+video.videoHeight;
    if(orientation&&orientation!==size){
      crop=full();items.length=0;focus={};last=previous=null;invalidate();
    }
    orientation=size;lastFrame=t;lastStamp=stamp;
    frame();latest=stamp;pump();
  }
  async function scan(t){
    const current=job={rev:revision,id:++sequence,t,start:performance.now()};
    const q={id:sequence,token:revision,...(!paused?focus:{}),
      objects:!paused&&!focus.track&&!focus.point&&!focus.color&&['objects','auto','room','outfit'].includes(mode),
      force:true,hands:drawing||el('gesture').checked||!paused&&(mode==='hands'||!!focus.held),
      face:!paused&&mode==='face'&&faceConsent,code:!paused&&mode==='read'};
    try{
      if(!engine){
        engine=new Worker('vision-worker.js');
        const owner=engine;
        engine.onerror=()=>{if(engine===owner)failed(job?.rev??revision);};
        engine.onmessage=({data:d})=>finish(d);
      }
      const limit=q.code||q.point?768:frameTime>170?320:frameTime>80?448:576;
      const max=Math.min(1,limit/Math.max(source.width,source.height));
      const bitmap=await createImageBitmap(source,{resizeWidth:Math.max(1,Math.round(source.width*max)),resizeHeight:Math.max(1,Math.round(source.height*max))});
      if(job!==current||revision!==current.rev){bitmap.close();if(current===job)job=null;return;}
      current.t=t;
      if(q.code){
        const copy=document.createElement('canvas');copy.width=source.width;copy.height=source.height;copy.getContext('2d').drawImage(source,0,0);
        current.ocr=(ocr||=T.reader()).recognize(copy,focus.match).catch(()=>null);
        current.full=copy;
      }
      try{engine.postMessage({...q,bitmap},[bitmap]);}catch(e){bitmap.close();throw e;}
    }catch{if(current===job)failed(current.rev);}
  }
  function failed(rev){
    engine?.terminate();engine=null;job=null;
    if(rev!==revision)return;
    setMode('live');el('gesture').checked=false;text('This model could not run here. Check WebGL and WebAssembly support. Preview is still available.');
  }
  async function finish(d){
    const current=job;
    if(!current||d.id!==current.id)return;
    const doc=await current.ocr;
    if(job!==current)return;
    job=null;
    if(current.rev!==revision||review||!stream)return;
    if(d.error)return failed(revision);
    const now=performance.now();
    frameTime=frameTime*.65+Math.min(600,now-current.start)*.35;
    next=current.ocr?now+1150:current.start+Math.max(drawing?32:52,Math.min(140,frameTime*.82))+(navigator.connection?.saveData?70:0);
    if(!current.ocr && now-current.t>650){
      pen.reset();redraw();report([]);markers.width=markers.width;data={};last=previous=null;
      el('metrics').textContent='Slow frame skipped · '+Math.round(now-current.t)+' ms';
      pump();return;
    }
    if(current.ocr){
      d.boxes=doc?.boxes||[];d.text=doc?.text;
      if(d.code?.box)d.boxes.push(d.code.box);
      d.docError=!doc;
    }
    if(personSeen&&kind==='camera'&&!paused&&['auto','objects'].includes(mode)&&
      personSeen(d.boxes.some(b=>b.label==='person'),now)){
      text('Person detected in camera view. Identity unknown.');
      window.XCAudio?.event('notify');
    }
    if(focus.point){
      delete focus.point;
      if(d.mask&&d.boxes.length){focus.track=true;text('Tracking the selected area.');}
      else{setMode('auto');text('I couldn’t isolate that area. Try a clearer edge.');return;}
    }
    if(focus.held)d.boxes=d.boxes.filter(b=>b.label!=='person'&&d.hands.some(h=>h.some(p=>T.inside({x:b.x-.06,y:b.y-.06,w:b.w+.12,h:b.h+.12},p))));
    if(focus.side)d.boxes=d.boxes.filter(b=>focus.side==='left'?b.x+b.w*.5<.5:b.x+b.w*.5>.5);
    if(d.boxes.length){
      if(focus.anchor&&d.boxes[0].id){
        const b=d.boxes[0];focus.selected=b.id;focus.anchor={x:b.x+.5*b.w,y:b.y+.5*b.h};
      }
      if(last?.label!==d.boxes[0].label)previous=last;
      last=d.boxes[0];if(lost){acquired=now;text('Visible again · '+last.label);}lost=false;
    }else if((focus.target||focus.track||focus.color)&&data.boxes?.length){
      text('Target out of view. Looking for it again.');lost=true;
    }
    data=d;
    if(current.ocr&&mode==='read'&&!paused&&!review)window.XCTranslate?.scan(d.text||'');
    if(!selecting){
      T.render(markers,d,now-acquired);report(d.boxes);
    }
    const status=paused?'Paused':mode==='read'?d.code?'Code read':'English OCR':
      mode==='face'?d.face?'Face mesh · '+d.face.length+' points':'No face in view':
      mode==='hands'?d.hands.length+' hands':T.summary(d.boxes)||'No matches';
    const end=performance.now(),fps=lastOverlay?1000/(end-lastOverlay):0;
    lastOverlay=end;
    el('metrics').textContent=status+' · '+Math.round(end-current.t)+' ms · '+Math.round(d.inferenceMs||0)+' ms worker · '+fps.toFixed(1)+' fps'+(d.brightness<42?' · Low light':'');
    clearTimeout(expiry);
    if(!current.ocr)expiry=setTimeout(()=>{
      if(revision!==current.rev||!stream||review||selecting)return;
      report([]);markers.width=markers.width;data={};pen.reset();redraw();last=previous=null;
    },750);
    if(drawing&&!paused&&!selecting){
      const done=pen.sample(d.hands?.[0],d.handScores?.[0],end,ink.width,ink.height,mirror);
      if(done)text(annotate(done));else redraw();
    }else if(el('gesture').checked&&!drawing)gesture(d.hands?.[0]);
    queueMicrotask(pump);
    if(focus.reply&&!paused&&revision===current.rev&&job===null){
      const question=focus.reply;
      delete focus.reply;
      const result=describe(question,d);
      if(result){answer=result;speak(result);}
    }
  }
  function describe(q,d){
    if(mode==='face')return T.faceSummary(d)+(/hair|glass|groom|look today|appearance|accessor/.test(q)?' Review a still for styling advice.':'');
    if(mode==='read'){
      if(d.code)return 'Code contents, shown as text only. '+d.code.text;
      if(focus.match)return d.boxes.length?'I marked the matching text.':'I couldn’t read a match. Try a tighter crop or review a still.';
      if(d.docError)return 'Local OCR could not start. Try switching to preview and back.';
      if(!d.text)return 'I couldn’t read clear text here. Move closer and avoid glare.';
      if(/translate|summari|solve|explain|analy|important|troubleshoot/.test(q))return 'I read the text. Review a still to ask your AI provider about it. '+d.text;
      return d.text;
    }
    if(mode==='hands')return d.hands.length?'Tracking '+d.hands.length+(d.hands.length===1?' hand.':' hands.'):'I don’t see a hand clearly yet.';
    const boxes=d.boxes;
    if(!boxes.length)return focus.held?'I can’t confidently match an object to your hand. Try pointing to it.':
      'No confident match in view. I’ll keep looking. Tap an object to select it, or review a still for broader recognition.';
    if(/what colou?r/.test(q))return 'The main color in the '+last.label+' area appears '+last.color+'.';
    if(focus.held)return 'Near your hand I can see '+T.summary(boxes)+'.';
    if(/how many|count/.test(q))return 'I detected '+boxes.length+' in this view. '+T.summary(boxes)+'.';
    if(focus.target||focus.color||focus.track)return 'I marked '+T.summary(boxes)+' in view.';
    const sides=['left','center','right'].map((label,i)=>{
      const names=T.summary(boxes.filter(b=>Math.floor((b.x+b.w*.5)*3)===i));return names?label+' — '+names:'';
    }).filter(Boolean).join('. ');
    return 'From this angle, I can identify '+sides+'.'+(/organi|hazard|recommend|analy/.test(q)?' Review a still for more detailed advice.':'');
  }
  function reviewStill(question){
    if(!stream||source.width<=1||!lastStamp||performance.now()-lastStamp>1500)return text('Wait for the first camera or screen frame.');
    const ai=window.XCProvider;
    if(!ai.ready||ai.unavailable)return text('Connect an image-capable AI provider in Settings to get a detailed answer. Local tools are still available.');
    const still=document.createElement('canvas'),scale=Math.min(1,1440/Math.max(source.width,source.height));
    still.width=Math.round(source.width*scale);still.height=Math.round(source.height*scale);
    still.getContext('2d').drawImage(source,0,0,still.width,still.height);
    const jpeg=still.toDataURL('image/jpeg',.83);
    if(jpeg.length>1700000)return text('Crop the view before reviewing this image.');
    const provider=ai.provider;
    review={provider,jpeg,still};el('options').hidden=true;
    el('title').textContent='Share one still with '+ai.title+'?';
    el('note').textContent='Only this picture and the question below will be sent. Check for private information. Provider data policies and costs apply.';
    el('question').hidden=$('img').hidden=false;$('img').src=jpeg;
    el('question').value=question||ask||'Describe the visible scene and mark the main items.';
    el('approve').textContent='Send one still';el('review').hidden=false;
  }
  function faceRequest(q){
    review={face:true,q};el('title').textContent='Allow local face tracking?';
    el('note').textContent='XC estimates facial landmarks, lip movement and head angle until you leave this mode. Get consent from everyone in view. No biometric profile is saved.';
    el('question').hidden=$('img').hidden=true;el('approve').textContent='Allow face mesh';el('review').hidden=false;
  }
  async function approve(){
    const r=review;if(!r||r.result||!stream)return;
    const q=el('question').value.trim();dismiss();
    if(r.face){setMode('face',{reply:r.q});faceConsent=true;text('Looking for facial landmarks…');return;}
    if(!q)return text('Write a question before sharing.');
    invalidate();const rev=revision;cloud=new AbortController();
    text('Analyzing the approved still…');
    try{
      const result=await window.XCProvider.visionFrame(r.jpeg.split(',')[1],q,'',cloud.signal,r.provider);
      if(rev!==revision)return;
      const boxes=[];
      for(const b of (Array.isArray(result.objects)?result.objects:[]).slice(0,12)){
        const a=b?.box_2d;
        if(!Array.isArray(a)||a.length!==4||!a.every(v=>Number.isFinite(v)&&v>=0&&v<=1000)||typeof b.label!=='string')continue;
        const [y,x,y2,x2]=a.map(n=>n*.001);
        if(x2>x&&y2>y)boxes.push({x,y,w:x2-x,h:y2-y,label:b.label.slice(0,64)});
      }
      answer=result.answer.slice(0,6000);
      // Model boxes belong to this approved frame only. Never project stale AI coordinates onto moving video.
      if(boxes.length){
        const display=document.createElement('canvas');display.width=r.still.width;display.height=r.still.height;
        const scaled=document.createElement('canvas');scaled.width=display.width;scaled.height=display.height;
        const c=display.getContext('2d');c.drawImage(r.still,0,0);T.render(scaled,{boxes},999);c.drawImage(scaled,0,0);
        review={result:true};el('review').hidden=false;el('title').textContent='Analyzed still';
        el('note').textContent='These are estimates for the approved image. Select a marked item to follow its appearance live.';
        $('img').src=display.toDataURL('image/jpeg',.9);$('img').hidden=false;el('question').hidden=true;
        el('approve').hidden=true;el('decline').textContent='Back to live';
        $('img').onclick=async e=>{
          const rect=$('img').getBoundingClientRect(),pt={x:(e.clientX-rect.x)/rect.width,y:(e.clientY-rect.y)/rect.height};
          const match=boxes.filter(b=>T.inside(b,pt)).sort((a,b)=>a.w*a.h-b.w*b.h)[0];if(!match)return;
          setMode('objects',{track:true,outline:true});const token=revision;
          // Initialize the appearance tracker on the original approved pixels.
          const bitmap=await createImageBitmap(r.still);
          if(token!==revision){bitmap.close();return;}
          engine?.terminate();engine=new Worker('vision-worker.js');job={id:++sequence,rev:token,t:performance.now()};
          engine.onmessage=()=>{job=null;engine.onmessage=({data})=>finish(data);};
          engine.onerror=()=>failed(token);
          engine.postMessage({bitmap,id:sequence,track:true,seed:match,token},[bitmap]);
          text('Looking for '+match.label+' in the live view.');
        };
      }
      speak(answer);
    }catch{if(rev===revision)text('I couldn’t analyze that image. Check the provider, model and connection. Local vision is available.');}
    finally{if(rev===revision)cloud=null;}
  }
  const screenRE=/\b(?:my screen|on screen|screen vision|share screen|settings button|this error|my code|where to click|which app(?:lication)? is open)\b/;
  const faceRE=/\b(?:face|facial|look today|hairstyle|grooming|glasses suit|my appearance|my expression)\b/;
  const outfitRE=/\b(?:outfit|clothing|shoes should|colors match|formal event|my clothes|my style|colour[s]? match)\b/;
  const readRE=/\b(?:read|document|receipt|barcode|bar code|qr|this page|this text|equation|translate|summarize|summarise|button|this error|my code)\b/;
  const names={'phone':'cell phone','smartphone':'cell phone','mobile':'cell phone','computer':'laptop','monitor':'tv','television':'tv','plant':'potted plant','glasses':'wine glass'};
  function command(raw){
    const q=raw.toLowerCase().replace(/^(?:hey |hi )?(?:xc|xec)[, ]+/,'').replace(/[?.!]+$/,'').trim();
    if(/\b(close|stop|disable|turn off|exit|deactivate|end)\b.*\b(vision|camera|sharing|capture|scanner)\b/.test(q)){close();return 'Visual systems off.';}
    show();
    if(!stream){
      pending=q;
      const msg=screenRE.test(q)?'Choose Share screen, then select a source.':'Choose Use camera to allow live vision.';
      text(msg);return msg;
    }
    if(art(q))return annotate(art(q));
    if(/(?:summari[sz]e|translate|explain|solve|troubleshoot|advise|recommend|where to click|which app|analy[sz]e my code|how do i (?:solve|fix))/.test(q)&&!faceRE.test(q)&&!outfitRE.test(q)){
      if(screenRE.test(q)&&kind!=='screen')return 'Stop the camera and choose Share screen to switch sources.';
      ask=q;reviewStill(q);return '';
    }
    if(/gesture/.test(q)){
      if(/disable|stop|turn off/.test(q)){el('gesture').checked=false;return 'Gesture shortcuts disabled.';}
      el('gesture').checked=true;setMode('hands',{target:'hand'});return 'Gesture shortcuts enabled for this session.';
    }
    if(/switch|flip/.test(q)&&/camera/.test(q)){switchCamera();return '';}
    if(/remove.*highlight|clear.*selection|stop tracking/.test(q)){setMode('live');return 'Highlights removed.';}
    if(/clear.*(?:session|context)/.test(q)){clear();return 'Visual context cleared.';}
    if(/pause|resume/.test(q)){pause(/pause/.test(q));return paused?'Scanning paused.':'Scanning resumed.';}
    if(/zoom (in|out)/.test(q)){zoom(q.includes('in')?.7:1.45);return 'View adjusted.';}
    if(screenRE.test(q)&&kind!=='screen')return 'Stop the camera and choose Share screen to switch sources.';
    ask=q;let target={reply:q};
    if(faceRE.test(q)){
      if(!faceConsent){faceRequest(q);return 'Please confirm local face tracking first.';}
      setMode('face',target);
    }else if(outfitRE.test(q)){
      setMode('outfit');reviewStill(q+'. Identify visible clothing, accessories and footwear with boxes. Give constructive advice on coordination, presentation, formality and occasion. If requested, score the styling only.');
      return '';
    }else if(readRE.test(q)||kind==='screen'&&!/objects|phone|hand/.test(q)){
      const match=q.match(/(?:highlight|locate|find|mark|show me) (?:the )?([\w-]+)/)?.[1];
      setMode('read',{...target,match});
    }else if(/\bhand[s]?\b/.test(q)&&!/holding|in my/.test(q))setMode('hands',{...target,target:'hand',outline:true});
    else{
      const color=q.match(/\b(red|blue|orange|black|white|green|purple|yellow|pink|brown|cyan|gray)\b/)?.[1];
      const ref=q.includes('previous')?previous:last;
      const obj=q.match(/(?:highlight|locate|find|track|outline|mark|look for|follow|how many) (?:the |a |my |your )?(.+)/)?.[1];
      if(/holding|in my hand/.test(q))target.held=true;
      else if(color)target.color=color;
      else if(/(?:\bit\b|that thing|this object|previous object|just highlighted|its colou?r)/.test(q)&&ref){
        if(focus.track&&!q.includes('previous')){const s=describe(q,data);text(s);return s;}
        if(ref.label.endsWith(' region'))target.color=ref.label.split(' ')[0];else target.target=ref.label;
      }else if(obj&&!/everything|all|objects|left|right|that thing|\bit\b/.test(obj)){
        const noun=obj.replace(/ (?:on|in|for) .+$/,'').replace(/s$/,'');
        target.target=names[noun]||noun;
      }
      if(/\b(left|right)\b/.test(q))target.side=q.includes('left')?'left':'right';
      target.outline=!!target.target||target.held;
      setMode(/room|desk|workspace|surroundings/.test(q)?'room':'objects',target);
    }
    text('Checking the current view…');return '';
  }
  function plan(raw){
    const q=raw.toLowerCase().replace(/^(?:hey |hi )?(?:xc|xec)[, ]+/,'').replace(/[?.!]+$/,'').trim();
    if(art(q)&&(active()||['banana','circle'].includes(art(q))))return {private:true,execute:async()=>command(raw)};
    if(active()&&/^(?:what (?:am i looking at|is in front of me|do you see|can you see)|what['’]s in front of me|describe (?:the |my )?(?:scene|view|surroundings))$/.test(q))
      return {private:true,execute:async()=>command('what can you see')};
    if(active()&&!/\b(this|that|my|camera|visible|screen|view|holding|see|here|in front|these|those|it|its|vision|face|outfit|document|gestures?|zoom|highlight|track|sharing|capture|scan|scanner|selection|session|surroundings|workspace|desk|room|pointing|left|right|previous|context|receipt|codes?|barcode|qr|text|objects?|hands?)\b/.test(q)&&
      !/^(?:pause|resume)(?: scanning)?$/.test(q)&&!faceRE.test(q)&&!outfitRE.test(q))return null;
    if(!active()&&/\b(?:how (?:does|do)|what (?:is|are)|explain|history of)\b.*\b(?:camera|facial recognition|vision)\b/.test(q)&&!/my camera|look at/.test(q))return null;
    if(!active()&&!screenRE.test(q)&&!faceRE.test(q)&&!outfitRE.test(q)&&
      !/\b(?:camera[s]?|vision mode|live vision|open vision|can you see me|what can you see|look at this|what am i holding|in my hand|highlight|track my|enable gesture|activate gesture|find my (?:wallet|phone|keyboard|mouse)|my room|on my desk|my workspace|how many objects|read this|scan this|this document|this equation|this page|this text)\b/.test(q))return null;
    if(active()&&!/explain|solve|troubleshoot|advise|recommend|camera|vision|sharing|capture|scanner|highlight|what.*(?:this|that|see|holding|desk|colou?r|hand)|switch|scan|gesture|pause|resume|find|track|select|mark|zoom|previous|on the (?:left|right)|room|workspace|how many|visible|clear.*session|look at|surrounding|can you see|this view/.test(q)&&
      ![readRE,screenRE,faceRE,outfitRE].some(re=>re.test(q)))return null;
    return {private:true,execute:async()=>command(raw)};
  }
  function init(actions){
    hooks=actions;document.body.append(panel);controls(false);clear();
    document.querySelector('#open-vision').onclick=show;
    window.xcDesktop?.stopVision?.(stop);
    panel.oncancel=e=>{e.preventDefault();stop();};click('stop',stop);
    window.addEventListener('pagehide',close);
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&(kind!=='screen'||!window.xcDesktop))stop();});
    click('clear',()=>{hooks.stopReply();clear();});click('camera',()=>capture('camera'));
    click('screen',sources);click('share',()=>capture('screen',el('source').value));
    click('switch',switchCamera);click('mic',()=>hooks.mic());
    el('translate').hidden=!window.xcDesktop?.localChat;
    click('translate',()=>{
      if(window.XCTranslate?.active()){window.XCTranslate.reset();text('Translation stopped.');return;}
      if(!window.XCTranslate?.ready())return text('Enable Local chat in Assistant tools first.');
      setMode('read');window.XCTranslate.start();text('Reading English text locally…');
    });
    click('presence',()=>{
      if(kind!=='camera'||!stream)return;
      personSeen=personSeen?null:window.XCCompanion.presenceGate();
      el('presence').setAttribute('aria-pressed',String(!!personSeen));
      el('presence').textContent=personSeen?'Presence on':'Presence off';
      if(personSeen)setMode('auto');
      text(personSeen?'Person alerts in Auto and Objects mode. No identity matching.':'Person alerts off.');
    });
    el('sound').setAttribute('role','status');
    click('torch',async()=>{
      const t=stream.getVideoTracks()[0],torch=!t.getSettings().torch;
      try{await t.applyConstraints({advanced:[{torch}]});el('torch').textContent=torch?'Light off':'Light';}
      catch{text('This camera cannot change its light.');}
    });
    click('pen',()=>trace(!drawing));
    for(const [id,item] of Object.entries({banana:'banana',circle:'circle',undo:'undo',erase:'clear'}))click(id,()=>text(annotate(item)));
    click('pause',()=>pause(!paused));click('deep',()=>reviewStill());
    click('approve',approve);click('decline',dismiss);click('back',dismiss);
    click('more',()=>{dismiss();el('options').hidden=false;});
    click('plus',()=>zoom(.75));click('minus',()=>zoom(1.33));click('reset',()=>reframe(full()));
    click('region',()=>{selecting=!selecting;el('region').textContent=selecting?'Cancel crop':'Crop';if(selecting)text('Drag over the part of the picture to analyze.');});
    el('mode').onchange=()=>{
      const m=el('mode').value;
      if(m==='face')return faceRequest('scan my face');
      if(m==='outfit')return command('analyze this outfit');
      ask='';setMode(m,m==='hands'?{target:'hand'}:m==='read'?{reply:'read'}:m==='room'?{reply:'room'}:{});
      text(m==='live'?'Live preview. Select a target to resume scanning.':'Tap to select an object, or ask about the view.');
    };
    try{prefs=JSON.parse(localStorage.getItem('xc.localGestures')||'{}')||{};}catch{}
    for(const [name,action] of Object.entries(T.defaults)){
      const label=document.createElement('label'),s=document.createElement('select');
      for(const a of [...Object.values(T.defaults),'Read text'])s.add(new Option(a,a));
      s.value=prefs[name]||action;
      s.onchange=()=>{prefs[name]=s.value;try{localStorage.setItem('xc.localGestures',JSON.stringify(prefs));}catch{}};
      label.append(name,s);el('maps').append(label);
    }
    $('form').onsubmit=e=>{
      e.preventDefault();const q=el('input').value.trim();if(!q)return;el('input').value='';
      if(review){text('Finish or cancel the current review first.');el('input').value=q;return;}
      hooks.ask(q);
    };
    const pointers=new Map();
    function at(e){const r=markers.getBoundingClientRect();return M.map((e.clientX-r.x)/r.width,(e.clientY-r.y)/r.height,mirror);}
    function gap(){const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y);}
    function box(pt){return {x:Math.min(down.x,pt.x),y:Math.min(down.y,pt.y),w:Math.abs(pt.x-down.x),h:Math.abs(pt.y-down.y)};}
    markers.onpointerdown=e=>{
      markers.setPointerCapture(e.pointerId);pointers.set(e.pointerId,at(e));down=at(e);
      if(pointers.size===2){pinch=gap();down=null;}
    };
    markers.onpointermove=e=>{
      if(!pointers.has(e.pointerId))return;
      const pt=at(e);pointers.set(e.pointerId,pt);
      if(pointers.size===2&&gap()>.02&&pinch){const d=gap();zoom(pinch/d);pinch=d;}
      else if(down&&selecting)T.render(markers,{},1000,box(pt));
    };
    markers.onpointercancel=()=>{pointers.clear();down=null;};
    markers.onpointerup=e=>{
      pointers.delete(e.pointerId);if(!down)return;
      const pt=at(e);
      if(selecting){
        const b=box(pt);selecting=false;el('region').textContent='Crop';
        if(b.w*crop.w>.08&&b.h*crop.h>.08)reframe({x:crop.x+b.x*crop.w,y:crop.y+b.y*crop.h,w:b.w*crop.w,h:b.h*crop.h});
        else text('Choose a larger region.');
      }else{
        const track=stream.getVideoTracks()[0];
        if(kind==='camera'&&track.getCapabilities?.().pointsOfInterest)
          track.applyConstraints({advanced:[{pointsOfInterest:[{x:crop.x+pt.x*crop.w,y:crop.y+pt.y*crop.h}]}]}).catch(()=>{});
        select(pt);
      }
      down=null;
    };
  }
  function visibleText(){
    if(!active()||!stream||review||mode!=='read'||paused||performance.now()-lastOverlay>3000)return '';
    return String(data.text||'').trim().slice(0,3000);
  }
  return {init,plan,close,heard,micState,level,visibleText,reply(s){if(active()&&!review)text(s);},get active(){return active();}};
})();
