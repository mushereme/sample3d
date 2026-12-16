// Side-by-side / wipe comparison: procedural building (src/building.js) vs blender/out/building.glb.
// Served by the project's Vite dev server at /blender/compare.html. Read-only: imports from src/, edits nothing.
//
// URL params:  ?split=0.5   divider position 0..1 (1 = procedural only, 0 = GLB only)
//              ?view=front|persp|hero   camera preset (hero = the app's overview camera)
//              ?raw         skip the app-style material tuning applied to the GLB (envMapIntensity etc.)
//              ?glb=path    load a different GLB (default /blender/out/building.glb)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { createBuilding, DIM } from '/src/building.js';
import { UNITS } from '/src/data.js';

const q = new URLSearchParams(location.search);
const GLB_URL = q.get('glb') || '/blender/out/building.glb';

// ---------------------------------------------------------------- renderer / lighting (mirrors src/main.js)
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const SUN_DIR = new THREE.Vector3(90, 150, 140).normalize();
const sky = new Sky();
sky.scale.setScalar(450000);
sky.material.fragmentShader = sky.material.fragmentShader
  .replace('void main()', 'uniform float skyExposure;\nvoid main()')
  .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyExposure, 1.0 );');
sky.material.uniforms.skyExposure = { value: 0.2 };
Object.assign(sky.material.uniforms, {
  turbidity: { value: 4 }, rayleigh: { value: 1.0 }, mieCoefficient: { value: 0.005 },
  mieDirectionalG: { value: 0.82 }, cloudCoverage: { value: 0.28 }, cloudDensity: { value: 0.35 },
});
sky.material.uniforms.sunPosition.value.copy(SUN_DIR);
{
  const u = sky.material.uniforms;
  const keep = [u.cloudCoverage.value, u.showSunDisc.value, u.skyExposure.value];
  u.cloudCoverage.value = 0; u.showSunDisc.value = 0; u.skyExposure.value = 0.1;
  const envScene = new THREE.Scene();
  envScene.add(sky);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(envScene, 0, 0.1, 1000).texture;
  envScene.remove(sky);
  [u.cloudCoverage.value, u.showSunDisc.value, u.skyExposure.value] = keep;
}
scene.environmentIntensity = 0.7;
scene.add(sky);
scene.add(new THREE.HemisphereLight(0xfff8ee, 0xd8d2c4, 0.45));
const sun = new THREE.DirectionalLight(0xffe6c4, 3.6);
sun.position.copy(SUN_DIR).multiplyScalar(210);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 20, far: 420 });
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.25; sun.shadow.radius = 3;
scene.add(sun);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500),
  new THREE.MeshStandardMaterial({ color: '#8d8b84', roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- the two buildings (same origin, toggled per half)
const procedural = createBuilding();
scene.add(procedural.group);

const glbRoot = new THREE.Group();
scene.add(glbRoot);
const glbStats = {};
{
  const loader = new GLTFLoader();
  loader.setDRACOLoader(new DRACOLoader().setDecoderPath('/node_modules/three/examples/jsm/libs/draco/gltf/'));
  loader.setMeshoptDecoder(MeshoptDecoder);
  const t0 = performance.now();
  const gltf = await loader.loadAsync(GLB_URL);
  glbStats.loadMs = performance.now() - t0;
  const bytes = (await fetch(GLB_URL, { method: 'HEAD' })).headers.get('content-length');
  glbStats.kib = bytes ? Math.round(bytes / 1024) : '?';
  glbRoot.add(gltf.scene);
  const units = [];
  const mats = new Set();
  gltf.scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = o.receiveShadow = true; mats.add(o.material); }
    if (o.name.startsWith('unit_')) units.push(o);
  });
  // The app-side integration would do roughly this: the procedural building boosts reflections on
  // glass/metal (envMapIntensity 2.2-2.6) and uses glossy clearcoat. glTF has no envMapIntensity.
  if (!q.has('raw')) {
    for (const m of mats) {
      if (m.metalness >= 0.3) m.envMapIntensity = 2.4;
      if (m.name === 'mat_rail_glass') m.depthWrite = false;
    }
  }
  glbStats.units = units.length;
  glbStats.unitIds = new Set(units.map((u) => u.name.slice(5)));
  glbStats.matCount = mats.size;
  // sanity: every UNITS entry has a node at the same position as the procedural unitPosition()
  const { unitPosition } = await import('/src/building.js');
  let worst = 0, missing = 0;
  for (const u of UNITS) {
    const n = gltf.scene.getObjectByName('unit_' + u.id);
    if (!n) { missing++; continue; }
    const p = unitPosition(u); p.z += 0.05;
    worst = Math.max(worst, n.getWorldPosition(new THREE.Vector3()).distanceTo(p));
  }
  glbStats.missing = missing; glbStats.maxPosErr = worst;
}

