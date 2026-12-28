"""Octane-specific authoring. Dimensions in mm, +Z forward, +X suit left."""
import numpy as np
from scipy.spatial.transform import Rotation

DIGITS={'Index':(495,1166,93,44),'Middle':(503,1160,50,50),
        'Ring':(493,1165,10,47),'Little':(471,1177,-26,37),'Thumb':(463,1235,110,30)}
def extend(joints,components,V,ids,w):
    # The OBJ has asymmetric seams. Classify finger shells spatially, not by mirror ID.
    ref={name:i for i,(name,*_) in enumerate(joints)}
    normals={}
    def add(name,parent,x,y,z,shells=(),axis=None):
        bone=len(joints)
        ref[name]=bone
        joints.append((name,ref.get(parent),np.array([x,y,z])*.001))
        if axis:
            a=np.asarray(axis)/np.linalg.norm(axis)
            # Rotate local +Z onto the exhaust vector, including the rear-facing pair.
            normals[bone]=Rotation.align_vectors([a],[[0,0,1]])[0].as_matrix()
        for i in shells: bind(components[i],bone)
    def bind(part,bone):
        ids[part]=0;w[part]=0;ids[part,0]=bone;w[part,0]=1
    add('Root',None,0,0,0)
    joints[0]=('Pelvis',ref['Root'],joints[0][2])
    add('Abdomen','Spine',0,1490,82,[265,299,324,328,330])
    add('Faceplate','Helmet',0,2255,79,[2,3,20,21,22,23,24])
    add('AirBrake','Chest',0,1930,-223,[279,280,281])
    add('chest_reactor','Chest',0,1816,237,axis=(0,0,1))
    for s,k in [('L',1),('R',-1)]:
        left=k>0
        add('Pauldron'+s,'Shoulder'+s,236*k,1902,-7,[77,78,79] if left else [50,51,52])
        add('ElbowGuard'+s,'Elbow'+s,351*k,1535,-105,[48] if left else [53])
        add('HipGuard'+s,'Hip'+s,131*k,1224,120,[192] if left else [203])
        add('KneeGuard'+s,'Knee'+s,165*k,673,1,[214] if left else [215])
        add('AnkleGuard'+s,'Boot'+s,195*k,120,59,[191] if left else [207])
        add('Toe'+s,'Boot'+s,211*k,42,58,range(184,191) if left else range(193,200))
        add('Heel'+s,'Boot'+s,181*k,39,-75,[182,183] if left else [201,202])
        add('Fin'+s,'Chest',119*k,1963,-194,[332] if left else [331])
        add('Cuff'+s,'Forearm'+s,460*k,1283,38)
        add('Twist'+s,'Elbow'+s,388*k,1420,-15)
        for i,p in enumerate(components):
            x,y,z=V[p].mean(0)
            if x*k<350: continue
            if 1240<y<1310 and len(p)<320 and x*k>465: bind(p,ref['Cuff'+s])
            if i in (47,54):
                zone=p[(V[p,1]>1350)&(V[p,1]<1510)]
                blend=1-abs(V[zone,1]-1430)/80
                ids[zone,2]=ref['Twist'+s]
                w[zone,:2]*=1-blend[:,None]
                w[zone,2]=blend
        for d,(x,y,z,gap) in DIGITS.items():
            parent='Wrist'+s
            for j in range(3):
                name=d+str(j+1)+s
                add(name,parent,k*(x-(j*19 if d=='Thumb' else 0)),y-j*gap,z+(j*14 if d=='Thumb' else 0))
                parent=name
        for i,p in enumerate(components):
            x,y,z=V[p].mean(0)
            if x*k<390 or y>=1170 and i not in (59,71,125,88,159,142): continue
            if z>115 and y>1165: d='Thumb'
            elif y>1150 and len(p)<100 or y>1167: continue
            else:d='Index' if z>74 else 'Middle' if z>30 else 'Ring' if z>-10 else 'Little'
            _,top,_,gap=DIGITS[d]
            # Independent distal plates, two articulated sections on the long sheaths.
            for j,mask in enumerate(((top-V[p,1])<gap,((top-V[p,1])>=gap)&((top-V[p,1])<2*gap),(top-V[p,1])>=2*gap)):
                if len(p)==164:
                    bind(p,ref[d+'3'+s]);break
                bind(p[mask],ref[d+str(j+1)+s])
        add('repulsor_hand.'+s,'Wrist'+s,438.888 if left else -439.70,1194.518 if left else 1194.81,39.62 if left else 39.8,axis=(-.940344*k,-.337241,-.04492))
        add('thruster_foot.'+s,'Boot'+s,192*k,6,-39,axis=(0,-1,0))
        add('thruster_back.'+s,'Fin'+s,127*k,1950,-224,axis=(0,-.18,-1))
        add('helmet_eye.'+s,'Faceplate',45*k,2151,151,axis=(k*.26,0,1))
    assert np.allclose(w.sum(axis=1),1)
    print("Unweighted helpers:",[joints[i][0] for i,x in enumerate(np.bincount(ids.ravel(),weights=w.ravel(),minlength=len(joints))) if not x])
    return ref['Root'],normals
