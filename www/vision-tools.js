// Geometry is always normalized to the displayed crop, never the screen.
window.XCVisualTools=(()=>{
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const inside=(b,p)=>p.x>=b.x&&p.x<b.x+b.w&&p.y>=b.y&&p.y<b.y+b.h;
  const handEdges=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[17,0]];
  const defaults={'Open palm':'Pause','Fist':'Resume','Point':'Select','Thumb up':'Confirm selection','Thumb down':'Cancel selection','Swipe left':'Previous','Swipe right':'Next','Pinch':'Zoom in','Two fingers':'Zoom out'};
  function gestures(emit){
    let origin,last='',start=0,latched='',until=0;
    return h=>{
      const t=performance.now();
      if(!h){origin=null;last=latched='';return;}
      if(!origin||t-origin.t>430)origin={...h[9],t};
      const scale=distance(h[0],h[9]),dx=h[9].x-origin.x;
      if(Math.abs(dx)>Math.max(.16,scale*1.4)&&Math.abs(h[9].y-origin.y)<.13){
        if(t>until)emit(dx<0?'Swipe left':'Swipe right',h[8]);
        until=t+650;origin=null;return;
      }
      const bits=[8,12,16,20].map(i=>+(distance(h[i],h[0])>1.14*distance(h[i-2],h[0]))).join('');
      const thumb=Math.abs(h[4].y-h[5].y)>.55*scale&&Math.abs(h[4].y-h[2].y)>Math.abs(h[4].x-h[2].x);
      const key=distance(h[4],h[8])<.27*scale?'Pinch':
        bits==='1111'?'Open palm':bits==='1100'?'Two fingers':bits==='1000'?'Point':
        bits==='0000'?thumb?(h[4].y<h[2].y?'Thumb up':'Thumb down'):'Fist':'';
      if(key!==last){last=key;start=t;return;}
      if(!key){latched='';return;}
      if(t>until&&t-start>230&&key!==latched){latched=key;until=t+620;emit(key,h[8]);}
    };
  }
  function faceSummary(d){
    const h=d.face;
    if(!h)return 'I can’t locate a face clearly. Face the light and keep your whole face in view.';
    const eye=(a,b,c,d)=>distance(h[a],h[b])/Math.max(.001,distance(h[c],h[d]));
    const eyes=eye(159,145,33,133)+eye(386,374,362,263);
    const tilt=(h[1].x-(h[33].x+h[263].x)/2)/Math.max(.01,distance(h[33],h[263]));
    return [Math.abs(tilt)>.17?'Your face is angled to the side.':'Your face is framed nearly straight on.',
      eyes<.29?'Your eyelids appear close together.':'',
      d.mouth>.16?'Your lips appear parted.':'Your lips appear close together.',
      d.brightness<72?'The scene is dim. Try a soft light in front of you.':d.brightness>195?'Bright areas may wash out detail. Try moving away from the brightest light.':
      h[1].y>.64?'Try aiming the camera slightly lower.':h[1].y<.28?'Try aiming the camera slightly higher.':'For a portrait, keep the lens near eye level.'].join(' ');
  }
  function summary(boxes){
    const groups=new Map();
    for(const b of boxes){const k=b.label;groups.set(k,(groups.get(k)||0)+1);}
    return [...groups].map(([label,n])=>n===1?label:n+' × '+label).join(', ');
  }
  function render(canvas,d,age,region){
    const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    c.clearRect(0,0,w,h);
    const unit=Math.max(1,w/Math.max(1,canvas.clientWidth||w)),a='#00e5ff';
    c.lineWidth=1.6*unit;c.strokeStyle=a;
    if(d.mask){
      const m=d.mask, layer=document.createElement('canvas');layer.width=m.w;layer.height=m.h;
      const pen=layer.getContext('2d'),im=pen.createImageData(m.w,m.h);
      for(let i=0;i<m.data.length;i++)if(m.data[i]){
        const edge=!m.data[i-1]||!m.data[i+1]||!m.data[i+m.w]||!m.data[i-m.w];
        im.data[i*4+1]=229;im.data[i*4+2]=255;im.data[i*4+3]=edge?238:43;
      }
      pen.putImageData(im,0,0);c.drawImage(layer,0,0,w,h);
    }
    function skeleton(points,edges,alpha){
      c.globalAlpha=alpha;c.beginPath();
      for(const [i,j] of edges){c.moveTo(points[i].x*w,points[i].y*h);c.lineTo(points[j].x*w,points[j].y*h);}
      c.stroke();c.globalAlpha=1;
    }
    if(d.face){
      c.lineWidth=.65*unit;skeleton(d.face,d.edges||[],.34);
      c.lineWidth=1.6*unit;skeleton(d.face,[[70,63],[63,105],[105,66],[66,107],[336,296],[296,334],[334,293],[293,300],[33,159],[159,133],[133,145],[145,33],[362,386],[386,263],[263,374],[374,362],[61,13],[13,291],[291,14],[14,61]],.96);
    }
    for(const hnd of d.hands||[])skeleton(hnd,handEdges,.92);
    c.font='600 '+14*unit+'px system-ui';
    for(const b of region?[region]:d.boxes||[]){
      const x=w*b.x,y=h*b.y,bw=w*b.w,bh=h*b.h,L=Math.min(17*unit,bw*.26,bh*.26);
      c.globalAlpha=.36;c.strokeRect(x,y,bw,bh);c.globalAlpha=1;
      if(age<520){c.fillStyle='#00e5ff80';c.fillRect(x,y+bh*age/520,bw,unit);}
      c.beginPath();
      for(const u of [0,1])for(const v of [0,1]){
        const l=x+bw*u,t=y+bh*v;
        c.moveTo(l+(1-u*2)*L,t);c.lineTo(l,t);c.lineTo(l,t+(1-v*2)*L);
      }
      c.stroke();
      if(!b.label)continue;
      const duplicate=b.id&&d.boxes.some(o=>o!==b&&o.label===b.label);
      const text=b.label.slice(0,37)+(duplicate?' · '+b.id:'')+(b.score?'  '+Math.round(b.score*100)+'%':'');
      const len=Math.min(w,c.measureText(text).width+14*unit),l=Math.min(w-len,x),t=Math.max(0,y-24*unit);
      c.fillStyle='#041422eb';c.fillRect(l,t,len,24*unit);c.fillStyle='white';
      c.save();
      if(canvas.parentElement?.classList.contains('mirrored')){c.translate(2*l+len,0);c.scale(-1,1);}
      c.fillText(text,l+7*unit,t+17*unit,len-10*unit);c.restore();
    }
  }
  const root=new URL('vendor/vision/',location.href).href;
  let lib;
  function reader(){
    let job,dead=false,fail;
    const fault=new Promise((_,no)=>fail=no);fault.catch(()=>{});
    async function start(){
      if(!window.Tesseract)await (lib ||= new Promise((ok,no)=>{
        const s=document.createElement('script');s.src=root+'tesseract.min.js';s.onload=ok;s.onerror=()=>{lib=null;no(Error('OCR unavailable'));};document.head.append(s);
      }));
      if(dead)return;
      const o=await Tesseract.createWorker('eng',1,{workerPath:root+'worker.min.js',corePath:root+'tesseract-core-lstm.wasm.js',
        langPath:root.slice(0,-1),workerBlobURL:false,cacheMethod:'none',gzip:false,errorHandler:fail});
      if(dead){o.terminate();return;}return o;
    }
    return {async recognize(frame,match){
      const engine=await Promise.race([job||=start(),fault]);
      if(!engine)return;
      const {data}=await Promise.race([engine.recognize(frame,{}, {blocks:true,text:true}),fault]);
      const boxes=[];
      for(const block of data.blocks||[])for(const para of block.paragraphs)for(const line of para.lines){
        const words=match?line.words.filter(w=>w.text.toLowerCase().includes(match)):[line];
        for(const {bbox:b,text,confidence} of words)if(confidence>=38)boxes.push({x:b.x0/frame.width,y:b.y0/frame.height,
          w:(b.x1-b.x0)/frame.width,h:(b.y1-b.y0)/frame.height,label:match?text.trim():'',score:confidence/100});
      }
      return {text:data.text.trim().slice(0,6000),boxes};
    },stop(){dead=true;job?.then(o=>o?.terminate()).catch(()=>{});}};
  }
  return {inside,defaults,gestures,faceSummary,summary,render,reader};
})();
