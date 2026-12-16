"""
build_building.py - UB Central Residence, hero building -> building.glb

Run (from the project root):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P blender/build_building.py -- [options]

Options (everything after the lone `--`):
  --out DIR        output folder                    (default: blender/out)
  --no-render      skip the preview renders
  --samples N      EEVEE preview samples            (default: 32)
  --no-bake        skip the lighting bakes (fast, geometry/materials only)
  --ao-res N       AO atlas size                    (default: 2048)
  --lit-res N      full-lighting atlas size         (default: 4096)
  --bake-samples N AO bake samples                  (default: 128, ~2 min at 2048)
  --lit-samples N  full-lighting bake samples       (default: 128, ~15 min at 4096 on CPU)
  --draco          Draco-compress the exported GLB  (needs DRACOLoader in the app)
  --meshopt        meshopt-compress the exported GLB (needs MeshoptDecoder in the app)

Writes to --out:
  building.glb         PBR materials + baked AMBIENT OCCLUSION (glTF occlusionTexture, UV set 1).
                       Keep using the app's live sun / shadows / env; AO only adds contact shading.
  building_baked.glb   FULLY BAKED lighting: sun + sky + bounce + shadows multiplied into the
                       colour atlas, exported KHR_materials_unlit. Cheapest to render, but the
                       light direction is frozen into the texture (matches SUN_DIR in src/main.js).
  lightmap_ao.png, lightmap_lit.png   the two atlases
  preview_*.png        EEVEE previews (persp/front = PBR, baked_* = the baked variant)

What this models (a 1:1 port of the procedural building in src/building.js):
  * Twin 28.8 x 28.8 towers, 18 floors (2-storey shop base + 16 residential
    floors), roof overhang, cornice, blue glass edge strips on the front.
  * Recessed glass connector (atrium) between them with a storefront base,
    entrance doors, a red canopy, a glass rail, two pillars and a roof sign.
  * 128 apartment windows - ONE NAMED NODE EACH: `unit_<id>` where <id> is the
    exact id from src/data.js (A-201 ... A-208 ... B-1708). They all share one
    mesh + one material, and carry custom props (unit_id, wing, floor, col,
    unit_type) that arrive in three.js as `object.userData`.
  * Non-apartment windows on the sides / back, window frames and sills are
    merged into a few meshes, so the whole building is ~25 draw calls.

COORDINATES
  Every position below is written in *three.js* terms (x right, y up, +z
  towards the viewer, world unit ~1.2 m, front facade at +z) so numbers can be
  compared one-to-one with src/building.js. `T()` converts to Blender's Z-up
  space (front = -Y); the glTF exporter then converts back to +Y up, so the
  GLB drops into the app with NO extra rotation or scaling.

TEXTURES
  The glTF exporter cannot export procedural node trees, so the few textures
  (stone panels, curtain wall, storefront, window sky) are generated with
  numpy into small packed images. Replace them / bake lighting later.
"""
import argparse
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------
# CLI / paths
# --------------------------------------------------------------------------
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "out"))
ap.add_argument("--no-render", action="store_true")
ap.add_argument("--samples", type=int, default=32)
ap.add_argument("--no-bake", action="store_true", help="skip lighting bakes (geometry + materials only)")
ap.add_argument("--ao-res", type=int, default=2048, help="ambient-occlusion atlas size")
ap.add_argument("--lit-res", type=int, default=4096, help="full-lighting atlas size")
ap.add_argument("--bake-samples", type=int, default=128, help="AO bake samples")
ap.add_argument("--lit-samples", type=int, default=128, help="full-lighting bake samples (the slow one)")
ap.add_argument("--draco", action="store_true")
ap.add_argument("--meshopt", action="store_true")
ARGS = ap.parse_args(argv)
os.makedirs(ARGS.out, exist_ok=True)
GLB = os.path.join(ARGS.out, "building.glb")
T0 = time.time()
print("Blender", bpy.app.version_string)

# --------------------------------------------------------------------------
# Dimensions - keep identical to DIM in src/building.js
# --------------------------------------------------------------------------
FLOOR_H = 3.3
GROUND_H = 6.6            # two storeys of shops / lobby
UPPER_FLOORS = 16         # floors 2..17
TOWER_W = TOWER_D = 28.8
CONN_W = 18.0
CONN_RECESS = 3.0
PITCH = 7.2               # window column pitch
WIN_W, WIN_H = 3.8, 2.0

