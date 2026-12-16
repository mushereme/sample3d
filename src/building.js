import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { UNITS, TYPE_BY_ID } from './data.js';
import layout from './model/units.json';

// The hero building is the Blender model exported by blender-model/4_export_web.py
// (public/model/building.glb). Blender metres are converted to scene units
// (≈1.2 m each, the scale the city was laid out in) and the model is dropped so its
// front facade faces +Z, like the old procedural building did.
export const SCALE = 1 / 1.2;
export const Z_OFFSET = 7.2;
const b = layout.bounds; // Blender metres: min/max of x, y, z
export const DIM = {
  H: b.max[2] * SCALE,
  WIDTH: (b.max[0] - b.min[0]) * SCALE,
};

// ---- invisible proxies for picking/outlining the big masses (taken from 2_build_model.py).
// Boxes are [x0,x1, y0,y1 (Blender depth), z0,z1 (height)] in Blender metres.
const MASSES = [];
for (const sg of [-1, 1]) {
  const x = (a, c) => [Math.min(sg * a, sg * c), Math.max(sg * a, sg * c)];
  MASSES.push(
    { outline: true, box: [...x(12, 34), 0, 30, 0, 52.7] },          // tower body + ground storey
    { outline: false, box: [...x(15.2, 31.5), -0.7, 0, 5.6, 53.3] }, // front bay
    { outline: true, box: [...x(13.6, 35.3), -2, 30.6, 54.9, 55.45] }, // roof slab
  );
}
MASSES.push(
  { outline: true, box: [-12, 12, 16, 29, 0, 43.4] },  // centre core + glass wall
  { outline: false, box: [-12, 12, 12.4, 19, 0, 8] },  // entrance podium and canopy
);

function boxMesh([x0, x1, y0, y1, z0, z1], grow = 0, material) {
  // Blender (x, y, z) → glTF (x, z, -y)
  const g = new THREE.BoxGeometry(x1 - x0 + 2 * grow, z1 - z0 + 2 * grow, y1 - y0 + 2 * grow);
  const m = new THREE.Mesh(g, material);
  m.position.set((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
  return m;
}

export async function createBuilding() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}model/building.glb`);

  const group = new THREE.Group();
  group.scale.setScalar(SCALE);
  group.position.set(0, 0, Z_OFFSET);
  const model = gltf.scene;
  group.add(model);

  // ---- materials: shadows, sharper textures, and the sky reflections the glass and metal need
  const claddingMats = [];
  const reflective = /glass|curtain|frame|alumin|metal|fascia|brass|statue/i;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const m = o.material;
    if (m.map) m.map.anisotropy = 16;
    if (reflective.test(m.name)) m.envMapIntensity = /glass|curtain/i.test(m.name) ? 2.4 : 1.6;
    if (/^(stone cladding|roof slab)$/i.test(m.name)) claddingMats.push(m);
  });

  // ---- picking proxies (never rendered)
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const solids = [];
  for (const m of MASSES) {
    const mesh = boxMesh(m.box, 0, hidden);
    mesh.visible = false;
    group.add(mesh);
    solids.push(mesh);
  }

  // ---- apartment windows: a hit box + a highlight overlay per unit (front-facade windows in the model)
  const hit = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), hidden, UNITS.length);
  const ovMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false });
  const overlay = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), ovMat, UNITS.length);
  for (const m of [hit, overlay]) { m.frustumCulled = false; group.add(m); }
  hit.visible = false;
  overlay.raycast = () => {};
  overlay.userData.noAO = true;

  const white = new THREE.Color(1, 1, 1);
  const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  const ovMatrix = [];
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), mat = new THREE.Matrix4();
  UNITS.forEach((u, i) => {
    const r = u.rect;
    const front = -r.y; // frame front face in glTF +Z (r.y is the Blender y of the frame's front side)
    p.set(r.x, r.z, front - 0.1); s.set(r.w, r.h, 0.3);
    hit.setMatrixAt(i, mat.compose(p, q, s));
    p.set(r.x, r.z, front + 0.04); s.set(r.w, r.h, 1);
    ovMatrix[i] = mat.compose(p, q, s).clone();
    overlay.setMatrixAt(i, zeroM);
    overlay.setColorAt(i, white);
  });
  hit.instanceMatrix.needsUpdate = true;

  // ---- hover outline: slightly enlarged back-faced copies of the big masses
  const outline = new THREE.Group();
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0xffb347, side: THREE.BackSide, transparent: true, opacity: 0, toneMapped: false });
  for (const m of MASSES.filter((m) => m.outline)) outline.add(boxMesh(m.box, 0.9, outlineMat));
  outline.visible = false;
  outline.userData.noAO = true;
  group.add(outline);

  // ---- API (same as the old procedural building)
  const emissive = new THREE.Color(0xffa94d);
  function setHover(a) {
    outlineMat.opacity = a;
    outline.visible = a > 0.01;
    for (const m of claddingMats) m.emissive.copy(emissive).multiplyScalar(a * 0.22);
  }

  const typeColor = {};
  for (const id in TYPE_BY_ID) typeColor[id] = new THREE.Color(TYPE_BY_ID[id].color);
  const tmp = new THREE.Color();

  function setHighlights({ type = null, hover = -1, selected = -1 } = {}) {
    // spotlight effect: darken the stone while a room type is selected so the lit windows stand out
    for (const m of claddingMats) m.color.setScalar(type ? 0.5 : 1);
    UNITS.forEach((u, i) => {
      let ov = null;
      if (type && u.type === type) {
        if (u.status === 'available') ov = tmp.copy(typeColor[u.type]);
        else if (u.status === 'reserved') ov = tmp.copy(typeColor[u.type]).multiplyScalar(0.4);
      }
      if (i === hover) ov = tmp.set('#ffe08a');
      if (i === selected) ov = tmp.set('#ffffff');
      if (ov) { overlay.setMatrixAt(i, ovMatrix[i]); overlay.setColorAt(i, ov); }
      else overlay.setMatrixAt(i, zeroM);
    });
    overlay.instanceMatrix.needsUpdate = true;
    overlay.instanceColor.needsUpdate = true;
  }

  return { group, solids, windows: hit, setHover, setHighlights };
}
