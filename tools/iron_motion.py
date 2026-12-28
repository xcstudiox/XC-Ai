"""Bake local poses to both a complete skin library and standalone glTF animation files."""
from pathlib import Path
from math import sin,cos,pi,acos,atan2
import struct,json
import numpy as np
from iron_rig import DIGITS,Rotation

def smooth(x):
    x=min(1,max(0,x))
    return x*x*(3-2*x)

states=dict(Idle='Ground_Idle',Walk='Ground_Walk_Forward',Run='Ground_Run_Forward',Sprint='Ground_Sprint',
    Flight='Flight_Forward_Fast',Hover='Flight_Hover',Forward='Flight_Forward_Medium',
    Backward='Flight_Backward',Up='Flight_Up',Down='Flight_Down',Bank='Flight_Bank_Left',
    Landing='Flight_Landing_Recovery',Combat='Combat_Block',Brake='Flight_Brake')
combat='Punch_Left Punch_Right Heavy_Punch Kick Block Dodge_Left Dodge_Right Aim Repulsor_Single Repulsor_Double Repulsor_Aerial Chest_Beam Hit Knockback Recovery Landing_Attack'.split()
extra='Sprint_To_Flight Forward_To_Bank Bank_To_Forward Up_To_Hover Down_To_Hover Hover_To_Landing Flight_To_Brake Landing_To_Idle Landing_To_Walk Landing_To_Run Landing_To_Combat'.split()

