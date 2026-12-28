"""Build the flight suit from a local Octane OBJ directory. No external runtime assets."""
from pathlib import Path
from io import BytesIO
import numpy as np
import sys, json, struct
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

root=Path(sys.argv[1])
V,T,N,F,I,L=[],[],[],[],{},[]
for line in (root/'Octane/Octane.obj').open():
    l=line.split()
    if not l: continue
    if l[0] in ('v','vn','vt'):
        {'v':V,'vn':N,'vt':T}[l[0]].append([float(k) for k in l[1:]])
    if l[0]=='f':
        face=[]
        for ref in l[1:]:
            if ref not in I:
                I[ref]=len(L)
                L.append([int(k)-1 for k in ref.split('/')])
            face.append(I[ref])
        for i in range(2,len(face)): F.append((face[0],face[i-1],face[i]))
V,T,N,F,L=map(np.asarray,[V,T,N,F,L])
idx=L[:,0]
edges=idx[F]
adj=coo_matrix((np.ones(3*len(F)),(edges.ravel(),np.roll(edges,1,axis=1).ravel())),shape=(len(V),len(V)))
count,parts=connected_components(adj,directed=False)
components=np.split(np.argsort(parts),np.cumsum(np.bincount(parts))[:-1])
print(len(V),'vertices',len(F),'triangles',len(components),'components')
if '--islands' in sys.argv:
    report=[]
    for i,part in enumerate(components):
        p=V[part]
        report.append([i,len(part),*np.round(p.mean(0)).astype(int).tolist(),*np.round(p.min(0)).astype(int).tolist(),*np.round(p.max(0)).astype(int).tolist()])
    Path('release/IronRig/islands.json').write_text(json.dumps(report))
    sys.exit()
if '--measure' in sys.argv:
    for part in sorted(components,key=len,reverse=True)[:42]:
        P=V[part]
        if P[:,0].mean() < -10: continue
        print(len(P),np.round(P.min(0)).astype(int),np.round(P.max(0)).astype(int),np.round(P.mean(0)).astype(int))
    img=Image.new('RGB',(840,940),'#051020')
    for part in components:
        col=tuple(int(x) for x in np.random.default_rng(int(part[0])).integers(90,255,3))
        for x,y,z in V[part]:
            img.putpixel((int(250+x*.4),int(930-y*.4)),col)
            img.putpixel((int(650+z*.4),int(930-y*.4)),col)
    img.save('release/checks/geometry.png')
    sys.exit()

# Bind in the source's upright A pose. Attach rigid shells by connected component
# and use short blend bands where soft joint gaskets span multiple pivot points.
joints=[]
def joint(name,parent,*p): joints.append((name,parent,np.asarray(p)/1000))
joint('Pelvis',None,0,1190,0)
joint('Spine',0,0,1360,3)
joint('Chest',1,0,1590,0)
joint('Neck',2,0,1945,0)
joint('Helmet',3,0,2025,10)
for sign,side in [(-1,'R'),(1,'L')]:
    j=len(joints)
    joint('Clavicle'+side,2,sign*78,1835,-10)
    joint('Shoulder'+side,j,sign*283,1845,-10)
    joint('Elbow'+side,j+1,sign*360,1520,-40)
    joint('Forearm'+side,j+2,sign*405,1360,6)
    joint('Wrist'+side,j+3,sign*456,1281,38)
    joint('Hip'+side,0,sign*138,1188,29)
    joint('Knee'+side,j+5,sign*166,673,0)
    joint('Boot'+side,j+6,sign*192,121,-50)
ids=np.zeros((len(V),4),dtype='u1')
weights=np.zeros((len(V),4),dtype='f4')
def smooth(v,c,w):
    u=np.clip((v-c)/w*.5+.5,0,1)
    return u*u*(3-2*u)
for part in components:
    pts=V[part]
    x,y,z=pts.mean(0)
    h=pts[:,1] if np.ptp(pts[:,1])>210 else y
    side=5 if x<0 else 13
    # Descending height bands partition unity, keeping small armour shells rigid.
    if abs(x)>245 and y>920:
        chain=[side+i for i in range(5)]
        bands=[(1910,60),(1530,83),(1350,51),(1281,32)]
        # Rigid glove shells, including the emitter, rotate about the cuff.
        # Only the sleeve that spans the wrist needs a transition band.
        if pts[:,1].max() < 1301 and y < 1260:
            h=1100.
    elif y<1195 and abs(x)>45:
        chain=[side+5,side+6,side+7]
        bands=[(660,88),(117,48)]
    else:
        chain=[4,3,2,1,0]
        bands=[(2045,49),(1950,40),(1585,78),(1360,85)]
    prev=0.
    for bone,(center,width) in zip(chain,bands+[(0,1)]):
        mix=smooth(h,center,width) if bone!=chain[-1] else 1.
        w=mix-prev
        moving=part[np.broadcast_to(w>0,(len(part),))]
        slot=(weights[moving]>0).sum(1)
        ids[moving,slot]=bone
        weights[moving,slot]=np.broadcast_to(w,(len(part),))[w>0] if np.ndim(w) else w
        prev=mix
