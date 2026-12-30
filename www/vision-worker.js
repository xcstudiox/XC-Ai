// All camera pixels stay in this worker or the current view. No local cache of frames.
self.exports={};
const root=new URL('vendor/vision/',location.href).href;
importScripts(root+'vision.js');
const mp=self.exports;
delete self.exports;
const models=new Map();
let nextID=1;
function associate(boxes,old){
  // One-to-one matching within a class. Never draw predicted or missing detections.
  const used=new Set();
  for(const b of boxes){
    let best,d=.3;
    for(const a of old){
      if(a.label!==b.label||used.has(a.id))continue;
      const e=Math.hypot(a.x+.5*a.w-b.x-.5*b.w,a.y+.5*a.h-b.y-.5*b.h)+.25*(Math.abs(a.w-b.w)+Math.abs(a.h-b.h));
      if(e<d){best=a;d=e;}
    }
    b.id=best?.id||nextID++;used.add(b.id);
  }
  return boxes;
}
let files,canvas,ctx,frame,lastObjects=[],lastScan=-1e5,patch,clock=0;
async function model(key){
  if(models.has(key))return models.get(key);
  files ||= await mp.FilesetResolver.forVisionTasks(root.slice(0,-1));
  const [type,src,extra]={
    objects:[mp.ObjectDetector,'objects.tflite',{scoreThreshold:.43,maxResults:15,runningMode:'VIDEO'}],
    hands:[mp.HandLandmarker,'hands.task',{numHands:2,runningMode:'VIDEO'}],
    face:[mp.FaceLandmarker,'face.task',{numFaces:1,runningMode:'VIDEO',outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true}],
    segment:[mp.InteractiveSegmenter,'segment.tflite',{outputCategoryMask:true,outputConfidenceMasks:false}]
  }[key];
  const item=await type.createFromOptions(files,{baseOptions:{modelAssetPath:root+src},...extra});
  models.set(key,item);return item;
}
const clamp=n=>Math.min(1,Math.max(0,n));
function rectangle(left,top,right,bottom,label,score){
  const x=clamp(left),y=clamp(top);
  return {x,y,w:clamp(right)-x,h:clamp(bottom)-y,label,score};
}
function bounds(points,label){
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return rectangle(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),label);
}
function hsv(r,g,b){
  const m=Math.max(r,g,b),d=m-Math.min(r,g,b);
  if(m<38)return 'black';
  if(d<.16*m)return m>196?'white':'gray';
  const h=(6+(m===r?(g-b)/d:m===g?2+(b-r)/d:4+(r-g)/d))%6*60;
  return h<16||h>=344?'red':h<43?(m<164?'brown':'orange'):h<69?'yellow':h<163?'green':h<193?'cyan':h<256?'blue':h<291?'purple':'pink';
}
function colorOf(b){
  const colors=new Map();
  for(let i=2;i<9;i++)for(let j=2;j<9;j++){
    const k=4*(Math.floor((b.y+b.h*i/10)*canvas.height)*canvas.width+Math.floor((b.x+b.w*j/10)*canvas.width));
    const c=hsv(frame[k],frame[k+1],frame[k+2]);colors.set(c,(colors.get(c)||0)+1);
  }
  return [...colors].sort((a,b)=>b[1]-a[1])[0]?.[0];
}
// Largest connected region of the requested colour. Reject isolated pixels.
function colorRegion(name){
  const w=Math.floor(canvas.width/4),h=Math.floor(canvas.height/4),data=new Uint8Array(w*h);
  for(let i=0;i<data.length;i++){
    const k=16*(i%w+Math.floor(i/w)*canvas.width);
    if(hsv(frame[k],frame[k+1],frame[k+2])===name)data[i]=1;
  }
  let largest=[];
  for(let i=0;i<data.length;i++)if(data[i]){
    const q=[i];data[i]=0;
    for(let j=0;j<q.length;j++){
      const p=q[j];
      for(const n of [p-w,p+w,p%w?p-1:-1,p%w<w-1?p+1:-1])
        if(data[n]){data[n]=0;q.push(n);}
    }
    if(q.length>largest.length)largest=q;
  }
  if(largest.length<Math.max(28,w*h*.0018))return null;
  data.fill(0);let l=w,t=h,r=0,b=0;
  for(const p of largest){const x=p%w,y=Math.floor(p/w);l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);data[p]=1;}
  return {box:rectangle(l/w,t/h,r/w,b/h,name+' region'),mask:{w,h,data}};
}
function sample(b,out){
  let index=0;
  for(let y=0;y<10;y++)for(let x=0;x<10;x++){
    const k=4*(Math.floor((b.y+(y+.5)*b.h/10)*canvas.height)*canvas.width+Math.floor((b.x+(x+.5)*b.w/10)*canvas.width));
    out[index++]=frame[k];out[index++]=frame[k+1];out[index++]=frame[k+2];
  }
}
function track(seed,token){
  if(seed && (!patch||patch.token!==token)){
    const data=new Uint8Array(300);sample(seed,data);patch={data,box:seed,token,miss:0};
    return seed;
  }
  if(!patch||patch.token!==token)return null;
  const a=patch.box,buf=new Uint8Array(300);
  let best,loss=Infinity;
  const range=patch.miss>1?1:.145;
  for(const k of [.91,1,1.1]){
    const w=a.w*k,h=a.h*k;
    const dx=Math.max(range===1?.025:.008,w*.085),dy=Math.max(range===1?.025:.008,h*.085);
    for(let x=a.x-Math.floor(range/dx)*dx;x<=a.x+range;x+=dx){
      if(x<0||x+w>1)continue;
      for(let y=a.y-Math.floor(range/dy)*dy;y<=a.y+range;y+=dy){
        if(y<0||y+h>1)continue;
        const b={x,y,w,h,label:a.label};sample(b,buf);
        let error=0;
        for(let i=0;i<300;i++)error+=Math.abs(buf[i]-patch.data[i]);
        const score=error/300+7*Math.hypot(x-a.x,y-a.y);
        if(score<loss){loss=score;best=b;}
      }
    }
  }
  if(!best||loss>24){patch.miss++;return null;}
  patch.miss=0;patch.box=best;return best;
}
function barcode(){
  if(!self.ZXing)importScripts(root+'zxing.js');
  const z=self.ZXing,w=canvas.width,h=canvas.height,gray=new Uint8ClampedArray(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(frame[i*4]+2*frame[i*4+1]+frame[i*4+2])>>2;
  try{
    const result=new z.MultiFormatReader().decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray,w,h))));
    const pts=result.getResultPoints()?.map(p=>({x:p.getX()/w,y:p.getY()/h}))||[];
    return {text:result.getText().slice(0,2000),box:pts.length?bounds(pts,'Code'):null};
  }catch{return null;}
}
async function segment(pt){
  const engine=await model('segment');
  let mask;
  engine.segment(canvas,{keypoint:pt},result=>{
    const m=result.categoryMask;
    if(!m)return;
    const src=m.getAsUint8Array(),w=m.width,h=m.height;
    const start=Math.min(h-1,Math.floor(pt.y*h))*w+Math.min(w-1,Math.floor(pt.x*w));
    const data=new Uint8Array(src.length),q=new Int32Array(data.length);
    let n=1;q[0]=start;data[start]=1;
    for(let j=0;j<n;j++){
      const p=q[j];
      for(const k of [p-w,p+w,p%w?p-1:-1,p%w<w-1?p+1:-1])
        if(k>=0&&k<src.length&&!data[k]&&src[k]===src[start]){data[k]=1;q[n++]=k;}
    }
    if(n>20 && n<data.length*.95)mask={data,w:m.width,h:m.height};
  });
  return mask;
}
self.onmessage=async({data:q})=>{
  const {bitmap,id}=q,begin=performance.now();
  try{
    if(q.clear){nextID=1;patch=null;lastObjects=[];lastScan=-1e5;return;}
    if(!canvas||canvas.width!==bitmap.width||canvas.height!==bitmap.height){
      canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
      ctx=canvas.getContext('2d',{willReadFrequently:true});
    }
    ctx.drawImage(bitmap,0,0);bitmap.close();
    const w=canvas.width,h=canvas.height;
    frame=ctx.getImageData(0,0,w,h).data;
    let brightness=0,count=0;
    for(let i=0;i<frame.length;i+=164){brightness+=.2126*frame[i]+.7152*frame[i+1]+.0722*frame[i+2];count++;}
    const out={id,boxes:[],hands:[],brightness:Math.round(brightness/count)};
    clock=Math.max(clock+1,Math.round(performance.now()));
    if(q.code)out.code=barcode();
    if(q.objects){
      if(clock-lastScan>78 || q.force||q.target){
        const det=(await model('objects')).detectForVideo(canvas,clock);
        lastObjects=associate(det.detections.map(({boundingBox:b,categories:[c]})=>
          rectangle(b.originX/w,b.originY/h,(b.originX+b.width)/w,(b.originY+b.height)/h,c.categoryName,c.score)),lastObjects);
        lastScan=clock;
      }
      out.boxes=lastObjects.map(b=>({...b,color:colorOf(b)}));
    }
    if(q.color){
      const item=colorRegion(q.color);
      out.boxes=[];if(item){out.boxes=[item.box];out.mask=item.mask;}
    }
    if(q.hands){
      const result=(await model('hands')).detectForVideo(canvas,clock);
      out.hands=result.landmarks;
      out.handScores=result.handedness?.map(classes=>classes[0]?.score||0)||[];
      if(q.target==='hand')out.boxes=out.hands.map(h=>bounds(h,'hand'));
    }
    if(q.face){
      const result=(await model('face')).detectForVideo(canvas,clock);
      out.face=result.faceLandmarks[0];
      if(out.face){
        out.pose=result.facialTransformationMatrixes?.[0]?.data;
        out.mouth=result.faceBlendshapes?.[0].categories.find(c=>c.categoryName==='jawOpen')?.score;
        out.edges=mp.FaceLandmarker.FACE_LANDMARKS_TESSELATION?.map(c=>[c.start,c.end]);
      }
    }
    if(q.track){
      const found=track(q.seed,q.token);
      out.boxes=found?[{...found,color:colorOf(found)}]:[];
    }
    if(q.target&&q.target!=='hand'&&!q.color&&!q.track){
      out.boxes=out.boxes.filter(b=>b.label===q.target);
    }
    if(q.anchor&&out.boxes.length>1){
      const cost=b=>Math.hypot(b.x+.5*b.w-q.anchor.x,b.y+.5*b.h-q.anchor.y);
      const match=out.boxes.find(b=>b.id===q.selected)||out.boxes.sort((a,b)=>cost(a)-cost(b))[0];
      out.boxes=[match];
    }
    if(q.point||q.outline&&out.boxes.length){
      const b=out.boxes[0];
      const pt=q.point||{x:b.x+b.w/2,y:b.y+b.h/2};
      try{out.mask=await segment(pt);}catch{out.segmentUnavailable=true;}
      if(q.point&&out.mask){
        let x=w,y=h,r=0,bottom=0;
        for(let i=0;i<out.mask.data.length;i++)if(out.mask.data[i]){
          const u=i%out.mask.w,v=Math.floor(i/out.mask.w);
          x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u+1);bottom=Math.max(bottom,v+1);
        }
        const box=rectangle(x/out.mask.w,y/out.mask.h,r/out.mask.w,bottom/out.mask.h,'Selected object');
        out.boxes=[{...box,color:colorOf(box)}];track(box,q.token);
      }
    }
    out.inferenceMs=performance.now()-begin;
    postMessage(out);
  }catch(error){postMessage({id,error:String(error.message||error).slice(0,220)});}
  finally{bitmap?.close();frame=null;}
};
