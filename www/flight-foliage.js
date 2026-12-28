import * as T from './vendor/three.module.js';

// Branch and leaf clusters are baked once to a mipmapped cutout. Three
// angled clusters give parallax from the street and a canopy from above.
export function canopy(random){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=384;
  const ctx=canvas.getContext('2d');
  ctx.lineCap='round';
  function twig(x,y,angle,length,depth){
    const u=x+Math.cos(angle)*length,v=y+Math.sin(angle)*length;
    ctx.lineWidth=depth*1.34;ctx.strokeStyle='#524839';
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
    if(depth>1){
      for(let i=-1;i<=1;i++)twig(u,v,angle+i*.61+.52*(random()-.5),length*(.52+.27*random()),depth-1);
      return;
    }
    for(let i=0;i<42;i++){
      const r=random()**.56*21,theta=random()*Math.PI*2;
      const px=u+Math.sin(theta)*r,py=v+Math.cos(theta)*r;
      const light=16+random()*22+20*(1-py/384);
      ctx.fillStyle='hsl('+(67+random()*29)+' 25% '+light+'%)';
      ctx.beginPath();ctx.ellipse(px,py,2+random()*4,1.98+random()*1.6,theta,0,Math.PI*2);ctx.fill();
    }
  }
  for(let i=0;i<16;i++)twig(192,206,i*.393,42+random()*21,4);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const pos=[],uv=[],normal=[];
  for(let i=0;i<5;i++){
    const a=i*Math.PI*.4,cs=Math.cos(a),sn=Math.sin(a);
    for(const [u,v] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]){
      const x=u-.5,y=v-.5;
      const outward=.092+y*.54;
      pos.push(cs*x-sn*outward,y*.81,sn*x+cs*outward);
      normal.push(cs*x-sn*outward,.86,sn*x+cs*outward);
      uv.push(u,v);
    }
  }
  const leaf=new T.BufferGeometry();
  leaf.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  leaf.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  leaf.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const make=color=>{
    const mat=new T.MeshLambertMaterial({map,color,side:T.DoubleSide,alphaTest:.43,alphaToCoverage:true});
    // Leaves on either side of a spray share the crown's outward normal.
    mat.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal*=faceDirection;');};
    return mat;
  };
  return {leaf,map,bright:make(0xa4a78e),dark:make(0x788476)};
}