H = GROUND_H + UPPER_FLOORS * FLOOR_H          # 59.4
TOWER_X = CONN_W / 2 + TOWER_W / 2             # 23.4
CONN_D = TOWER_D - CONN_RECESS * 2             # 22.8
CONN_H = H - 2 * FLOOR_H                       # 52.8

FIRST_UNIT_FLOOR, LAST_FLOOR = 2, 17
PATTERN = {"A": ["studio", "two", "two", "three"], "B": ["three", "two", "two", "studio"]}


def floor_y(floor):
    """Vertical centre of a residential floor (matches unitPosition())."""
    return GROUND_H + (floor - FIRST_UNIT_FLOOR) * FLOOR_H + FLOOR_H / 2


def unit_list():
    """Same ids / ordering as UNITS in src/data.js (status & price are runtime data)."""
    out = []
    for wing in "AB":
        for floor in range(FIRST_UNIT_FLOOR, LAST_FLOOR + 1):
            for col in range(4):
                utype = "pent" if floor == LAST_FLOOR else PATTERN[wing][col]
                num = f"{floor}{col + 1 + (4 if wing == 'B' else 0):02d}"
                out.append(dict(id=f"{wing}-{num}", wing=wing, floor=floor, col=col, type=utype))
    return out


# --------------------------------------------------------------------------
# Coordinate + geometry helpers
# --------------------------------------------------------------------------
def T(x, y, z):
    """three.js (Y-up, +Z front) -> Blender (Z-up, -Y front)."""
    return Vector((x, -z, y))


def srgb(hexstr):
    """'#cdbf9c' -> linear RGB tuple (Principled BSDF wants linear)."""
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def bm_box(bm, size, center, mat=0, tile=None, origin=(0.0, 0.0)):
    """Add an axis-aligned box to `bm`. size/center are in three.js terms.

    tile=(tw, th) -> world-space planar UVs (1 UV unit = tw x th world units),
    so a repeating texture keeps a constant scale on every face. With
    tile=None the cube's default 0..1 per-face UVs are kept.
    """
    w, h, d = size
    cx, cy, cz = center
    # Blender 5.x names a bmesh-created UV layer "Float2": name it explicitly so the
    # material UV Map nodes (and the exporter) can refer to "UVMap".
    uv = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    for v in verts:  # unit cube (blender x,y,z) -> scaled/translated, y<->three z
        v.co = Vector((cx + v.co.x * w, -cz + v.co.y * d, cy + v.co.z * h))
    faces = {f for v in verts for f in v.link_faces if all(fv in verts for fv in f.verts)}
    for f in faces:
        f.material_index = mat
        f.normal_update()
        if tile is None:
            continue
        n = f.normal
        for loop in f.loops:
            p = loop.vert.co
            if abs(n.y) > 0.5:
                a, b = p.x, p.z
            elif abs(n.x) > 0.5:
                a, b = p.y, p.z
            else:
                a, b = p.x, p.y
            loop[uv].uv = ((a - origin[0]) / tile[0], (b - origin[1]) / tile[1])


def bm_to_obj(bm, name, mats, root=None):
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if root:
        ob.parent = root
    return ob


def single_box(name, size, center, mat, mats_root, tile=None):
    bm = bmesh.new()
    bm_box(bm, size, center, 0, tile)
    return bm_to_obj(bm, name, [mat], mats_root)


