"""
check.py - headless Blender smoke test / template for the UB Central model script.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P blender/check.py

Builds a tiny stand-in for the real scene (two towers, a glass atrium between
them, a red canopy, four named window planes), renders a PNG and exports a GLB.
Z is up inside Blender; the glTF exporter converts to +Y up for Three.js.
Outputs go to blender/out/ next to this script.
"""
import math
import os
import sys
import time

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)
PNG = os.path.join(OUT, "check.png")
GLB = os.path.join(OUT, "check.glb")

print("Blender", bpy.app.version_string)


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def clear_scene():
    """Start from an empty scene (factory startup still has a default cube)."""
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            block.remove(item)


def make_material(name, color, roughness=0.5, metallic=0.0, alpha=1.0, emission=None):
    """Principled BSDF material. Input names are looked up defensively because
    they changed between versions (e.g. 'Emission' -> 'Emission Color' in 4.0)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True  # deprecated no-op in 5.x (always nodes), harmless
    bsdf = mat.node_tree.nodes["Principled BSDF"]

    def setin(key, value):
        sock = bsdf.inputs.get(key)
        if sock is not None:
            sock.default_value = value

    setin("Base Color", (*color, 1.0))
    setin("Roughness", roughness)
    setin("Metallic", metallic)
    setin("Alpha", alpha)
    if emission:
        setin("Emission Color", (*emission, 1.0))
        setin("Emission Strength", 1.0)
    if alpha < 1.0:
        # glTF exporter reads Alpha input -> alphaMode BLEND.
        # blend_method was removed in 4.2+ (EEVEE Next), so guard it.
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def add_box(name, size, location, mat):
    """Box with its *bottom* on `location`'s Z. size = (x, y, z) full extents."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name + "_mesh"
    obj.scale = size
    obj.location = (location[0], location[1], location[2] + size[2] / 2)
    bpy.ops.object.transform_apply(scale=True)  # bake scale so GLB has clean nodes
    obj.data.materials.append(mat)
    return obj


def add_plane(name, size, location, rot_x_deg, mat):
    bpy.ops.mesh.primitive_plane_add(size=1)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name + "_mesh"
    obj.scale = (size[0], size[1], 1)
    obj.location = location
    obj.rotation_euler = (math.radians(rot_x_deg), 0, 0)
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    return obj


# --------------------------------------------------------------------------
# Scene
# --------------------------------------------------------------------------
clear_scene()

mat_tower = make_material("mat_facade", (0.62, 0.60, 0.56), roughness=0.8)
mat_glass = make_material("mat_glass", (0.45, 0.70, 0.85), roughness=0.05, alpha=0.35)
mat_red = make_material("mat_canopy_red", (0.75, 0.05, 0.04), roughness=0.4)
mat_window = make_material("mat_window", (0.1, 0.2, 0.3), roughness=0.1, metallic=0.3,
                           emission=(1.0, 0.8, 0.45))
mat_ground = make_material("mat_ground", (0.25, 0.27, 0.25), roughness=1.0)

# Ground
add_plane("ground", (40, 40), (0, 0, 0), 0, mat_ground)

# Towers (x apart, atrium between). Y is depth; the entrance faces -Y.
add_box("tower_west", (6, 6, 24), (-6, 0, 0), mat_tower)
add_box("tower_east", (6, 6, 30), (6, 0, 0), mat_tower)
add_box("atrium_glass", (6, 5, 18), (0, 0, 0), mat_glass)

# Red entrance canopy slab, projecting toward the camera in front of the atrium
add_box("canopy", (8, 4, 0.4), (0, -4, 4), mat_red)

# Named window planes, one per "apartment". Planes face +Z by default; rotate
# 90 deg about X so they face -Y (towards the camera), and sit just off the facade.
windows = {
    "unit_A-702": (-6.0, 12.0),   # west tower
    "unit_A-703": (-4.5, 12.0),
    "unit_B-1202": (6.0, 20.0),   # east tower
    "unit_B-1203": (7.5, 20.0),
}
for name, (x, z) in windows.items():
    add_plane(name, (1.0, 1.4), (x, -3.02, z), 90, mat_window)

# --------------------------------------------------------------------------
# Light + camera
# --------------------------------------------------------------------------
sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = 4.0
sun = bpy.data.objects.new("sun", sun_data)
bpy.context.scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(55), 0, math.radians(-35))

cam_data = bpy.data.cameras.new("camera")
cam_data.lens = 35
cam = bpy.data.objects.new("camera", cam_data)
bpy.context.scene.collection.objects.link(cam)
cam.location = (26, -42, 16)
# Aim the camera at a point near the building's mid height
target = Vector((0, 0, 13))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()

scene = bpy.context.scene
scene.camera = cam

# Sky-ish world colour so the render isn't black
world = bpy.data.worlds.new("world") if not scene.world else scene.world
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs["Color"].default_value = (0.55, 0.70, 0.90, 1.0)
    bg.inputs["Strength"].default_value = 0.8

# --------------------------------------------------------------------------
# Render
# --------------------------------------------------------------------------
scene.render.resolution_x = 960
scene.render.resolution_y = 540
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = PNG


def pick_engine():
    """EEVEE enum name differs by version: BLENDER_EEVEE_NEXT in 4.2-4.5,
    BLENDER_EEVEE again from 5.0. Ask the RNA for what's valid."""
    valid = {e.identifier for e in scene.render.bl_rna.properties["engine"].enum_items}
    for cand in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        if cand in valid:
            return cand
    return "CYCLES"


def render_with(engine):
    scene.render.engine = engine
    if engine == "CYCLES":
        scene.cycles.samples = 16
        scene.cycles.device = "CPU"
        scene.cycles.use_denoising = False
    elif hasattr(scene, "eevee") and hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 16
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    return time.time() - t0


engine = pick_engine()
try:
    dt = render_with(engine)
except Exception as exc:  # EEVEE can fail without a GPU context on some setups
    print(f"!! {engine} failed ({exc}); falling back to CYCLES")
    engine = "CYCLES"
    dt = render_with(engine)
print(f"RENDER_OK engine={engine} time={dt:.2f}s -> {PNG}")

# --------------------------------------------------------------------------
# glTF export
# --------------------------------------------------------------------------
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(
    filepath=GLB,
    export_format="GLB",
    export_apply=True,        # apply modifiers
    export_materials="EXPORT",
    export_yup=True,          # Blender Z-up -> glTF Y-up
    export_cameras=False,
    export_lights=False,      # KHR_lights_punctual not needed for the web scene
)
print(f"EXPORT_OK {GLB} ({os.path.getsize(GLB)} bytes)")
sys.stdout.flush()
