"""In Blender's Text Editor, run once to install XC's snapping panel in View > Sidebar."""
import bpy
from mathutils import Vector

def snap(rig,arm,side,to_ik):
    chain=['Shoulder','Elbow','Forearm','Wrist'] if arm else ['Hip','Knee','Boot']
    label=('Arm' if arm else 'Leg')+side
    bones=rig.pose.bones
    saved=[bones[n+side].matrix.copy() for n in chain]
    update=bpy.context.view_layer.update
    if to_ik:
        a,b,c=(saved[i].translation for i in (0,1,-1))
        ray=(c-a).normalized()
        bend=b-a-ray*(b-a).dot(ray)
        pole=bones['Pole'+label]
        m=pole.matrix.copy()
        m.translation=b+bend.normalized()*.65
        pole.matrix=m
        bones['IK'+label].matrix=saved[-1]
        update()
    rig[label+' IK']=float(to_ik)
    rig.update_tag();update()
    if not to_ik:
        for name,m in zip(chain,saved):
            bones[name+side].matrix=m
            update()
    return (bones[chain[-1]+side].head-saved[-1].translation).length

class XCSnap(bpy.types.Operator):
    bl_idname='pose.xc_snap'
    bl_label='Match FK and IK'
    bl_options={'REGISTER','UNDO'}
    limb:bpy.props.StringProperty()
    def execute(self,context):
        r=context.object
        snap(r,self.limb.startswith('Arm'),self.limb[-1],r[self.limb+' IK']<.5)
        return {'FINISHED'}

class XCPanel(bpy.types.Panel):
    bl_idname='VIEW3D_PT_xc_motion'
    bl_label='XC • Suit controls'
    bl_space_type='VIEW_3D'
    bl_region_type='UI'
    bl_category='XC'
    @classmethod
    def poll(cls,c):return c.object and 'Flight Mode' in c.object
    def draw(self,c):
        r=c.object
        for limb in ['ArmL','ArmR','LegL','LegR']:
            row=self.layout.row()
            row.prop(r,'["'+limb+' IK"]',text=limb,slider=True)
            row.operator('pose.xc_snap',text='Snap to '+('IK' if r[limb+' IK']<.5 else 'FK')).limb=limb
        for k in r.keys():
            if not k.endswith(' IK') and isinstance(r[k],float):
                self.layout.prop(r,'["'+k+'"]',slider=True)

if __name__=='__main__':
    for cls in (XCSnap,XCPanel):bpy.utils.register_class(cls)
