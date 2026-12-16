"""
Export UB_Central_Residence.blend for the website.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        -P blender-model/4_export_web.py [-- --no-meshopt]

Writes
    public/model/building.glb   the building, merged by material (few draw calls), JPEG textures, meshopt-compressed
    src/model/units.json        one rectangle per apartment window on the FRONT facade, read straight from the
                                model's window frames, so the site's clickable windows always match the geometry

The .blend is never modified.  Units are metres, Blender Z-up; the glTF exporter converts to Y-up
(Blender -Y, the front of the building, becomes +Z in three.js).
"""
import bpy, json, sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
GLB = ROOT / "public" / "model" / "building.glb"
UNITS = ROOT / "src" / "model" / "units.json"
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
USE_MESHOPT = "--no-meshopt" not in argv

bpy.ops.wm.open_mainfile(filepath=str(HERE / "UB_Central_Residence.blend"))
scene = bpy.context.scene

# ---------------------------------------------------------------- 1. apartment windows (before anything is merged)
# Window frames are boxes named 'window_frame*'. Front-facade frames are thin in Y and sit at y <= 0.
FLOOR_H, FIRST_SILL_Z = 3.3, 6.45  # from 2_build_model.py: BASE 5.6 + 0.85
rects = []
for o in bpy.data.objects:
    if o.type != "MESH" or not o.name.startswith("window_frame"):
        continue
    vs = [o.matrix_world @ v.co for v in o.data.vertices]
    x0, x1 = min(v.x for v in vs), max(v.x for v in vs)
    y0, y1 = min(v.y for v in vs), max(v.y for v in vs)
    z0, z1 = min(v.z for v in vs), max(v.z for v in vs)
    if y1 <= 0.001 and (y1 - y0) < 0.1:  # front face
        rects.append(dict(x=(x0 + x1) / 2, z=(z0 + z1) / 2, w=x1 - x0, h=z1 - z0, y=y0))
print(f"front-facade window frames found: {len(rects)}")

units = []
for wing, sel in (("A", lambda r: r["x"] < 0), ("B", lambda r: r["x"] > 0)):
    side = sorted((r for r in rects if sel(r)), key=lambda r: (r["z"], r["x"]))
    cols = sorted({round(r["x"], 2) for r in side})
    for r in side:
        # sill sits 0.08 under the frame; first sill z = 6.45 is floor 2
        floor = round((r["z"] - r["h"] / 2 + 0.08 - FIRST_SILL_Z) / FLOOR_H) + 2
        units.append(dict(wing=wing, floor=floor, col=cols.index(round(r["x"], 2)),
                          x=round(r["x"], 3), z=round(r["z"], 3), w=round(r["w"], 3), h=round(r["h"], 3), y=round(r["y"], 3)))
units.sort(key=lambda u: (u["wing"], u["floor"], u["col"]))
floors = sorted({u["floor"] for u in units})
print(f"units: {len(units)}  wings A/B: {sum(u['wing']=='A' for u in units)}/{sum(u['wing']=='B' for u in units)}"
      f"  floors {floors[0]}..{floors[-1]}  cols/tower: {sorted({u['col'] for u in units})}")

# overall size, for framing the camera in the app
meshes = [o for o in bpy.data.objects if o.type in {"MESH", "CURVE", "FONT"} and o.name != "ground"]
UNITS.parent.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------- 2. clean up + merge by material
# The glTF exporter cannot express a Blender Bump node; it turns the colour image into a
# *normal map*, which makes the stone look blotchy. Drop bump nodes for the web copy only.
for mt in bpy.data.materials:
    if mt.use_nodes:
        for n in [n for n in mt.node_tree.nodes if n.type == "BUMP"]:
            mt.node_tree.nodes.remove(n)

bpy.ops.object.select_all(action="DESELECT")
keep = []
for o in bpy.data.objects:
    if o.type in {"MESH", "FONT", "CURVE"} and o.name != "ground":  # the site has its own ground/roads
        keep.append(o)
    elif o.type not in {"MESH", "FONT", "CURVE"}:
        pass
for o in keep:
    o.hide_set(False); o.hide_viewport = False; o.select_set(True)
bpy.context.view_layer.objects.active = keep[0]
# applies modifiers (bevels) and turns the 3D text into meshes
bpy.ops.object.convert(target="MESH")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

groups = defaultdict(list)
for o in [o for o in bpy.context.selected_objects if o.type == "MESH"]:
    if not o.data.materials:
        continue
    groups[o.data.materials[0].name].append(o)

merged = []
for name, objs in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = "mesh_" + name.replace(" ", "_")
    merged.append(j)
tris = sum(len(m.data.polygons) for m in merged)
print(f"merged {sum(len(v) for v in groups.values())} objects into {len(merged)} meshes, {tris} polygons")

# ---------------------------------------------------------------- 3. bounding box of what we export
import mathutils
pts = [m.matrix_world @ mathutils.Vector(c) for m in merged for c in m.bound_box]
bb = dict(min=[min(p[i] for p in pts) for i in range(3)], max=[max(p[i] for p in pts) for i in range(3)])
print("bounds (Blender, metres):", bb)

# ---------------------------------------------------------------- 4. export
bpy.ops.object.select_all(action="DESELECT")
for m in merged:
    m.select_set(True)
GLB.parent.mkdir(parents=True, exist_ok=True)
kw = dict(filepath=str(GLB), export_format="GLB", use_selection=True, export_apply=True,
          export_materials="EXPORT", export_image_format="JPEG", export_jpeg_quality=88,
          export_cameras=False, export_lights=False, export_yup=True)
if USE_MESHOPT:
    kw["export_meshopt_compression_enable"] = True
bpy.ops.export_scene.gltf(**kw)
print(f"wrote {GLB} ({GLB.stat().st_size/1e6:.2f} MB)")

UNITS.write_text(json.dumps(dict(units=units, bounds=bb, floorHeight=FLOOR_H), indent=1))
print(f"wrote {UNITS}")
