import bpy, sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
bpy.ops.wm.open_mainfile(filepath=str(HERE/'UB_Central_Residence.blend'))
S=bpy.context.scene
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
w,h,samples=map(int,args[:3]) if args else (1400,1050,32)
S.render.resolution_x=w; S.render.resolution_y=h; S.cycles.samples=samples
(HERE/'renders').mkdir(exist_ok=True)
for name in ('Cam_Front','Cam_Courtyard','Cam_Entrance_Low'):
    S.camera=bpy.data.objects[name]
    S.render.filepath=str(HERE/'renders'/(name+'.png'))
    bpy.ops.render.render(write_still=True)
