"""Orthographic relief renderer for XC. Builds masters and all native icon sizes."""
from pathlib import Path
import sys, re
if Path('release/deps').exists(): sys.path.insert(0,str(Path('release/deps').resolve()))
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter
import numpy as np
from math import pi

# Original XC bat outline and wordmark. All measurements are in design units.
def silhouette():
    raw=Path('www/assets/xc-mark.svg').read_text().split('evenodd" d="')[1].split('"')[0].split()
    contours=[]
    while raw:
        op=raw.pop(0)
        if op=='Z': continue
        if op=='M':
            pts=[]
            contours.append(pts)
        def pair(): return np.array([float(raw.pop(0)),float(raw.pop(0))])
        if op=='C':
            a,b,c,d=pts[-1],pair(),pair(),pair()
            pts.extend([(1-u)**3*a+3*u*(1-u)**2*b+3*u*u*(1-u)*c+u**3*d for u in np.linspace(0,1,80)])
        else: pts.append(pair())
    return contours

def wordmark():
    x=[(2,2),(15,2),(28,13),(41,2),(54,2),(34.5,18),(54,34),(41,34),(28,23),(15,34),(2,34),(21.5,18)]
    def bend(a,b,c):
        return [tuple((1-t)**2*np.array(a)+2*(1-t)*t*np.array(b)+t*t*np.array(c)) for t in np.linspace(0,1,80)]
    c=[(101,2),(94,9)]+bend((70,9),(66,9),(66,13))+bend((66,23),(66,27),(70,27))+[(94,27),(101,34)]+bend((67,34),(57,34),(57,24))+bend((57,12),(57,2),(67,2))
    return [((np.asarray(p)-[51.5,18])*1.15+[64,62.6]) for p in [x,c]]

S=4096
def field(contours=None):
    mask=Image.new('1',(2048,2048))
    pen=ImageDraw.Draw(mask)
    if contours is None: pen.rounded_rectangle((20,20,2026,2026),radius=486,fill=1)
    else:
        for i,p in enumerate(contours):
            pen.polygon([tuple(a*16) for a in p],fill=int(i==0 or len(contours)==2))
    bitmap=np.asarray(mask)
    d=distance_transform_edt(bitmap)-distance_transform_edt(~bitmap)
    return np.asarray(Image.fromarray(gaussian_filter(d.astype('f'),1.25)/16).resize((S,S),Image.Resampling.BICUBIC))
def clip(x): return np.clip(x,0,1)
def shade(d,style):
    # Pseudo-height above an extruded side wall, key and two long strip lights.
    result=Image.new('RGBA',(S,S))
    tile=style=='tile'
    bevel=1.72 if tile else (.85 if style=='logo' else 1.54)
    x=np.arange(S,dtype='f')[None,:]/32
    for y0 in range(0,S,96):
        y1=min(y0+96,S)
        y=np.arange(y0,y1,dtype='f')[:,None]/32
        fg=d[y0:y1]
        w=clip(fg/bevel)
        edge=np.sqrt(clip(1-w*w))
        a=max(y0-1,0)
        gy,gx=np.gradient(d[a:y1+1]*32)
        dx=-gx[y0-a:y1-a]*edge
        dy=-gy[y0-a:y1-a]*edge
        key=clip(-.39*dx-.805*dy+.447*w)
        bounce=clip(.62*dx+.63*dy+.48*w)
        ribbon=.55+.45*np.cos((x*.61+y)*.079)
        if tile:
            base=(.37+.35*(1-y/128)+.32*ribbon)*np.array([14,29,47],dtype='f')[:,None,None]
        elif style=='logo':
            base=(.9+.098*np.cos((y+x*.08)*.28))*np.array([219,243,255],dtype='f')[:,None,None]
        else:
            enamel=clip(1.15-y/92+.14*np.cos((x+y*.4)*.08))
            base=np.array([0,99,202],dtype='f')[:,None,None]+enamel*np.array([112,148,59],dtype='f')[:,None,None]
            base+=np.exp(-((x*.27+y-51)/13)**2)*np.array([105,20,8],dtype='f')[:,None,None]
            base+=np.exp(-((x*.35+y-120)/7)**2)*np.array([12,54,33],dtype='f')[:,None,None]
        side=d[max(0,y0-83):max(0,y1-83)]
        side=np.pad(side,((min(y1-y0,max(0,83-y0)),0),(0,0)),constant_values=-1)
        wall=clip(1+fg/3)*(1.1+.32*np.sin(x*.17)+.09*np.sin(fg*9))
        wall=wall*np.array([5,71,111],dtype='f')[:,None,None]
        rim=(key**13*188+bounce**18*149+clip(.04-np.abs(w-.93))*2400)
        rgb=base*(.12+.88*w)+rim+key**3*(66 if tile else 113)
        rgb=rgb*clip(fg*32)+wall*(1-clip(fg*32))
        alpha=clip(np.maximum(side,fg)*31+.5)
        rgba=np.dstack([*np.clip(rgb,0,255),255*alpha]).astype('uint8')
        result.paste(Image.fromarray(rgba),(0,y0))
    return result

def save(img,p,n): img.resize((n,n),Image.Resampling.LANCZOS).save(p)
Path('release').mkdir(exist_ok=True)
logo=shade(field(wordmark()),'logo')
logo.save('release/XC-logo-4K.png')
del logo
tile=shade(field(),'tile')
d=field(silhouette())
face=shade(d,'face')
# Cool light spill from the underside of the raised enamel.
for i in range(0,S,128):
    k=d[i:i+128]
    glow=np.exp(-np.abs(k)/6.8)
    a=np.array(tile.crop((0,i,S,i+128)))
    a[:,:,:3]=np.clip(a[:,:,:3]+glow[:,:,None]*[0,45,92],0,255)
    tile.paste(Image.fromarray(a),(0,i))
tile.alpha_composite(face)
tile.save('release/XC-icon-4K.png')
save(tile,'www/assets/xc-3d.png',512)
save(tile,'release/XC-icon.png',512)
tile.save('www/assets/xc.ico',sizes=[(n,n) for n in (16,24,32,48,64,128,256)],bitmap_format='png')
res=Path('android/app/src/main/res')
for density,size in zip(['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi'],[48,72,96,144,192]):
    directory=res/('mipmap-'+density)
    save(tile,directory/'ic_launcher.png',size)
    rounded=Image.new('RGBA',(768,768),'#071623')
    rounded.alpha_composite(face.resize((682,682),Image.Resampling.LANCZOS),(43,43))
    mask=Image.new('L',rounded.size)
    ImageDraw.Draw(mask).ellipse((0,0,767,767),fill=255)
    rounded.putalpha(mask)
    save(rounded,directory/'ic_launcher_round.png',size)
    adaptive=Image.new('RGBA',(1024,1024))
    adaptive.alpha_composite(face.resize((680,680),Image.Resampling.LANCZOS),(172,172))
    save(adaptive,directory/'ic_launcher_foreground.png',int(size*2.25))
for file in (res/'mipmap-anydpi-v26').glob('ic_launcher*.xml'):
    file.write_text(file.read_text().replace('@drawable/xc_launcher_foreground','@mipmap/ic_launcher_foreground'))
for file in res.rglob('splash.png'):
    with Image.open(file) as source: size=source.size
    # A black native launch frame leads straight into the live canvas sequence.
    Image.new('RGB',size,'black').save(file)
print('XC 4096px masters, ICO and Android assets ready')