def pose(name,u):
    if name.startswith('Transition_'):
        a,b=name[11:].split('_To_')
        t=smooth((u-.06)/.88)
        p=pose(states[a],u);q=pose(states[b],u)
        result={k:np.asarray(p.get(k,[0]*3))*(1-t)+np.asarray(q.get(k,[0]*3))*t for k in set(p)|set(q)}
        result['PelvisY'][1]-=.064*sin(pi*u)**2
        return result
    ground=name.startswith('Ground')
    fight=name.startswith('Combat')
    land='Landing' in name and 'Recovery' not in name
    launch='Takeoff' in name
    step='Walk' in name or 'Run' in name or 'Sprint' in name
    dive='Dive' in name
    brake='Brake' in name
    reverse='Backward' in name
    fast='Fast' in name or 'Boost' in name
    fly=0 if ground or fight and 'Aerial' not in name or 'Recovery' in name else 1
    if launch:fly=smooth((u-.25)/.7)
    if land:fly=1-smooth(u/.42)
    # Weight transfer, loading and recoil envelopes.
    beat=lambda c,width: (1-smooth(abs(u-c)/width))
    hit=beat(.45,.29)-.23*beat(.15,.15)+.12*beat(.77,.21)
    heavy='Heavy' in name or 'Superhero' in name or 'Attack' in name
    tuck=.76*smooth(u) if 'Crouch' in name else 0.
    if 'Jump' in name: tuck=.54*beat(.2,.2)+.28*beat(.68,.32)
    if launch:tuck=.48*beat(.23,.23)
    if land:tuck=(.92 if heavy else .46)*beat(.45,.45)
    if 'Recovery' in name:tuck=.55*(1-smooth(u))
    if 'Dodge' in name:tuck=.44*hit
    phase=u*2*pi
    breath=sin(phase)
    stride=step*(1-fly)
    run=float('Run' in name or 'Sprint' in name)
    sprint=float('Sprint' in name)
    lateral=(1 if 'Left' in name else -1 if 'Right' in name else 0) if not fight else 0
    lean='Lean' in name
    bank='Bank' in name or 'Turn' in name
    vertical=(1 if 'Up' in name else -1 if 'Down' in name else 0)
    thrust=(.28 if 'Slow' in name else .97 if fast else .53 if lean else .66) if 'Forward' in name or bank or dive or launch and step or land and step else 0
    if 'Accelerate' in name: thrust=.14+.86*smooth(u)
    if 'Decelerate' in name: thrust=1-.92*smooth(u)
    if 'Aerial' in name:thrust=.48
    arrest=(1.32 if 'Emergency' in name else .8)*beat(.48,.48) if brake else 0
    if brake:thrust=.86*(1-smooth(u/.46))
    boost='Boost' in name
    power=fly*thrust
    verticalJet=vertical*(1 if fast else 0)
    heavyPunch=name=='Combat_Heavy_Punch'
    if heavyPunch:hit=beat(.57,.29)-.41*beat(.25,.25)+.16*beat(.84,.16)
    tilt=power*1.35-.44*reverse*fly+.28*vertical*fly*(-1 if thrust else -.25)+1.56*dive-.69*arrest
    tilt+=.105*boost-.21*verticalJet+.19*(reverse and lean)+.24*hit*heavyPunch
    roll=-lateral*(1.01 if 'Sharp' in name else .65 if bank else .28 if lean else .38)
    yaw=lateral*(.29 if 'Turn' in name else .095)
    strideSide=lateral if not lean else 0
    strideZ=0 if strideSide else (-1 if reverse else 1)
    p={'RootY':[0,0,0]}
    def rot(b,x=0,y=0,z=0):p[b]=[x,y,z]
    height=1.19+(.009+.006*('Breathing' in name)+.024*fly)*breath-.41*tuck-stride*(.071+.035*run+.025*cos(2*phase))
    if 'Jump' in name:height+=.66*beat(.61,.39)
    if 'Fall' in name:height-=.12*u
    if 'Dodge' in name:roll=(1 if 'Right' in name else -1)*.47*hit
    if 'Knockback' in name or '_Hit' in name:tilt=-hit*(.76 if 'Knock' in name else .29)
    # Three-point arrest. Lead boot plants forward, trailing knee comes down,
    # then the support arm unfolds into the load before the torso recovers.
    tripod=beat(.46,.39) if 'Superhero' in name or 'Landing_Attack' in name else 0
    height-=.246*tripod
    rot('PelvisY',-.038*stride*breath-.065*tripod,height+.064*tripod,.092*tripod)
    rot('Pelvis',tilt+.075*tuck,yaw*fly+.22*hit*heavyPunch+.105*stride*strideZ*cos(phase),roll*(fly if not fight else 1)*.9-.042*stride*breath)
    rot('Spine',.035+.14*run*stride+.13*sprint+.34*tuck-.067*power,-.19*stride*strideZ*cos(phase)+.34*hit*heavyPunch,roll*(.55 if lean else .18))
    rot('Abdomen',-.09*tuck-.035*run)
    rot('Chest',.015*breath-.04*fly+.07*tuck-.15*arrest,-.09*stride*strideZ*cos(phase)+.28*hit*('Punch' in name)*(-1 if 'Left' in name else 1),.031*stride*breath)
    rot('Neck',-.36*tilt-.11*tuck,.16*lateral*fly,-.14*roll)
    rot('Helmet',-.38*tilt-.09*tuck-.1*stride*run+.021*breath,.08*lateral+.034*cos(phase),-.22*roll)
    rot('AirBrake',-.32*arrest-.09*abs(roll)*fly)
    rot('Faceplate',-1.05*sin(pi*u)**2 if 'Helmet' in name else 0)
    # Rotate at the hips and counter-rotate both thighs. This lets the planted
    # glove approach the floor without disturbing the forward ankle solve.
    fold=.875*tripod
    p['Pelvis'][0]+=fold
    p['Spine'][0]+=.26*tripod
    p['Spine'][2]+=.12*tripod
    p['Chest'][0]+=.10*tripod
    p['Chest'][1]+=.21*tripod
    p['Neck'][0]-=.41*tripod
    p['Helmet'][0]-=.60*tripod
    for side,s in [('L',1),('R',-1)]:
        def limb(b,*angles):rot(b+side,*angles)
        a=(u+(.5 if s<0 else 0))%1
        stance=.54-.15*run-.05*sprint
        swing=max(0,(a-stance)/(1-stance))
        lift=sin(swing*pi)**2
        stepPos=(.5-a/stance if a<stance else smooth(swing)-.5)*stance*(1.52+.68*run+.35*sprint)*stride
        down=height-.13-stride*lift*(.18+.18*run)
        reach=stepPos*strideZ-.03+(.47 if s>0 else -.44)*tripod
        out=stepPos*strideSide
        bend=acos(max(-1,min(1,(down*down+reach*reach+out*out-.516**2-.552**2)/(2*.516*.552))))
        hip=-atan2(reach,down)-atan2(.552*sin(bend),.516+.552*cos(bend))-.052
        knee=bend-.035
        ankle=-hip-knee+.28*lift*stride
        spread=atan2(out,down)
        kick=float('Kick' in name and s==-1)*hit
        stagger=s*(.065+.07*sin(phase+.35))*(1-power)
        if 'Fall' in name: hip=-.42+s*.23;knee=.75+s*.29
        hip=hip*(1-fly)+fly*(-.24+.2*power+stagger-.37*arrest+.18*s*roll+ .13*vertical+.08*verticalJet-.068*boost)-1.28*kick
        knee=knee*(1-fly)+fly*(.39-.29*power-stagger+.59*arrest+.16*s*roll)+.37*kick
        if s<0 and tripod:
            hip=hip*(1-tripod)-.205*tripod
            knee=knee*(1-tripod)+2.05*tripod
            ankle=ankle*(1-tripod)-.96*tripod
        limb('Hip',hip-fold,.046*s,spread+.06*s*fly-.15*roll*fly+.21*tuck*s)
        limb('Knee',knee)
        limb('Boot',ankle*(1-fly)+fly*(.12+.3*power+.08*vertical-.21*arrest),0,-spread)
        limb('KneeGuard',-.36*knee)
        limb('HipGuard',-.23*hip)
        limb('AnkleGuard',-.23*ankle*(1-fly))
        limb('Toe',-.21*lift*stride+.08*power)
        limb('Heel',.09*stride*lift)
        limb('Fin',-.25*arrest,0,s*(.16*power+.46*arrest+.29*abs(roll)*fly+.15*boost+.19*abs(verticalJet)))
        aim=('Aim' in name or 'Repulsor' in name or 'Punch' in name) and (('Left' in name)==(s>0) or 'Double' in name)
        attack=(smooth(u) if 'Aim' in name or 'Block' in name else hit) if aim or 'Block' in name else 0
        if 'Chest_Beam' in name:attack=-.3*hit
        swingArm=s*stride*strideZ*(.41+.36*run+.23*sprint)*cos(phase-.23)
        elbow=-.16-.86*run*stride-.08*breath-.18*tuck-.14*arrest
        shoulder=.14+.41*run*stride+swingArm+.22*fly+.23*arrest+.17*roll*s
        shoulder-=attack*(1.55 if 'Block' in name else 1.74)
        elbow+=(-.91 if 'Block' in name else .12)*attack
        abduction=s*(.016+.19*fly-.18*power+.24*tuck+.13*abs(verticalJet)-.042*boost+.17*arrest+.045*breath)+.27*roll
        if 'Fall' in name:abduction+=s*.88
        if tripod:
            shoulder=shoulder*(1-tripod)+(-1.78 if s<0 else .21)*tripod
            elbow=elbow*(1-tripod)+(-.045 if s<0 else -.47)*tripod
            abduction=abduction*(1-tripod)+(-.06 if s<0 else .46)*tripod
        if 'Punch' in name:
            # Retract the opposite guard, close the striking fist ahead of impact.
            if not aim:elbow-=.92*max(0,hit)
            else:abduction-=.21*s*max(0,hit)
        limb('Clavicle',-.09*attack,-.07*s*attack,s*.04*fly)
        limb('Shoulder',shoulder,-.06*s,abduction)
        limb('Pauldron',-.37*shoulder,0,-.41*abduction)
        limb('Elbow',elbow)
        limb('ElbowGuard',-.29*elbow)
        limb('Twist',0,s*(.08*power+.14*attack))
        limb('Forearm',0,s*(.16*power+.28*attack),.019*s*breath)
        limb('Wrist',-.19*fly-.34*arrest,0,s*(.98*fly+.9*attack*('Punch' not in name)-.09))
        if s<0:p['WristR'][2]-=1.32*tripod
        limb('Cuff',.065*fly)
        for j,d in enumerate(DIGITS):
            curl=.23+.04*sin(phase+j*.28)+.35*run*stride-.15*fly+.72*attack*('Punch' in name or 'Block' in name)
            if 'Punch' in name:
                curl=max(curl,1.29*beat(.54 if heavyPunch else .41,.42))
            if s<0:curl*=1-tripod
            for m in range(1,4):
                limb(d+str(m),(.07*(j-1.5) if m==1 else 0)*fly,0,-s*curl*(.44 if d=='Thumb' else 1 if m==2 else .74))
    return p

