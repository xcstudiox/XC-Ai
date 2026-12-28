"""Author the editor and clean FBX in separate background Blender runs."""
import bpy,sys,json,math
from pathlib import Path
from mathutils import Matrix,Vector
base=Path('release/IronRig').resolve()
names=json.loads((base/'actions.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.fps=60
scene.render.fps_base=1
bpy.ops.import_scene.gltf(filepath=str(base/'XC-Animated.glb'),disable_bone_shape=True,bone_heuristic='BLENDER',merge_vertices=True)
rig=next(o for o in scene.objects if o.type=='ARMATURE')
mesh=next(o for o in scene.objects if o.type=='MESH')
bpy.context.view_layer.objects.active=rig
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
rig.name='XC | Motion'
rig.data.name='XC | Skeleton'
mesh.name='XC | Octane'
print('Imported',len(rig.data.bones),'bones',len(bpy.data.actions),'clips',list(bpy.data.actions.keys())[:3],flush=True)
for a in bpy.data.actions:
    a.use_fake_user=True
    if a.name not in names:
        a.name=next(n for n in sorted(names,key=len,reverse=True) if a.name.startswith(n))
    a.use_cyclic=names[a.name]['loop']
assert set(bpy.data.actions.keys())==set(names)
rig.animation_data_clear()
rig.animation_data_create()
for b in rig.pose.bones:b.matrix_basis=Matrix.Identity(4)
if 'fbx' in sys.argv:
    bpy.ops.export_scene.fbx(filepath=str(base/'XC-Deform.fbx'),object_types={'MESH','ARMATURE'},add_leaf_bones=False,
        bake_anim_use_all_actions=True,bake_anim_use_nla_strips=False,bake_anim_step=1,bake_anim_simplify_factor=.24,
        path_mode='COPY',embed_textures=True,axis_forward='-Z',axis_up='Y')
    print('FBX exported',flush=True)
    sys.exit()

groups='01_CHARACTER_MESH 02_DEFORMATION_RIG 03_ANIMATION_CONTROLS 04_MECHANICAL_ARMOR 05_GROUND_LOCOMOTION 06_FLIGHT_ANIMATIONS 07_FLIGHT_TRANSITIONS 08_COMBAT_ANIMATIONS 09_VFX_ATTACHMENTS 10_POSE_LIBRARY 11_EXPORT_CHARACTER 12_TEST_ENVIRONMENT 13_ORIGINAL_BACKUP'.split()
cols=[None]
for name in groups:
    col=bpy.data.collections.new(name);scene.collection.children.link(col);cols.append(col)
def place(o,i):
    for c in list(o.users_collection):c.objects.unlink(o)
    cols[i].objects.link(o)
place(rig,2);place(mesh,1)
# Preserve a control-free, bound rest copy and an unmodified geometry reference.
clean=rig.copy();clean.data=rig.data.copy();clean.name='Export | XC';cols[11].objects.link(clean)
bound=mesh.copy();bound.name='Export | Suit';cols[11].objects.link(bound);bound.parent=clean
for m in bound.modifiers:
    if m.type=='ARMATURE':m.object=clean
backup=mesh.copy();backup.data=mesh.data.copy();backup.parent=None;backup.modifiers.clear()
backup.name='Reference | Octane bind mesh';cols[13].objects.link(backup)
for i in (11,13):cols[i].hide_viewport=True;cols[i].hide_render=True
for i,prefix in [(5,'Ground'),(6,'Flight'),(7,'Transition'),(8,'Combat')]:
    cols[i]['Actions']='\n'.join(n for n in names if n.startswith(prefix))
for a in list(bpy.data.actions):
    a.asset_mark()
    a.asset_data.tags.new(a.name.split('_')[0])
    a.asset_data.description=('Cycle' if names[a.name]['loop'] else 'One shot')+' • 60 fps • '+a.name.replace('_',' ')
for name in ['Ground_Idle','Ground_Run_Forward','Flight_Hover','Flight_Forward_Fast','Flight_Backward','Flight_Bank_Left','Flight_Up','Flight_Down','Flight_Brake','Combat_Punch_Right','Flight_Landing_Heavy']:
    a=bpy.data.actions[name].copy();a.name='Pose | '+name
    for bag in a.layers[0].strips[0].channelbags:
        for fc in bag.fcurves:
            value=fc.evaluate(names[name]['frames']*.435)
            fc.keyframe_points.clear();fc.keyframe_points.insert(1,value)
    a.use_fake_user=True
    if not a.asset_data:a.asset_mark()
    a.asset_data.tags.new('Pose')
cols[10]['Assets']='\n'.join(a.name for a in bpy.data.actions if a.name.startswith('Pose'))
rig.show_in_front=True;rig.data.display_type='STICK'
def widget(label,n,r,h=0):
    data=bpy.data.meshes.new(label)
    data.from_pydata([(r*math.cos(j*math.tau/n),h,r*math.sin(j*math.tau/n)) for j in range(n)],[(j,(j+1)%n) for j in range(n)],[])
    o=bpy.data.objects.new('WGT '+label,data);cols[3].objects.link(o)
    o.hide_render=True;o.hide_set(True)
    return o
ring=widget('Disc',32,.27);handle=widget('Effector',6,.13);diamond=widget('Pole',4,.09)
bones=rig.data.bones
base_bones=list(bones.keys())
bpy.ops.object.mode_set(mode='EDIT')
eb=rig.data.edit_bones
def helper(label,pt,tail=None,parent=None):
    b=eb.new(label);b.use_deform=False;b.head=pt;b.tail=tail if tail is not None else pt+Vector((0,0,.12))
    if parent:b.parent=eb[parent]
    return b
def aligned(label,target,parent):
    src=eb[target]
    b=helper(label,src.head,src.tail,parent)
    b.roll=src.roll
    return b
ctrl={'Master':'Root','COG':'Pelvis','Body':'Spine','Thorax':'Chest','Look':'Helmet'}
for c,t in ctrl.items():
    b=aligned(c,t,None if c=='Master' else 'Master')
eb['Root'].parent=eb['Master']
chains={}
for l,parts in [('Arm',['Shoulder','Elbow','Wrist']),('Leg',['Hip','Knee','Boot'])]:
    for s in 'LR':
        key=l+s
        x,y,z=[n+s for n in parts]
        a,b,c=[eb[k].head.copy() for k in [x,y,z]]
        axis=(c-a).normalized();bend=(b-a-axis*(b-a).dot(axis)).normalized()
        t=helper('Solve1'+key,a,b,eb[x].parent.name);t.align_roll(bend)
        u=helper('Solve2'+key,b,c,t.name);u.use_connect=True
        aligned('Result1'+key,x,t.name);aligned('Result2'+key,y,u.name)
        aligned('IK'+key,z,'Master')
        helper('Pole'+key,b+bend*.65,parent='Master')
        chains[key]=(x,y,z)
# Animator sliders add rotations after the clip, leaving baked channels intact.
channels={'Body Orientation':('Body',1,1),'Chest Rotation':('Thorax',1,.6),'Head Stabilization':('Look',0,-.6),
    'Helmet Open':('Faceplate',0,-1.05),'Armor Articulation':('Abdomen',0,-.19),
    'Flight Mode':('Pelvis',0,1.12),'Flight Speed':('Spine',0,.19),'Forward Lean':('Chest',0,.34),
    'Backward Lean':('Chest',0,-.34),'Side Lean':('Spine',2,.4),'Flight Pitch':('Pelvis',0,1.5),
    'Flight Yaw':('Pelvis',1,1.57),'Flight Roll':('Pelvis',2,3.14),'Banking Strength':('Chest',2,.58),
    'Vertical Flight':('Neck',0,-.47),'Hover Stabilization':('Spine',0,-.12),'Flight Brake':('AirBrake',0,-.55)}
effects=[(k,*v) for k,v in channels.items()]
for s,k in [('L',1),('R',-1)]:
    effects += [('Stabilizer Deployment','Fin'+s,2,k*.6),('Foot Roll','Boot'+s,0,.55),('Heel Lift','Heel'+s,0,.32),
                ('Toe Rotation','Toe'+s,0,-.65),('Repulsor Pose','Wrist'+s,2,k*1.12)]
    for j,d in enumerate(['Index','Middle','Ring','Little','Thumb']):
        for i in range(1,4):
            b=d+str(i)+s
            for prop,m in [('Finger Curl',.68),('Fist',.94),('Grip',.36+.12*j)]:
                effects.append((prop,b,2,-k*m*(.4 if j==4 else 1)))
            if i==1:effects.append(('Finger Spread',b,0,(j-1.5)*.14))
targets={}
for prop,b,axis,factor in effects:
    if b not in targets:
        targets[b]='Offset_'+b
        aligned(targets[b],b,None)
bpy.ops.object.mode_set(mode='POSE')
pb=rig.pose.bones
def prop(name,signed=False):
    if name not in rig:
        rig[name]=0.;rig.id_properties_ui(name).update(min=-1. if signed else 0.,max=1.)
def drive(f,terms):
    driver=f.driver;driver.type='SCRIPTED'
    expr=[]
    for i,(key,factor) in enumerate(terms):
        v=driver.variables.new();v.name='v'+str(i);v.type='SINGLE_PROP'
        v.targets[0].id=rig;v.targets[0].data_path='["'+key+'"]'
        expr.append(v.name+'*'+str(factor))
    driver.expression='+'.join(expr)
def copy(b,target,local=False,mode='COPY_ROTATION'):
    c=pb[b].constraints.new(mode);c.target=rig;c.subtarget=target
    if local:
        c.target_space=c.owner_space='LOCAL'
        if mode=='COPY_ROTATION':c.mix_mode='AFTER'
    return c
for c,t in ctrl.items():
    if c!='Master':copy(t,c,True)
copy('Pelvis','COG',True,'COPY_LOCATION').use_offset=True
for b,h in targets.items():
    pb[h].rotation_mode='XYZ'
    for ax in range(3):
        terms=[(p,f) for p,t,j,f in effects if t==b and ax==j]
        if terms:
            for k,_ in terms:prop(k,k.startswith('Flight ') or k in ['Side Lean','Body Orientation','Chest Rotation','Foot Roll','Toe Rotation'])
            drive(pb[h].driver_add('rotation_euler',ax),terms)
    copy(b,h,True)
prop('Thruster Intensity')
for b in pb:
    if b.name.startswith(('thruster','repulsor')):
        b['Power']=0.
        drive(b.driver_add('["Power"]'),[('Thruster Intensity',1)])
for key,(x,y,z) in chains.items():
    prop(key+' IK')
    c=pb['Solve2'+key].constraints.new('IK')
    c.target=c.pole_target=rig;c.subtarget='IK'+key;c.pole_subtarget='Pole'+key
    c.pole_angle=math.pi/2;c.chain_count=2;c.use_stretch=False
    # Solver treats elbow to wrist as one segment. Suppress the intermediate
    # twist channel in IK space so it cannot displace the wrist a second time.
    if key.startswith('Arm'):
        lock=pb['Forearm'+key[-1]].constraints.new('LIMIT_ROTATION')
        lock.owner_space='LOCAL'
        lock.use_limit_x=lock.use_limit_y=lock.use_limit_z=True
        drive(lock.driver_add('influence'),[(key+' IK',1)])
    for b,src in [(x,'Result1'),(y,'Result2'),(z,'IK')]:
        constraint=copy(b,src+key)
        drive(constraint.driver_add('influence'),[(key+' IK',1)])
for col in list(rig.data.collections):rig.data.collections.remove(col)
for label,palette in [('Controls',4),('Deform',3),('Armor',9),('VFX',5),('Mechanism',2)]:
    col=rig.data.collections.new(label)
    col.is_visible=label in ('Controls','Deform')
    for b in pb:
        n=b.name
        category='Controls' if n in ctrl or n.startswith(('IK','Pole')) else 'Mechanism' if n not in base_bones else 'VFX' if n[0].islower() else 'Armor' if n.startswith(('Fin','Cuff','Faceplate','AirBrake','Pauldron','Abdomen')) or 'Guard' in n else 'Deform'
        if category!=label:continue
        col.assign(b.bone);b.bone.color.palette='THEME%02d'%palette;b.lock_scale=(True,)*3
        if label=='Controls':
            b.custom_shape=ring if n in ctrl else diamond if n.startswith('Pole') else handle
            b.use_custom_shape_bone_size=False
            if n=='Master':b.custom_shape_scale_xyz=(2.2,)*3
        if label in ('Armor','VFX'):cols[4 if label=='Armor' else 9]['Bone '+n]=n
        if label=='Mechanism':b.bone.hide_select=True
bpy.ops.object.mode_set(mode='OBJECT')
snapfile=bpy.data.texts.load(str(Path('tools/iron-snap.py').resolve()));snapfile.use_module=False
scope={'__name__':'xc_snap'};exec(snapfile.as_string(),scope)
bpy.context.view_layer.update()
for key in chains:
    err=scope['snap'](rig,key.startswith('Arm'),key[-1],True)
    print('IK endpoint',key,err,flush=True)
    scope['snap'](rig,key.startswith('Arm'),key[-1],False)
for b in pb:
    if b.name in base_bones:b.matrix_basis=Matrix.Identity(4)
rig.animation_data.action=bpy.data.actions['Flight_Hover']
rig.animation_data.action_slot=rig.animation_data.action.slots[0]
scene.frame_start=1;scene.frame_end=144;scene.frame_set(1)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=20,y_subdivisions=20,size=8,location=(0,0,-.01))
floor=bpy.context.object;floor.name='Test | Foot contact grid';floor.display_type='WIRE';floor.hide_render=True;place(floor,12)
bpy.ops.object.select_all(action='DESELECT');bpy.context.view_layer.objects.active=rig;rig.select_set(True)
for a in bpy.context.screen.areas:
    if a.type=='VIEW_3D':
        v=a.spaces.active
        v.region_3d.view_distance=4;v.region_3d.view_location=(0,0,1.16)
        v.shading.color_type='TEXTURE'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(base/'XC-Animator.blend'),compress=True)
