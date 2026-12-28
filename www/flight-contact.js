import {Vector3} from './vendor/three.module.js';
import {extent,ground,cave} from './flight-region.js';

// Contact normals point out of the surface. A ragdoll uses the real geometry,
// whereas the flying controller intentionally leaves clearance around the suit.
export function makeContact(structures,surface,crossings){
  return function contact(p,r=.2){
    let result=null;
    function set(type,depth,x,y,z){
      if(depth>0&&(!result||depth>result.depth)){
        result={type,depth,normal:new Vector3(x,y,z).normalize()};
      }
    }
    function box(type,cx,cz,w,d,bottom,top,slope=0){
      const dx=p.x-cx,dz=p.z-cz;
      const X=w+r-Math.abs(dx),Z=d+r-Math.abs(dz),up=top+r-p.y,down=p.y-bottom+r;
      const h=Math.min(X,Z,up,down);
      if(h<=0)return;
      if(h===up)set(type,h,-slope,1,0);
      else if(h===down)set(type,h,slope,-1,0);
      else if(h===X)set(type,h,dx<0?-1:1,0,0);
      else set(type,h,0,0,dz<0?-1:1);
    }
    const x=Math.abs(p.x),z=p.z;
    set('boundary',x+r-extent.x,-Math.sign(p.x),0,0);
    set('boundary',z+r-extent.south,0,0,-1);
    set('boundary',extent.north+r-z,0,0,1);
    const shore=surface(p.x,z);
    if(shore&&p.y>2.48)set('street',shore+r-p.y,0,1,0);
    else if(x>45 && x<377 && Math.abs(z+500)<772)
      box('street',Math.sign(p.x)*211,-500,164,770,-12,shore||2.5);
    const h=ground(p.x,z);
    if(h+r>p.y)set('terrain',h+r-p.y,ground(p.x-.5,z)-ground(p.x+.5,z),1,ground(p.x,z-.5)-ground(p.x,z+.5));
    const arch=cave(p);
    if(arch&&p.y<arch[0]+r&&p.y>arch[1]-r){
      const top=arch[0]+r-p.y,below=p.y-arch[1]+r;
      set('rock',Math.min(top,below),0,top<below?1:-1,0);
    }
    const records=structures(p);
    if(records)for(const b of records){
      if(p.y>b.h+r||p.y<b.base-r)continue;
      if(b.type==='tree'){
        const dx=p.x-b.x,dz=p.z-b.z,dist=Math.hypot(dx,dz);
        if(dist<b.w+r) set('tree',b.w+r-dist,dist?dx:1,0,dz);
      }else box(b.type,b.x,b.z,b.w,b.d,b.base,b.h);
    }
    for(const span of crossings){
      const dz=Math.abs(z-span);
      if(dz>5+r||x>125+r)continue;
      const dx=Math.max(0,x-53),deck=9.73-dx*7.22/72;
      const slope=dx?-Math.sign(p.x)*7.22/72:0;
      box('bridge',0,span,125,4,deck-1.47,deck,slope);
      if(dz>2.6)box('bridge',0,span+Math.sign(z-span)*3.8,125,.15,deck,deck+.81,slope);
      if(x<54){
        if(x>38)box('bridge',Math.sign(p.x)*41,span,1,1.75,-12,46);
        // The cable fan is thin. Leave the clear lane down the channel.
        if(dz<.15+r&&x>3&&x<41&&p.y>10&&p.y<14+x*.81)
          set('bridge',.15+r-dz,0,0,z<span?-1:1);
      }else if(x<120){
        const post=62+16*Math.round((x-62)/16);
        if(post<=110)box('bridge',Math.sign(p.x)*post,span,1,2.5,2.5,deck-.55);
      }
    }
    return result;
  };
}