def save(path,doc,buf):
    doc['buffers']=[dict(byteLength=len(buf))]
    js=json.dumps(doc,separators=(',',':')).encode()
    js+=b' '*(-len(js)%4)
    buf+=b'\0'*(-len(buf)%4)
    with path.open('wb') as f:
        f.write(struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(buf),len(js),b'JSON'))
        f.write(js);f.write(struct.pack('<I4s',len(buf),b'BIN\0'));f.write(buf)

def support_solver(doc,buf):
    """Cache the contact hulls of rigid armor in bone space, including glove tips."""
    from scipy.spatial import ConvexHull
    def array(index,dtype,width):
        a=doc['accessors'][index];v=doc['bufferViews'][a['bufferView']]
        return np.frombuffer(buf,dtype=dtype,count=a['count']*width,offset=v['byteOffset']).reshape(-1,width).copy()
    skin=doc['skins'][0]
    a=doc['meshes'][0]['primitives'][0]['attributes']
    pts=array(a['POSITION'],'<f4',3)
    idx=array(a['JOINTS_0'],'u1',4)
    weights=array(a['WEIGHTS_0'],'<f4',4)
    bind=array(skin['inverseBindMatrices'],'<f4',16)
    order=[]
    def visit(i,parent):
        bone=doc['nodes'][i]
        name=bone['name']
        hull=None
        if name.startswith(('Toe','Boot','Heel','Wrist','KneeGuard',*DIGITS)):
            v=pts[(idx[:,0]==i)&(weights[:,0]>.999)]
            if len(v)>4:hull=(v[ConvexHull(v).vertices]+bind[i,12:15]).astype(float)
        order.append((i,parent,name,np.asarray(bone['translation']),hull))
        for j in bone.get('children',[]):visit(j,i)
    visit(skin['skeleton'],None)
    def solve(name,samples,times):
        if name.startswith('Flight_') and not ('Landing' in name or 'Takeoff' in name):return
        if name in ('Ground_Fall','Combat_Repulsor_Aerial','Combat_Knockback'):return
        if name.startswith('Transition_') and not any(k in name for k in ('Idle','Landing','Walk','Sprint','Run')):return
        world={};floor=np.full(len(samples),np.inf)
        for i,parent,b,offset,hull in order:
            local=Rotation.from_euler('XYZ',[p.get(b,[0,0,0]) for p in samples]).as_matrix()
            translation=np.array([p.get(b+'Y',offset) for p in samples])
            if parent is not None:
                basis,loc=world[parent]
                translation=loc+np.einsum('nij,nj->ni',basis,translation)
                local=basis@local
            world[i]=local,translation
            if hull is not None:
                floor=np.minimum(floor,(local[:,1]@hull.T).min(axis=1)+translation[:,1])
        for p,u,y in zip(samples,times,floor):
            # Move the whole pose equally. Preserve positive airborne clearance
            # on jumps and the intentional flight phase of a transition.
            rise=0
            if 'Takeoff' in name:rise=.28*smooth((u-.29)/.71)
            if 'Landing' in name and 'Recovery' not in name and not name.startswith('Transition'):
                rise=.33*(1-smooth(u/.43))
            p['PelvisY'][1]+=max(0.,.003+rise-y)
    return solve

