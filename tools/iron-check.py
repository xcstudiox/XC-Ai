"""Run headless with Blender 5.3 after building XC-Animator.blend and XC-Deform.fbx."""
import bpy,json,sys,math
from pathlib import Path
p=Path('release/IronRig').resolve()
manifest=json.loads((p/'actions.json').read_text())
if 'fbx' in sys.argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(p/'XC-Deform.fbx'),use_anim=True)
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    print('FBX',len(arm.data.bones),'bones',len(bpy.data.actions),'actions',len(bpy.data.images),'images')
    assert len(bpy.data.actions)==len(manifest)
    assert len(arm.data.bones)==84
    varied=[]
    for action in bpy.data.actions:
        for curve in action.layers[0].strips[0].channelbags[0].fcurves:
            if not curve.data_path.startswith('pose.bones'):continue
            keys=curve.keyframe_points
            if len(keys)>1 and any(abs(k.co.y-keys[0].co.y)>.0001 for k in keys):
                varied.append(action.name)
                break
    print('Takes with moving pose channels',len(varied),flush=True)
    assert len(varied)==len(manifest)
    sys.exit()
bpy.ops.wm.open_mainfile(filepath=str(p/'XC-Animator.blend'))
rig=bpy.data.objects['XC | Motion'];scene=bpy.context.scene
mesh=bpy.data.objects['XC | Octane']
assert all(abs(sum(g.weight for g in v.groups)-1)<.001 for v in mesh.data.vertices)
assert len(rig.data.bones)>84 and len(bpy.data.objects['Export | XC'].data.bones)==84
assert scene.render.fps==60
imgs=[im.name for im in bpy.data.images if im.packed_file]
print('Packed textures',imgs,flush=True)
errors={}
for name,meta in manifest.items():
    a=bpy.data.actions[name]
    rig.animation_data.action=a
    rig.animation_data.action_slot=a.slots[0]
    assert len(a.layers[0].strips[0].channelbags[0].fcurves)>6
    first=None;different=False
    for t in (1,.21*meta['frames'],.52*meta['frames'],.76*meta['frames'],meta['frames']):
        scene.frame_set(round(t))
        sample=tuple(x for b in rig.pose.bones if b.name in bpy.data.objects["Export | XC"].pose.bones for r in b.matrix for x in r)
        assert all(math.isfinite(x) and abs(x)<6 for x in sample),name
        if not first:first=sample
        if first!=sample:different=True
    assert different,name
print('Validated',len(manifest),'moving actions',flush=True)
env={'__name__':'check'}
exec(bpy.data.texts['iron-snap.py'].as_string(),env)
for name in ('Ground_Run_Forward','Flight_Bank_Right','Combat_Punch_Left','Flight_Hover'):
    rig.animation_data.action=bpy.data.actions[name];rig.animation_data.action_slot=bpy.data.actions[name].slots[0];scene.frame_set(15)
    for key in ('ArmL','ArmR','LegL','LegR'):
        errors[name+' '+key]=round(env['snap'](rig,key.startswith('Arm'),key[-1],True),6)
        env['snap'](rig,key.startswith('Arm'),key[-1],False)
print('Moving IK residuals',errors,flush=True)
report={'actions':len(manifest),'textures':imgs,'bones':len(rig.data.bones),'weighted_vertices':len(mesh.data.vertices),'snap_metres':errors}
(p/'verified.json').write_text(json.dumps(report,indent=2))