// ---------------------------------------------------------------- camera
const camera = new THREE.PerspectiveCamera(40, 1, 1, 3000);
const VIEWS = {
  front: { pos: [0, 40, 190], target: [0, 29, 0] },
  persp: { pos: [95, 55, 150], target: [0, 28, 0] },
  hero: { pos: [130, 165, 235], target: [30, 4, -52] },
  entrance: { pos: [20, 14, 70], target: [0, 10, 12] },
  sides: { pos: [-110, 40, -90], target: [0, 28, 0] },
};
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
function setView(name) {
  const v = VIEWS[name] || VIEWS.front;
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.update();
}
setView(q.get('view') || 'front');

// ---------------------------------------------------------------- wipe divider
let split = parseFloat(q.get('split') ?? '0.5');
const divider = document.getElementById('divider');
function placeDivider() { divider.style.left = `${split * 100}%`; }
placeDivider();
let drag = false;
divider.addEventListener('pointerdown', (e) => { drag = true; divider.setPointerCapture(e.pointerId); controls.enabled = false; });
divider.addEventListener('pointerup', () => { drag = false; controls.enabled = true; });
divider.addEventListener('pointermove', (e) => { if (drag) { split = Math.min(1, Math.max(0, e.clientX / innerWidth)); placeDivider(); } });
addEventListener('keydown', (e) => {
  const k = { 1: 'front', 2: 'persp', 3: 'hero', 4: 'entrance', 5: 'sides' }[e.key];
  if (k) setView(k);
  if (e.key === 'ArrowLeft') { split = Math.max(0, split - 0.05); placeDivider(); }
  if (e.key === 'ArrowRight') { split = Math.min(1, split + 0.05); placeDivider(); }
});
document.getElementById('tagL').textContent += '  [keys 1-5: views, ←/→: wipe]';

// ---------------------------------------------------------------- render loop (two scissored passes)
const pass = { proc: null, glb: null };
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function snapshot(info) { return { calls: info.render.calls, tris: info.render.triangles }; }
function frame() {
  controls.update();
  const w = innerWidth, h = innerHeight, sx = Math.round(w * split);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, w, h);

  procedural.group.visible = true; glbRoot.visible = false;
  renderer.setScissor(0, 0, sx, h);
  renderer.render(scene, camera);
  pass.proc = snapshot(renderer.info);

  procedural.group.visible = false; glbRoot.visible = true;
  renderer.setScissor(sx, 0, w - sx, h);
  renderer.render(scene, camera);
  pass.glb = snapshot(renderer.info);

  requestAnimationFrame(frame);
}
frame();

// ---------------------------------------------------------------- HUD
const hud = document.getElementById('hud');
setInterval(() => {
  if (!pass.proc) return;
  hud.innerHTML =
`<b>procedural</b>  draw calls ${pass.proc.calls}   triangles ${pass.proc.tris.toLocaleString()}
<b>building.glb</b> draw calls ${pass.glb.calls}   triangles ${pass.glb.tris.toLocaleString()}   ${glbStats.kib} KiB   parsed in ${glbStats.loadMs.toFixed(0)} ms
units in GLB ${glbStats.units}/${UNITS.length}   missing ${glbStats.missing}   max position error ${glbStats.maxPosErr.toFixed(3)}   materials ${glbStats.matCount}${q.has('raw') ? '   (raw materials)' : ''}`;
}, 500);

window.__cmp = { setView, setSplit: (s) => { split = s; placeDivider(); }, camera, controls, renderer, scene, glbStats, pass, THREE };