def library(art,doc,buf,attr):
    settle=support_solver(doc,buf)
    dest=art/'Clips';dest.mkdir(exist_ok=True)
    names=json.loads(Path('tools/iron-actions.json').read_text())
    names+=['Transition_'+n for n in extra]+['Combat_'+n for n in combat]+['Armor_Helmet']
    names += [n+'_Root' for n in names if n.startswith(('Ground_Walk','Ground_Run','Ground_Sprint')) and 'Lean' not in n]
    doc['animations']=[]
    joints={n['name']:i for i,n in enumerate(doc['nodes'])}
    root=doc['skins'][0]['skeleton']
    manifest={}
    for n in names:
        name=n.removesuffix('_Root')
        frames=40 if '_Run' in name else 32 if 'Sprint' in name else 64 if 'Walk' in name else 144 if 'Idle' in name or 'Hover' in name else 42 if 'Transition' in name else 54 if 'Combat' in name else 80
        loop=not any(k in name for k in ('Takeoff','Landing','Transition','Combat','Jump','Fall','Crouch','Brake','Accelerate','Decelerate','Armor'))
        count=frames+1 if 'Landing' in name or 'Takeoff' in name else max(17,frames//3+1)
        times=np.linspace(0,1,count)
        samples=[pose(name,u) for u in times]
        settle(name,samples,times)
        if n.endswith('_Root'):
            length=1.52 if 'Walk' in name else 2.55 if 'Sprint' in name else 2.2
            for u,p in zip(times,samples):
                p['RootY']=[length*u*v for v in ([1,0,0] if 'Left' in name else [-1,0,0] if 'Right' in name else [0,0,-1] if 'Backward' in name else [0,0,1])]
        start=len(buf);av=len(doc['accessors']);bv=len(doc['bufferViews'])
        t=attr(times*frames/60,'SCALAR',bounds=True)
        sam=[];channels=[]
        for key in samples[0]:
            values=np.array([s[key] for s in samples])
            # Key neutral channels too so scrubbing across Actions cannot retain another pose.
            trans=key.endswith('Y')
            if not trans:
                values=Rotation.from_euler('XYZ',values).as_quat()
                for i in range(1,len(values)):
                    if values[i]@values[i-1]<0:values[i]*=-1
            if loop and key!='RootY':assert np.allclose(values[0],values[-1]),(n,key)
            channels.append(dict(sampler=len(sam),target=dict(node=joints[key[:-1] if trans else key],path='translation' if trans else 'rotation')))
            sam.append(dict(input=t,output=attr(values,'VEC3' if trans else 'VEC4')))
        manifest[n]=dict(frames=frames,loop=loop,tracks=len(sam))
        motion=dict(name=n,channels=channels,samplers=sam,extras=manifest[n])
        doc['animations'].append(motion)
        clip=dict(asset=doc['asset'],nodes=doc['nodes'][:-1],scene=0,scenes=[dict(nodes=[root])],
            animations=[dict(motion,samplers=[dict(input=s['input']-av,output=s['output']-av) for s in sam])],
            accessors=[dict(a,bufferView=a['bufferView']-bv) for a in doc['accessors'][av:]],
            bufferViews=[dict(v,byteOffset=v['byteOffset']-start) for v in doc['bufferViews'][bv:]])
        save(dest/(n+'.glb'),clip,buf[start:])
    save(art/'XC-Animated.glb',doc,buf)
    (art/'actions.json').write_text(json.dumps(manifest,indent=2))
    print(len(names),'animations',sum(m['tracks'] for m in manifest.values()),'tracks')
