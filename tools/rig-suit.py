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
joint('Chest',0,0,1415,0)
joint('Helmet',1,0,2025,10)
for sign,side in [(-1,'R'),(1,'L')]:
    j=len(joints)
    joint('Shoulder'+side,1,sign*283,1845,-10)
    joint('Elbow'+side,j,sign*360,1520,-40)
    joint('Wrist'+side,j+1,sign*460,1180,58)
    joint('Hip'+side,0,sign*138,1188,29)
    joint('Knee'+side,j+3,sign*166,673,0)
    joint('Boot'+side,j+4,sign*192,121,-50)
ids=np.zeros((len(V),4),dtype='u1')
weights=np.zeros((len(V),4),dtype='f4')
def smooth(v,c,w):
    u=np.clip((v-c)/w*.5+.5,0,1)
    return u*u*(3-2*u)
for part in components:
    pts=V[part]
    x,y,z=pts.mean(0)
    h=pts[:,1] if np.ptp(pts[:,1])>210 else y
    side=3 if x<0 else 9
    if abs(x)>245 and y>920:
        chain=[side,side+1,side+2]
        a,b=smooth(h,1530,83),smooth(h,1185,48)
    elif y<1195 and abs(x)>45:
        chain=[side+3,side+4,side+5]
        a,b=smooth(h,660,88),smooth(h,117,48)
    else:
        chain=[2,1,0]
        a,b=smooth(h,2045,49),smooth(h,1410,105)
    ids[part,:3]=chain
    weights[part,0]=a
    weights[part,1]=b-a
    weights[part,2]=1-b
assert np.allclose(weights.sum(axis=1),1) and weights.min()>=0
assert np.all(np.bincount(ids.ravel(),weights=weights.ravel())>1)
doc=dict(asset={'version':'2.0','generator':'XC Octane suit rig'},scene=0,scenes=[dict(nodes=[0,len(joints)])],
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
    if bounds: meta.update(min=a.min(0).tolist(),max=a.max(0).tolist())
    doc['accessors'].append(meta)
    return len(doc['accessors'])-1
matrices=[]
for i,(name,parent,origin) in enumerate(joints):
    node=dict(name=name,translation=(origin if parent is None else origin-joints[parent][2]).tolist())
    if parent is not None: doc['nodes'][parent].setdefault('children',[]).append(i)
    doc['nodes'].append(node)
    matrix=np.eye(4)
    matrix[3,:3]=-origin
    matrices.append(matrix)
doc['skins']=[dict(name='Flight rig',joints=list(range(len(joints))),skeleton=0,inverseBindMatrices=attr(matrices,'MAT4'))]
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
metal=Image.merge('RGB',(Image.new('L',(1024,1024),255),tex('Roughness',1024).getchannel(0),tex('Metallic',1024).getchannel(0)))
pbr=dict(baseColorTexture=pack(tex('BaseColor')),metallicRoughnessTexture=pack(metal),metallicFactor=.86)
doc['materials']=[dict(name='Octane enamel',pbrMetallicRoughness=pbr,normalTexture=pack(tex('Normal')),
    emissiveTexture=pack(tex('Emissive',1024),True),emissiveFactor=[1,1,1])]
doc['buffers']=[dict(byteLength=len(binary))]
js=json.dumps(doc,separators=(',',':')).encode()
js+=b' '*(-len(js)%4)
binary+=b'\0'*(-len(binary)%4)
out=Path('www/assets/Octane.glb')
with out.open('wb') as file:
    file.write(struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(binary),len(js),b'JSON'))
    file.write(js)
    file.write(struct.pack('<I4s',len(binary),b'BIN\0'))
    file.write(binary)
print(len(joints),'joints',len(L),'UV vertices',out.stat().st_size,'bytes')