assert np.allclose(weights.sum(axis=1),1) and weights.min()>=0
assert np.all(np.bincount(ids.ravel(),weights=weights.ravel())>1)
from iron_rig import extend,Rotation
art=Path('release/IronRig')
art.mkdir(parents=True,exist_ok=True)
root_bone,orient=extend(joints,components,V,ids,weights)
doc=dict(asset={'version':'2.0','generator':'XC Octane suit rig'},scene=0,scenes=[dict(nodes=[root_bone,len(joints)])],
         nodes=[],skins=[],images=[],textures=[],meshes=[],bufferViews=[],accessors=[])
binary=bytearray()
def view(data):
    while len(binary)%4: binary.append(0)
    i=len(doc['bufferViews'])
    doc['bufferViews'].append(dict(buffer=0,byteOffset=len(binary),byteLength=len(data)))
    binary.extend(data)
    return i
def attr(values,kind='VEC3',dtype='<f4',component=5126,bounds=False):
    a=np.asarray(values,dtype=dtype)
    meta=dict(bufferView=view(a.tobytes()),componentType=component,count=len(a),type=kind)
    if bounds: meta.update(min=np.atleast_1d(a.min(0)).tolist(),max=np.atleast_1d(a.max(0)).tolist())
    doc['accessors'].append(meta)
    return len(doc['accessors'])-1
matrices=[]
for i,(name,parent,origin) in enumerate(joints):
    node=dict(name=name,translation=(origin if parent is None else origin-joints[parent][2]).tolist())
    if i in orient: node['rotation']=Rotation.from_matrix(orient[i]).as_quat().tolist()
    doc['nodes'].append(node)
    matrix=np.eye(4)
    matrix[3,:3]=-origin
    if i in orient: matrix[:,:3]=matrix[:,:3]@orient[i]
    matrices.append(matrix)
for i,(_,parent,_) in enumerate(joints):
    if parent is not None: doc['nodes'][parent].setdefault('children',[]).append(i)
doc['skins']=[dict(name='Flight rig',joints=list(range(len(joints))),skeleton=root_bone,inverseBindMatrices=attr(matrices,'MAT4'))]
doc['nodes'].append(dict(name='Octane',mesh=0,skin=0))
uv=T[L[:,1],:2].copy()
uv[:,1]=1-uv[:,1]
normal=N[L[:,2]]
normal/=np.maximum(1.e-6,np.linalg.norm(normal,axis=1,keepdims=True))
attrs=dict(POSITION=attr(V[idx]*.001,bounds=True),NORMAL=attr(normal),TEXCOORD_0=attr(uv,'VEC2'),
           JOINTS_0=attr(ids[idx],'VEC4','u1',5121),WEIGHTS_0=attr(weights[idx],'VEC4'))
doc['meshes']=[dict(primitives=[dict(attributes=attrs,material=0,indices=attr(F.ravel(),'SCALAR','<u4',5125))])]
def tex(name,res=2048):
    file=root/'textures'/('Octane_default_'+name+'.1001.png')
    with Image.open(file) as src:
        return src.convert('RGB').resize((res,res),Image.Resampling.LANCZOS)
def pack(image,lossless=False):
    out=BytesIO()
    image.save(out,'PNG' if lossless else 'JPEG',quality=94,subsampling=0)
    i=len(doc['images'])
    doc['images'].append(dict(bufferView=view(out.getvalue()),mimeType='image/png' if lossless else 'image/jpeg'))
    doc['textures'].append(dict(source=i))
    return dict(index=i)
metal=Image.merge('RGB',(Image.new('L',(2048,2048),255),tex('Roughness').getchannel(0),tex('Metallic').getchannel(0)))
pbr=dict(baseColorTexture=pack(tex('BaseColor')),metallicRoughnessTexture=pack(metal),metallicFactor=.86)
doc['materials']=[dict(name='Octane enamel',pbrMetallicRoughness=pbr,normalTexture=pack(tex('Normal')),
    emissiveTexture=pack(tex('Emissive',1024),True),emissiveFactor=[1,1,1])]
doc['buffers']=[dict(byteLength=len(binary))]
js=json.dumps(doc,separators=(',',':')).encode()
js+=b' '*(-len(js)%4)
binary+=b'\0'*(-len(binary)%4)
out=art/'XC-Suit.glb'
with out.open('wb') as file:
    file.write(struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(binary),len(js),b'JSON'))
    file.write(js)
    file.write(struct.pack('<I4s',len(binary),b'BIN\0'))
    file.write(binary)
print(len(joints),'joints',len(L),'UV vertices',out.stat().st_size,'bytes')
if '--clips' in sys.argv:
    from iron_motion import library
    library(art,doc,binary,attr)
