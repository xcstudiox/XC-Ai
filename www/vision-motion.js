// All coordinates are normalized in the cropped video. CSS mirrors the image
// and detection canvas together. Ink is drawn in display coordinates.
window.XCMotion=(()=>{
  const clamp=x=>Math.max(0,Math.min(1,x));
  const map=(x,y,mirror)=>({x:clamp(mirror?1-x:x),y:clamp(y)});
  function circle(path,w,h){
    if(path.length<12)return null;
    const xs=path.map(p=>p.x*w),ys=path.map(p=>p.y*h);
    const a=Math.min(...xs),b=Math.max(...xs),c=Math.min(...ys),d=Math.max(...ys);
    const x=(a+b)/2,y=(c+d)/2,r=(b-a+d-c)/4;
    if(r<Math.min(w,h)*.075||Math.abs(b-a-d+c)>r*.8)return null;
    const angles=xs.map((u,i)=>Math.atan2(ys[i]-y,u-x));
    let sweep=0,travel=0,error=0;
    for(let i=0;i<xs.length;i++){
      error+=Math.abs(Math.hypot(xs[i]-x,ys[i]-y)/r-1);
      if(i){
        const delta=angles[i]-angles[i-1],step=Math.atan2(Math.sin(delta),Math.cos(delta));
        if(Math.abs(step)>1.18)return null;
        sweep+=step;travel+=Math.abs(step);
      }
    }
    const gap=Math.hypot(xs.at(-1)-xs[0],ys.at(-1)-ys[0])/r;
    if(gap>.54||Math.abs(sweep)<5.7||travel>7.8||error/path.length>.14)return null;
    return {type:'circle',x:x/w,y:y/h,r:r/Math.min(w,h)};
  }
  function pen(){
    let path=[],last=0,until=0;
    const reset=()=>{path=[];last=0;};
    return {reset,get path(){return path;},sample(hand,confidence,now,w,h,mirror){
      const tip=hand?.[8];
      if(now<until||!tip||!(confidence>=.72)||![tip.x,tip.y].every(Number.isFinite)||
        Math.hypot(tip.x-hand[0].x,tip.y-hand[0].y)<1.07*Math.hypot(hand[6].x-hand[0].x,hand[6].y-hand[0].y)){
        reset();return;
      }
      const p=map(tip.x,tip.y,mirror);
      if(now-last>550||path.length>150)reset();
      last=now;
      const prev=path.at(-1);
      if(prev){
        const jump=Math.hypot(p.x-prev.x,p.y-prev.y);
        if(jump<.006)return;
        if(jump>.32)reset();
        else {p.x=.68*p.x+.32*prev.x;p.y=.68*p.y+.32*prev.y;}
      }
      path.push(p);
      const done=circle(path,w,h);
      if(done){until=now+1100;reset();return done;}
    }};
  }
  function paint(canvas,items,path){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height,s=Math.min(w,h);
    g.clearRect(0,0,w,h);
    g.lineCap=g.lineJoin='round';
    for(const item of items){
      g.save();g.translate(w*item.x,h*item.y);g.scale(s,s);
      if(item.type==='banana'){
        // Original curved peel, stem and two ridges, in unit canvas coordinates.
        g.scale(.0038,.0038);
        const fill=(shape,color,line=2)=>{
          const p=new Path2D(shape);g.fillStyle=color;g.fill(p);g.lineWidth=line;g.strokeStyle='#57361b';g.stroke(p);
        };
        fill('M -54 -7 Q -12 21 32 -31 L 33 -45 L 42 -44 L 41 -32 C 52 24 -26 65 -58 -4 Z','#ffdb44');
        fill('M -54 -7 Q 1 38 41 -32 C 24 27 -25 36 -54 -7 Z','#ed9824',.7);
        fill('M 32 -42 L 32 -48 L 43 -47 L 42 -41 Z M -58 -4 L -55 -9 L -50 -6 L -54 0 Z','#70502a',1);
        g.strokeStyle='#fff5ad';g.lineWidth=3;g.stroke(new Path2D('M -25 5 Q 5 10 28 -18'));
      }else{
        g.beginPath();g.arc(0,0,item.r,0,Math.PI*2);g.lineWidth=.012;g.strokeStyle='#062435';g.stroke();
        g.lineWidth=.006;g.strokeStyle='#57faff';g.stroke();
      }
      g.restore();
    }
    if(path.length){
      g.beginPath();for(const p of path)g.lineTo(p.x*w,p.y*h);
      g.lineWidth=Math.max(3,s*.006);g.strokeStyle='#ffdf7c';g.stroke();
    }
  }
  return {map,circle,pen,paint};
})();
