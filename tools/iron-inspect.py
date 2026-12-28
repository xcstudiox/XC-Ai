from pathlib import Path
import bpy, json
root=Path(__file__).resolve().parents[1]
stage=root/'release/IronRig'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=str(stage/'backup/Octane.obj'),forward_axis='NEGATIVE_Z',up_axis='Y')
def describe(obj):
    data={'name':obj.name,'kind':obj.type,'location':list(obj.location),'dimensions':list(obj.dimensions),'scale':list(obj.scale),'modifiers':[m.type for m in obj.modifiers]}
    if obj.type=='MESH':
        data.update(vertices=len(obj.data.vertices),faces=len(obj.data.polygons),uv=len(obj.data.uv_layers),groups=len(obj.vertex_groups),materials=[s.name for s in obj.material_slots])
    elif obj.type=='ARMATURE':
        data['bones']=[b.name for b in obj.data.bones]
    return data
audit=dict(blender=bpy.app.version_string,original=[describe(obj) for obj in bpy.context.scene.objects])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(stage/'backup/Octane.glb'))
audit['runtime']=[describe(obj) for obj in bpy.context.scene.objects]
audit['animations']=len(bpy.data.actions)
audit['gltfOptions']=list(bpy.ops.import_scene.gltf.get_rna_type().properties.keys())
audit['fbxOptions']=list(bpy.ops.export_scene.fbx.get_rna_type().properties.keys())
(stage/'inspection.json').write_text(json.dumps(audit,indent=2))
print('INSPECTED',bpy.app.version_string,len(audit['original']),len(audit['runtime']))