# --------------------------------------------------------------------------
# Materials + generated textures
# --------------------------------------------------------------------------
def make_image(name, arr):
    """arr: float array (h, w, 3), rows bottom->top (Blender order), sRGB values 0..1."""
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    # NB: do not touch img.colorspace_settings after this - it resets generated pixels to black.
    # (New images are already sRGB, which is what we want for colour textures.)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def make_material(name, color=None, rough=0.5, metal=0.0, alpha=1.0, image=None,
                  emission=None):
    """Principled BSDF. `color` is a hex string; `image` overrides it as base colour.
    Socket names are looked up defensively (they changed in 4.0)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]

    def setin(key, val):
        s = bsdf.inputs.get(key)
        if s is not None:
            s.default_value = val

    if color:
        setin("Base Color", (*srgb(color), 1.0))
    setin("Roughness", rough)
    setin("Metallic", metal)
    setin("Alpha", alpha)
    if emission:
        setin("Emission Color", (*srgb(emission), 1.0))
        setin("Emission Strength", 1.0)
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.interpolation = "Linear"
        uv = nt.nodes.new("ShaderNodeUVMap")   # explicit: stays correct once a 2nd UV set exists
        uv.uv_map = "UVMap"
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha < 1.0 and hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    return mat


def tex_stone():
    """3 x 3 stone panels = one 3.6 x 3.3 tile (1.2 x 1.1 panels, 1 floor high)."""
    rng = np.random.default_rng(11)
    pw, ph, n = 156, 143, 3
    w, h = pw * n, ph * n
    img = np.zeros((h, w, 3))
    base = np.array([212, 197, 162]) / 255
    for r in range(n):
        for c in range(n):
            img[r * ph:(r + 1) * ph, c * pw:(c + 1) * pw] = base * (0.88 + rng.random() * 0.18)
    img += (rng.random((h, w, 1)) - 0.5) * 0.07            # grain
    for r in range(n):                                      # horizontal joints
        y = r * ph
        img[max(y - 1, 0):y + 2, :] *= 0.62
    img[0:3, :] *= 0.55                                     # heavier floor-slab line
    img[h - 3:, :] *= 0.55
    for c in range(n):                                      # vertical joints
        x = c * pw
        img[:, max(x - 1, 0):x + 1] *= 0.68
    return make_image("tex_stone", img)


def tex_curtain():
    """One curtain-wall pane (2.25 x 3.3): vision glass over a dark spandrel, with mullions."""
    w, h = 192, 282
    sp = int(h * 0.22)
    img = np.zeros((h, w, 3))
    t = np.linspace(0, 1, h - sp)[:, None]                  # bottom -> top of the vision glass
    top, bot = np.array([0.28, 0.52, 0.80]), np.array([0.09, 0.20, 0.45])
    glass = bot + (top - bot) * t[:, :, None] * np.ones((1, w, 1))
    img[sp:] = glass
    # soft diagonal sky reflection
    yy, xx = np.mgrid[0:h - sp, 0:w]
    streak = ((xx - yy * 0.35) % 190 < 38) * 0.07
    img[sp:] += streak[..., None]
    img[:sp] = np.array([0x14, 0x28, 0x4a]) / 255           # spandrel
    mull = np.array([0x0b, 0x18, 0x30]) / 255
    img[:, :3] = mull
    img[:, w - 3:] = mull
    img[:3] = mull
    img[h - 3:] = mull
    img[sp - 1:sp + 2] = mull
    return make_image("tex_curtain", img)


def tex_storefront():
    """Shop-front module (2.25 wide x 6.6 high): dark glazing, steel mullions, plinth."""
    w, h = 128, 384
    t = np.linspace(0, 1, h)[:, None, None]
    img = np.zeros((h, w, 3))
    top, mid = np.array([0x1b, 0x2f, 0x45]) / 255, np.array([0x0e, 0x1c, 0x2c]) / 255
    img[:] = mid + (top - mid) * t                          # lighter towards the top
    img[int(h * 0.12):int(h * 0.30), :] += np.array([0.10, 0.07, 0.03])   # warm interior glow
    steel = np.array([0x55, 0x5b, 0x66]) / 255
    img[:, :5] = steel
    img[:, w - 5:] = steel
    img[int(h * 0.70):int(h * 0.70) + 5] = steel            # transom
    img[:int(h * 0.107)] = np.array([0x3b, 0x3a, 0x3e]) / 255   # plinth (bottom)
    return make_image("tex_storefront", img)


def tex_window():
    """Window pane: sky reflection, lighter at the top."""
    w, h = 256, 135
    t = np.linspace(0, 1, h)[:, None, None]
    top, bot = np.array([0.35, 0.55, 0.78]), np.array([0.07, 0.11, 0.24])
    img = bot + (top - bot) * t * np.ones((1, w, 1))
    yy, xx = np.mgrid[0:h, 0:w]
    img += (((xx - yy * 0.6) % 150) < 28)[..., None] * 0.06  # glare streak
    return make_image("tex_window", img)


# --------------------------------------------------------------------------
# Scene
# --------------------------------------------------------------------------
def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images,
                 bpy.data.cameras, bpy.data.lights, bpy.data.curves):
        for item in list(coll):
            coll.remove(item)


clear_scene()
root = bpy.data.objects.new("UB_Central_Residence", None)   # empty: single group in three.js
bpy.context.scene.collection.objects.link(root)

M = {  # name -> material (names are what you will see in the GLB / three.js)
    "stone":    make_material("mat_stone", "#cdbf9c", 0.85, image=tex_stone()),
    "roof":     make_material("mat_roof", "#d9c79c", 0.85),
    "cornice":  make_material("mat_cornice", "#7a6a4c", 0.9),
    "shopfront": make_material("mat_storefront", None, 0.3, 0.55, image=tex_storefront()),
    "curtain":  make_material("mat_curtain_wall", None, 0.12, 0.55, image=tex_curtain()),
    "strip":    make_material("mat_blue_glass_strip", "#2f6bc0", 0.16, 0.55),
    "red":      make_material("mat_canopy_red", "#b3202a", 0.28, 0.15),
    "pillar":   make_material("mat_pillar", "#4a4a52", 0.6),
    "doors":    make_material("mat_doors", "#8fb9d6", 0.2, 0.5),
    "rail":     make_material("mat_rail_glass", "#cfd8dc", 0.3, 0.4, alpha=0.6),
    "maroon":   make_material("mat_sign_board", "#7a1315", 0.6),
    "signtxt":  make_material("mat_sign_text", "#ffffff", 0.5, emission="#ffffff"),
    "window":   make_material("mat_window", None, 0.16, 0.3, image=tex_window()),
    "trim":     make_material("mat_window_trim", "#23272f", 0.5, 0.3),
    "sill":     make_material("mat_sill", "#e2d6b8", 0.8),
    "side_win": make_material("mat_side_window", "#142446", 0.15, 0.3),
}
STONE_TILE = (3.6, FLOOR_H)       # world size of one stone texture tile
CURTAIN_TILE = (2.25, FLOOR_H)
SHOP_TILE = (2.25, GROUND_H)

# ---- towers --------------------------------------------------------------
for sx, wing in ((-1, "A"), (1, "B")):
    tx = sx * TOWER_X
    suffix = f"_{wing}"
    # Residential shaft (above the shop base). Same stone on all faces; the
    # apartment windows are separate unit_* nodes, the side/back ones below.
    shaft_h = H - GROUND_H
    single_box("tower_shaft" + suffix, (TOWER_W, shaft_h, TOWER_D), (tx, GROUND_H + shaft_h / 2, 0),
               M["stone"], root, tile=STONE_TILE)
    single_box("tower_base" + suffix, (TOWER_W + 0.5, GROUND_H, TOWER_D + 0.5), (tx, GROUND_H / 2, 0),
               M["shopfront"], root, tile=SHOP_TILE)
    single_box("tower_cornice" + suffix, (TOWER_W + 0.7, 0.7, TOWER_D + 0.7), (tx, H - 0.35, 0),
               M["cornice"], root)
    single_box("tower_roof" + suffix, (TOWER_W + 2.2, 1.0, TOWER_D + 2.2), (tx, H + 0.5, 0),
               M["roof"], root)
    for ex, side in ((-1, "L"), (1, "R")):      # blue glass edge strips, front facade
        single_box(f"glass_strip_{wing}{side}", (1.5, shaft_h, 0.5),
                   (tx + ex * (TOWER_W / 2 - 0.75), GROUND_H + shaft_h / 2, TOWER_D / 2 + 0.1),
                   M["strip"], root)

# ---- connector (glass atrium) ---------------------------------------------
conn_glass_h = CONN_H - GROUND_H
single_box("atrium_glass", (CONN_W, conn_glass_h, CONN_D), (0, GROUND_H + conn_glass_h / 2, 0),
           M["curtain"], root, tile=CURTAIN_TILE)
single_box("atrium_base", (CONN_W, GROUND_H, CONN_D), (0, GROUND_H / 2, 0),
           M["shopfront"], root, tile=SHOP_TILE)
single_box("atrium_roof", (CONN_W, 0.6, CONN_D), (0, CONN_H + 0.3, 0), M["roof"], root)

# ---- entrance: doors, red canopy, rail, pillars ------------------------------------
single_box("entrance_doors", (8, 4.2, 0.3), (0, 2.1, CONN_D / 2 + 0.1), M["doors"], root)
single_box("canopy_red", (CONN_W + 4, 1.0, 8), (0, GROUND_H - 0.5, CONN_D / 2 + 4), M["red"], root)
single_box("canopy_rail", (CONN_W + 4, 0.9, 0.15), (0, GROUND_H + 0.45, CONN_D / 2 + 7.9), M["rail"], root)
for px, nm in ((-1, "L"), (1, "R")):
    single_box(f"pillar_{nm}", (1.2, GROUND_H - 1, 1.2),
               (px * (CONN_W / 2 + 1.4), (GROUND_H - 1) / 2, CONN_D / 2 + 7.2), M["pillar"], root)

# ---- rooftop sign (board + real 3D lettering) ------------------------------------
SIGN_Z = CONN_D / 2 - 0.8
single_box("sign_board", (13, 3.2, 0.3), (0, CONN_H + 2.2, SIGN_Z), M["maroon"], root)


def add_text(name, body, width, y, z):
    """Text -> mesh without bpy.ops: evaluate a FONT curve and copy its mesh."""
    cu = bpy.data.curves.new(name + "_curve", "FONT")
    cu.body = body
    cu.align_x, cu.align_y = "CENTER", "CENTER"
    cu.extrude = 0.04
    ob = bpy.data.objects.new(name + "_src", cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    xs = [v.co.x for v in me.vertices]
    s = width / (max(xs) - min(xs))
    # text is authored facing +Z in XY; stand it up so it faces Blender -Y (= three +Z)
    me.transform(Matrix.Translation(T(0, y, z)) @ Matrix.Rotation(math.radians(90), 4, "X")
                 @ Matrix.Scale(s, 4))
    me.materials.append(M["signtxt"])
    me.name = name + "_mesh"
    t_ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(t_ob)
    t_ob.parent = root


add_text("sign_title", "UB CENTRAL", 9.5, CONN_H + 2.75, SIGN_Z + 0.17)
add_text("sign_subtitle", "R e s i d e n c e", 6.5, CONN_H + 1.6, SIGN_Z + 0.17)

# ---- side / back windows (not apartments): merged into one mesh -----------------
bm = bmesh.new()
for sx in (-1, 1):
    tx = sx * TOWER_X
    for floor in range(FIRST_UNIT_FLOOR, LAST_FLOOR + 1):
        y = floor_y(floor)
        # inner faces are hidden behind the connector except for its top two floors
        inner_visible = (y - WIN_H / 2) >= CONN_H - 1e-6
        for c in range(4):
            off = (c - 1.5) * PITCH
            # back (-z) facade
            bm_box(bm, (WIN_W, WIN_H, 0.2), (tx + off, y, -TOWER_D / 2 + 0.0))
            # outer side
            bm_box(bm, (0.2, WIN_H, WIN_W), (tx + sx * TOWER_W / 2 - 0.0, y, off))
            if inner_visible:
                bm_box(bm, (0.2, WIN_H, WIN_W), (tx - sx * TOWER_W / 2 + 0.0, y, off))
bm_to_obj(bm, "windows_side_back", [M["side_win"]], root)

# ---- apartment windows: one named node per unit ----------------------------------
# All 128 nodes share ONE mesh (the glass pane) and ONE material; the frame bars
# and sills live together in a single merged `window_trim` mesh.
pane_bm = bmesh.new()
bm_box(pane_bm, (WIN_W, WIN_H, 0.3), (0, 0, 0), 0, tile=(WIN_W, WIN_H), origin=(-WIN_W / 2, -WIN_H / 2))
pane_mesh = bpy.data.meshes.new("window_pane_mesh")
pane_bm.to_mesh(pane_mesh)
pane_bm.free()
pane_mesh.materials.append(M["window"])

trim_bm = bmesh.new()
units = unit_list()
for u in units:
    cx = -TOWER_X if u["wing"] == "A" else TOWER_X
    x = cx + (u["col"] - 1.5) * PITCH
    y = floor_y(u["floor"])
    z = TOWER_D / 2 + 0.05                      # same as unitPosition()+0.05 in building.js

    ob = bpy.data.objects.new("unit_" + u["id"], pane_mesh)   # linked-duplicate: shared mesh
    ob.location = T(x, y, z)
    ob.parent = root
    bpy.context.scene.collection.objects.link(ob)
    ob["unit_id"] = u["id"]                      # -> userData in three.js (export_extras)
    ob["wing"], ob["floor"], ob["col"], ob["unit_type"] = u["wing"], u["floor"], u["col"], u["type"]

    fz = z + 0.15 + 0.04                         # just in front of the pane
    b = 0.15
    bm_box(trim_bm, (WIN_W, b, 0.08), (x, y + WIN_H / 2 - b / 2, fz), 0)   # top
    bm_box(trim_bm, (WIN_W, b, 0.08), (x, y - WIN_H / 2 + b / 2, fz), 0)   # bottom
    bm_box(trim_bm, (b, WIN_H, 0.08), (x - WIN_W / 2 + b / 2, y, fz), 0)   # left
    bm_box(trim_bm, (b, WIN_H, 0.08), (x + WIN_W / 2 - b / 2, y, fz), 0)   # right
    bm_box(trim_bm, (0.12, WIN_H, 0.08), (x, y, fz), 0)                    # sash split
    bm_box(trim_bm, (WIN_W, 0.12, 0.08), (x, y + 0.4, fz), 0)              # transom
    bm_box(trim_bm, (WIN_W + 1.2, 0.28, 0.75), (x, y - WIN_H / 2 - 0.1, TOWER_D / 2 + 0.1), 1)  # sill
bm_to_obj(trim_bm, "window_trim", [M["trim"], M["sill"]], root)



# --------------------------------------------------------------------------
# Lighting rig - same sun / sky as src/main.js, so baked light matches the app
# --------------------------------------------------------------------------
# three.js and Cycles use the same units here (verified: sun strength 1 on a white
# diffuse plane = 1/pi radiance in both), so main.js numbers can be reused directly.
scene = bpy.context.scene
SUN_DIR = (90, 150, 140)           # SUN_DIR in src/main.js (three.js axes)
SUN_COLOR, SUN_STRENGTH = "#ffe6c4", 3.6
SKY_AMBIENT, SKY_AMBIENT_STRENGTH = (0.60, 0.74, 0.95), 0.30   # hemisphere + sky probe, roughly
SKY_BACKDROP = (0.50, 0.68, 0.92)

ground_bm = bmesh.new()
bm_box(ground_bm, (600, 0.2, 600), (0, -0.1, 0), 0)
ground = bm_to_obj(ground_bm, "preview_ground", [make_material("mat_preview_ground", "#8a8d86", 1.0)])

sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = SUN_STRENGTH
sun_data.color = srgb(SUN_COLOR)
sun_data.angle = math.radians(1.2)                      # slightly soft shadow edge
sun = bpy.data.objects.new("sun", sun_data)
scene.collection.objects.link(sun)
# a sun lamp shines along its local -Z: point +Z at the sun
sun.rotation_euler = T(*SUN_DIR).normalized().to_track_quat("Z", "Y").to_euler()

cam_data = bpy.data.cameras.new("camera")
cam_data.lens = 32
cam = bpy.data.objects.new("camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

# World: dim blue ambient for lighting, bright blue for what the camera sees directly
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
wnt = world.node_tree
wnt.nodes.clear()
amb = wnt.nodes.new("ShaderNodeBackground")
amb.inputs["Color"].default_value = (*SKY_AMBIENT, 1.0)
amb.inputs["Strength"].default_value = SKY_AMBIENT_STRENGTH
vis = wnt.nodes.new("ShaderNodeBackground")
vis.inputs["Color"].default_value = (*SKY_BACKDROP, 1.0)
lp = wnt.nodes.new("ShaderNodeLightPath")
mix = wnt.nodes.new("ShaderNodeMixShader")
wout = wnt.nodes.new("ShaderNodeOutputWorld")
wnt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
wnt.links.new(amb.outputs["Background"], mix.inputs[1])
wnt.links.new(vis.outputs["Background"], mix.inputs[2])
wnt.links.new(mix.outputs["Shader"], wout.inputs["Surface"])
world.light_settings.distance = 8.0                      # AO bake distance (world units)

# Approximates the app's NeutralToneMapping
vt = {e.identifier for e in scene.view_settings.bl_rna.properties["view_transform"].enum_items}
scene.view_settings.view_transform = "Khronos PBR Neutral" if "Khronos PBR Neutral" in vt else "Standard"


def aim(cam_three, target_three):
    cam.location = T(*cam_three)
    cam.rotation_euler = (T(*target_three) - cam.location).to_track_quat("-Z", "Y").to_euler()


# --------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------
def export_glb(path):
    """Export the building only (root empty + children), not the preview ground/sun/camera."""
    bpy.ops.object.select_all(action="DESELECT")
    for ob in bpy.data.objects:
        if ob is root or ob.parent is root:
            ob.select_set(True)
    bpy.context.view_layer.objects.active = root
    kw = dict(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,         # apply modifiers
        export_materials="EXPORT",
        export_yup=True,           # Blender Z-up -> glTF Y-up
        export_extras=True,        # custom props (unit_id, floor, ...) -> userData
        export_cameras=False,
        export_lights=False,
    )
    if ARGS.draco:
        kw.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
    if ARGS.meshopt:
        kw.update(export_meshopt_compression_enable=True)   # Blender 4.4+/5.x name
    bpy.ops.export_scene.gltf(**kw)
    print(f"EXPORT_OK {path} ({os.path.getsize(path) / 1024:.0f} KiB)")


# --------------------------------------------------------------------------
# Preview renders (EEVEE)
# --------------------------------------------------------------------------
def pick_engine():
    valid = {e.identifier for e in scene.render.bl_rna.properties["engine"].enum_items}
    for cand in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):   # 5.x / 4.2-4.5 naming
        if cand in valid:
            return cand
    return "CYCLES"


def render(path, engine):
    scene.render.engine = engine
    if engine == "CYCLES":
        scene.cycles.samples, scene.cycles.device = 24, "CPU"
    elif hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = ARGS.samples
    scene.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"RENDER_OK {os.path.basename(path)} {engine} {time.time() - t:.1f}s")


def render_previews(prefix=""):
    if ARGS.no_render:
        return
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.image_settings.file_format = "PNG"
    engine = pick_engine()
    for fname, c, t in (("persp", (60, 34, 105), (0, 27, 0)),
                        ("front", (0, 30, 150), (0, 30, 0)),
                        ("back", (-80, 40, -120), (0, 27, 0))):
        aim(c, t)
        try:
            render(os.path.join(ARGS.out, f"preview_{prefix}{fname}.png"), engine)
        except Exception as exc:
            print(f"!! {engine} failed ({exc}); falling back to CYCLES")
            engine = "CYCLES"
            render(os.path.join(ARGS.out, f"preview_{prefix}{fname}.png"), engine)


# --------------------------------------------------------------------------
# Lightmap atlas (UV set 1) + baking
# --------------------------------------------------------------------------
# Everything big and static gets baked. Not baked: the 128 shared unit panes and the
# merged trim (shared mesh -> one bake could not hold per-window values), side/back window
# quads, lettering and the see-through rail.
BAKE_NAMES = (["tower_shaft_A", "tower_shaft_B", "tower_base_A", "tower_base_B",
               "tower_cornice_A", "tower_cornice_B", "tower_roof_A", "tower_roof_B",
               "glass_strip_AL", "glass_strip_AR", "glass_strip_BL", "glass_strip_BR",
               "atrium_glass", "atrium_base", "atrium_roof", "entrance_doors",
               "canopy_red", "pillar_L", "pillar_R", "sign_board"])


def unwrap_lightmap_atlas(objs):
    """Give every baked object a non-overlapping 'lightmap' UV set in ONE shared 0..1 atlas,
    at uniform texel density across objects."""
    for ob in objs:
        me = ob.data
        me.uv_layers["UVMap"].active_render = True       # textures keep reading UV set 0
        lm = me.uv_layers.new(name="lightmap")
        me.uv_layers.active = lm                          # ...and bakes write to this one
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    scene.tool_settings.use_uv_select_sync = True         # UV ops follow the mesh selection
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=False, margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


def new_atlas(name, res, data=False, fill=(1, 1, 1, 1)):
    """8-bit atlas. Colorspace MUST be set before pixels exist (setting it later wipes them)."""
    img = bpy.data.images.new(name, res, res, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    img.generated_color = fill
    return img


def baked_materials(objs):
    mats = []
    for ob in objs:
        for m in ob.data.materials:
            if m not in mats:
                mats.append(m)
    return mats


def set_bake_target(mats, img):
    """Cycles bakes into the *active* image-texture node of each material."""
    nodes = {}
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        n.interpolation = "Linear"
        nt.nodes.active = n
        for o in nt.nodes:                    # NB: compare with ==, RNA wrappers differ per access
            o.select = (o == n)
        nodes[m] = n
    return nodes


def cycles_setup(samples):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False


def run_bake(kind, objs, **kw):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    t = time.time()
    bpy.ops.object.bake(type=kind, target="IMAGE_TEXTURES", margin=6, margin_type="EXTEND",
                        use_clear=True, **kw)
    print(f"BAKE_OK {kind} {time.time() - t:.1f}s")


def wire_occlusion(mats, nodes):
    """image(UV1).R -> glTF Material Output 'Occlusion'  => glTF occlusionTexture, texCoord 1."""
    from io_scene_gltf2.blender.com.material_helpers import create_settings_group, get_gltf_node_name
    group = create_settings_group(get_gltf_node_name())
    for m in mats:
        nt, tex = m.node_tree, nodes[m]
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "lightmap"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        gn = nt.nodes.new("ShaderNodeGroup")
        gn.node_tree = group
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], gn.inputs["Occlusion"])


def make_unlit(mats, img):
    """Replace each material by  image(UV1) -> Background -> Surface  (exports KHR_materials_unlit)."""
    for m in mats:
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        for n in list(nt.nodes):
            if n != out:
                nt.nodes.remove(n)
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "lightmap"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.interpolation = "Linear"
        bg = nt.nodes.new("ShaderNodeBackground")
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bg.inputs["Color"])
        nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def save_atlas(img, name):
    path = os.path.join(ARGS.out, name)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    print(f"ATLAS_OK {path}")


# --------------------------------------------------------------------------
# Pipeline
# --------------------------------------------------------------------------
if ARGS.no_bake:
    export_glb(GLB)
    render_previews()
else:
    baked = [bpy.data.objects[n] for n in BAKE_NAMES]
    mats = baked_materials(baked)
    unwrap_lightmap_atlas(baked)
    render_previews()                      # PBR look (no bake) for reference

    # ---- 1) ambient occlusion -> building.glb (live lights keep working) --------------
    cycles_setup(ARGS.bake_samples)
    ao_img = new_atlas("lightmap_ao", ARGS.ao_res, data=True)
    nodes = set_bake_target(mats, ao_img)
    run_bake("AO", baked)
    wire_occlusion(mats, nodes)
    export_glb(GLB)

    # ---- 2) full lighting (sun + sky + bounce + shadows + albedo) -> building_baked.glb --
    cycles_setup(ARGS.lit_samples)
    lit_img = new_atlas("lightmap_lit", ARGS.lit_res, fill=(0.5, 0.5, 0.5, 1))
    set_bake_target(mats, lit_img)
    # DIFFUSE bake ignores metal (it would come out dark): bake as if dielectric
    saved = {}
    for m in mats:
        b = m.node_tree.nodes["Principled BSDF"]
        saved[m] = b.inputs["Metallic"].default_value
        b.inputs["Metallic"].default_value = 0.0
    run_bake("DIFFUSE", baked, pass_filter={"DIRECT", "INDIRECT", "COLOR"})
    for m, v in saved.items():
        m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = v
    make_unlit(mats, lit_img)
    export_glb(os.path.join(ARGS.out, "building_baked.glb"))
    render_previews("baked_")              # EEVEE shows the unlit atlas exactly as exported

    save_atlas(ao_img, "lightmap_ao.png")
    save_atlas(lit_img, "lightmap_lit.png")

n_units = sum(1 for o in bpy.data.objects if o.name.startswith("unit_"))
print(f"SUMMARY units={n_units} total {time.time() - T0:.1f}s")
sys.stdout.flush()
