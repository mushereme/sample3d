# UB Central Residence: how to build the 3D model

## What is in this folder

| Item | What it is |
|---|---|
| `UB_Central_Residence.blend` | The finished model, textures packed inside |
| `photos/` | Your 7 reference photos, renamed |
| `tex/` | The 8 textures |
| `renders/` | Final renders |
| `1_make_textures.py` | Makes `tex/` from the photos |
| `2_build_model.py` | Builds the `.blend` from `tex/` |
| `3_render.py` | Renders the three camera views |

To just view the model, open the `.blend` in Blender 5.3. Press `0` on the numpad for the camera view, and hold `Z` to choose Rendered shading.

## Method A: rebuild with the scripts (exact copy)

The scripts hold the dimensions and layout, which were estimated by eye from the photos. They do not reconstruct the shape from photos automatically, so new photos will not change the geometry unless you edit the numbers.

### A1. With the Blender app (easiest)

1. Install Blender 5.3 in Applications.
2. Open Terminal and run:

```bash
cd ~/ub-central-3d/blender-model
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
$BLENDER --background --python 2_build_model.py
$BLENDER --background --python 3_render.py -- 1400 1050 32
```

The three numbers are width, height and render samples.

`2_build_model.py` overwrites `UB_Central_Residence.blend`. If you have edited the model by hand, save your version under another name first.

### A2. With Python only (also remakes the textures)

Needs Python 3.13.

```bash
cd ~/ub-central-3d/blender-model
python3.13 -m venv .venv
source .venv/bin/activate
pip install bpy==5.3.1 numpy opencv-python-headless
python 1_make_textures.py
python 2_build_model.py
python 3_render.py
```

## Method B: build it by hand in Blender

Units are metres. X is left to right, Y is front to back, Z is up. X = 0 is the middle of the building and Y = 0 is the front of the towers.

### B1. Set up the photo reference
1. New file, delete the cube.
2. Press `1` (front view), then Add > Image > Reference, and pick `photos/06_front_elevation.png`.
3. Scale and move it until the towers are about 68 m wide in total and the roofs are about 55 m high.

### B2. Towers
Build the right tower, then mirror it across X for the left one.

| Part | X | Y | Z |
|---|---|---|---|
| Main body | 12 to 34 | 0 to 30 | 5.6 to 52.7 |
| Front projection | 15.2 to 31.5 | -0.6 to 0 | 5.6 to 53.3 |
| Ground floor glass | 12.4 to 33.6 | 0.5 to 29.5 | 0 to 5.6 |
| Roof posts | 0.3 m square | four rows | 52.7 to 54.9 |
| Roof slab | 13.6 to 35.3 | -2 to 30.6 | 54.9 to 55.45 |

### B3. Windows
- Floor height is 3.3 m, with 14 window rows above the ground floor.
- Each window is 1.7 m high. The first sill is at Z = 6.45, then every 3.3 m.
- Make one window (grey frame, dark glass panes, thin sill), then use an Array modifier: count 14, offset Z 3.3.

| Face | Window centres (distance from X = 0, or Y) | Width |
|---|---|---|
| Front | X 29.0 | 3.0 (3 panes) |
| Front | X 24.8 | 1.5 (2 panes) |
| Front | X 32.8 | 1.2 |
| Courtyard side | Y 3.6 | 1.9 |
| Courtyard side | Y 9.0 | 1.3 |
| Outer side | Y 8, 13.5, 19, 24.5 | 1.6 |

### B4. Vertical glass strips
Blue glass with a grey floor band every 3.3 m.
- Front bay: X 15.6 to 19.4, 0.55 m proud, 3 panes wide.
- Front inner edge: X 12.15 to 13.6, 0.12 m proud.
- Courtyard side: Y 13.2 to 18, 4 panes wide.
- Outer side: Y 0.4 to 3.4, 2 panes wide.

### B5. Centre block
1. Box: X -12 to 12, Y 19 to 29, Z 0 to 43.4.
2. Glass wall: a plane at Y = 18.9, X -12 to 12, Z 7.8 to 43.4.
3. Give it `tex/curtain.png`. One copy of the image covers 24 m wide by 6.6 m high (two floors).
4. Add grey floor bands every 3.3 m and mullions at X -12, -6, 0, 6, 12.
5. Add a grey parapet on top, 0.7 m high.

### B6. Entrance
1. Marble wall: Y 16 to 19, Z 0 to 7.55, with three dark glass doors up to 3.9 m.
2. Red canopy: Z 4.9 to 5.9, front edge angled between Y 12.4 and 13.8. Put a thin grey roof on it up to Z 6.2.
3. Two grey Y-shaped columns at X -6 and 6.
4. Marble terrace edge: Z 6.2 to 7.0, front at Y 13.2.
5. Railing to Z 8.15, posts every 0.75 m.
6. Small glass room on the terrace: X 6.6 to 11.8, Z 7 to 9.9.

### B7. Courtyard
- Paving: X -34 to 34, Y -22 to 0, and X -12 to 12, Y 0 to 16.
- Red deck: an angled shape from the doors toward the front.
- Statue plinth at X 5.9 to 7.2, Y -6 to 11, with lawn to its right.
- Statues: 3 to 4 m tall. Use thin tapered cylinders for legs, body and arms, and a stretched sphere for each head.
- Benches along X = -10.6 and X = 5.2, and two pine trees in planters on the left.

### B8. Signs
- Sign wall: X -31 to -13, Y -12 to -11.2, 2.5 m high, dark marble.
- Add > Text, "UB CENTRAL RESIDENCE", rotate X 90°, width 16.6 m, extrude 0.09, brass material.
- Add a red "UB CENTRAL" sign on the roof at the outer side of the left tower.

### B9. Materials
For image textures, set Material > Base Color > Image Texture, then UV unwrap with Cube Projection and scale the UVs to these real sizes.

| Texture | Size of one copy | Roughness | Metallic |
|---|---|---|---|
| stone | 4.8 x 3.3 m | 0.55 | 0 |
| curtain | 24 x 6.6 m | 0.08 | 0.55 |
| marble, marble_dark | 3 x 3 m | 0.18 | 0 |
| deck | 4 x 4 m | 0.3 | 0 |
| paving | 4 x 4 m | 0.7 | 0 |
| asphalt | 8 x 8 m | 0.9 | 0 |
| grass | 4 x 4 m | 0.95 | 0 |

Window glass has no image: use a blue base colour, roughness 0.06, metallic 0.85.

### B10. Light and camera
- Sun: strength 3.6, rotation X 52°, Z 32°, slightly warm.
- World: a blue gradient, pale at the horizon.
- Render engine: Cycles, 32 to 48 samples, denoising on, view transform Standard.

| Camera | Position | Looks at | Lens |
|---|---|---|---|
| Front | 3, -112, 7 | 0, 0, 7 (shift Y 0.25) | 40 mm |
| Courtyard | 0, -40, 27 | 0, 9, 10 | 37 mm |
| Entrance | -28, -40, 1.8 | -4, 8, 21 | 22 mm |

## Limits
- Proportions are estimates, not survey measurements.
- The back and outer sides are mostly guessed.
- The playground, yellow shed, gazebo, cars and neighbouring buildings are not modelled.
