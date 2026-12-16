import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { createCity } from './city.js';
import { createBuilding, DIM } from './building.js';
import { UNITS } from './data.js';
import { renderPanel, showPanel, showTip, hideTip, unitTipHTML } from './ui.js';

// ---------------------------------------------------------------- renderer
const stage = document.getElementById('stage');
// The composer does the anti-aliasing (SMAA), so the canvas itself needn't.
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio, 2);
const POST_DPR = Math.min(devicePixelRatio, 1.5); // the HDR post chain runs at ≤1.5× to hold 60fps on laptops
renderer.setPixelRatio(DPR);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false; // sun and casters are static: render the shadow map once, not every frame
renderer.shadowMap.needsUpdate = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // soft PCF (vogel disk) — blur controlled by shadow.radius
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
stage.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'labels';
stage.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();

// ---- physical sky: one Sky mesh is both the visible backdrop and the source of the reflection environment
const SUN_DIR = new THREE.Vector3(90, 150, 140).normalize(); // same direction as the directional light
const sky = new Sky();
sky.scale.setScalar(450000);
// the raw Preetham radiance is far brighter than the rest of the scene's units: add an exposure knob
sky.material.fragmentShader = sky.material.fragmentShader
  .replace('void main()', 'uniform float skyExposure;\nvoid main()')
  .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyExposure, 1.0 );');
sky.material.uniforms.skyExposure = { value: 0.2 };
Object.assign(sky.material.uniforms, {
  turbidity: { value: 4 },
  rayleigh: { value: 1.0 },
  mieCoefficient: { value: 0.005 },
  mieDirectionalG: { value: 0.82 },
  cloudCoverage: { value: 0.28 },
  cloudDensity: { value: 0.35 },
});
sky.material.uniforms.sunPosition.value.copy(SUN_DIR);

const ENV_EXPOSURE = 0.1; // the probe lights the scene: keep it dimmer than the backdrop so the sun dominates
const pmrem = new THREE.PMREMGenerator(renderer);
{
  // bake the environment without clouds / sun disc (the sun is the directional light; a disc in the
  // probe would only add a hard speck to every reflection)
  const u = sky.material.uniforms;
  const keep = [u.cloudCoverage.value, u.showSunDisc.value, u.skyExposure.value];
  u.cloudCoverage.value = 0; u.showSunDisc.value = 0; u.skyExposure.value = ENV_EXPOSURE;
  const envScene = new THREE.Scene();
  envScene.add(sky);
  scene.environment = pmrem.fromScene(envScene, 0, 0.1, 1000).texture;
  envScene.remove(sky);
  [u.cloudCoverage.value, u.showSunDisc.value, u.skyExposure.value] = keep;
}
scene.environmentIntensity = 0.7; // lower sky ambient: the blue probe was washing the warm stone to grey
sky.userData.noAO = true;
scene.add(sky);

// Distant ground fades into exactly the sky's horizon colour: read it back from the sky shader.
function skyColorAt(dir) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera(1, 1, 0.1, 1000);
  cam.lookAt(dir);
  const s = new THREE.Scene();
  s.add(sky);
  const prev = renderer.getRenderTarget();
  const tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.render(s, cam);
  renderer.setRenderTarget(prev);
  renderer.toneMapping = tm;
  s.remove(sky); scene.add(sky);
  const px = new Uint16Array(4);
  renderer.readRenderTargetPixels(rt, 0, 0, 1, 1, px);
  rt.dispose();
  return new THREE.Color(...[0, 1, 2].map((i) => THREE.DataUtils.fromHalfFloat(px[i])));
}
const HORIZON = skyColorAt(new THREE.Vector3(0, 0.05, -1));
scene.fog = new THREE.Fog(HORIZON, 380, 1000);

scene.add(new THREE.HemisphereLight(0xfff8ee, 0xd8d2c4, 0.45)); // small fill; most ambient now comes from the sky probe
const sun = new THREE.DirectionalLight(0xffe6c4, 3.6);
sun.position.copy(SUN_DIR).multiplyScalar(210).add(new THREE.Vector3(20, 0, -55));
sun.target.position.set(20, 0, -55); // between the hero building and the circus
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
// ±100 around the hero + circus ≈ 0.05 units/texel (was ±150)
Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 20, far: 420 });
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.25;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(40, 1, 1, 2500);

// ---------------------------------------------------------------- content
const city = createCity();
scene.add(city.group);
const building = await createBuilding();
scene.add(building.group);

const heroEl = document.createElement('div');
heroEl.className = 'pin-wrap';
heroEl.innerHTML = `<div class="hero-pin"><b>UB Central Residence</b><span>Click to explore rooms →</span></div>`;
const heroLabel = new CSS2DObject(heroEl);
heroLabel.position.set(0, DIM.H + 9, 0);
scene.add(heroLabel);

// ---------------------------------------------------------------- post-processing
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
composer.setPixelRatio(POST_DPR);
composer.addPass(new RenderPass(scene, camera));

const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.output = GTAOPass.OUTPUT.Default;
gtao.blendIntensity = 0.65;
gtao.updateGtaoMaterial({ radius: 3.5, distanceExponent: 1.5, thickness: 2, scale: 1.2, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
// keep the sky dome and the transparent highlight meshes (hover outline, selection overlay, railing) out of the AO g-buffer
{
  const vis = [];
  gtao._overrideVisibility = function () {
    this.scene.traverse((o) => {
      if (o.visible && (o.isPoints || o.isLine || o.userData.noAO)) { o.visible = false; vis.push(o); }
    });
    this._visibilityCache = vis;
  };
}
{ // AO is low-frequency: compute it at half resolution (g-buffer + AO + denoise), it is blended up bilinearly
  const setSize = gtao.setSize.bind(gtao);
  gtao.setSize = (w, h) => setSize(Math.ceil(w / 2), Math.ceil(h / 2));
}
composer.addPass(gtao);

const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.16, 0.7, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass()); // tone mapping + sRGB
const smaa = new SMAAPass();
composer.addPass(smaa);

// ---------------------------------------------------------------- camera
const VIEWS = {
  overview: { pos: [130, 165, 235], target: [30, 4, -52] },
};

// Distance that fits the whole front facade into the screen space the panel leaves free.
function focusView() {
  const w = innerWidth, h = innerHeight;
  const wide = w >= 820;
  const freeW = wide ? w - Math.min(430, w * 0.4) : w;
  const freeH = wide ? h : h * 0.5;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dH = (DIM.H + 14) / (2 * halfTan) / (freeH / h);
  const dW = (DIM.WIDTH + 10) / (2 * halfTan * (w / h)) / (freeW / w);
  const d = Math.max(dH, dW, 70);
  return { pos: [0, 28 + d * 0.16, d + 5], target: [0, 25, 5] };
}
camera.position.set(...VIEWS.overview.pos);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(...VIEWS.overview.target);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minDistance = 30;
controls.maxDistance = 450;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = 1.5;
controls.minAzimuthAngle = -1.15; // the front is the only finished side for now
controls.maxAzimuthAngle = 1.15;
controls.update();

let fly = null;
function flyTo(view, dur = 1.6) {
  fly = {
    t: 0, dur,
    p0: camera.position.clone(), t0: controls.target.clone(),
    p1: new THREE.Vector3(...view.pos), t1: new THREE.Vector3(...view.target),
  };
  controls.enabled = false;
}
function updateFly(dt) {
  if (!fly) return;
  fly.t += dt;
  const k = Math.min(fly.t / fly.dur, 1);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  camera.position.lerpVectors(fly.p0, fly.p1, e);
  controls.target.lerpVectors(fly.t0, fly.t1, e);
  if (k >= 1) { fly = null; controls.enabled = true; }
}

// Shift the scene so the building stays centred in the space the panel leaves free.
const off = { x: 0, y: 0, tx: 0, ty: 0 };
function updateViewOffset(force = false) {
  const w = innerWidth, h = innerHeight;
  const wide = w >= 820;
  off.tx = state.mode === 'focus' && wide ? Math.min(430, w * 0.4) / 2 : 0;
  off.ty = state.mode === 'focus' && !wide ? h * 0.26 : 0;
  const nx = off.x + (off.tx - off.x) * 0.1, ny = off.y + (off.ty - off.y) * 0.1;
  const dx = Math.abs(nx - off.x) + Math.abs(ny - off.y);
  off.x = Math.abs(off.tx - nx) < 0.3 ? off.tx : nx;
  off.y = Math.abs(off.ty - ny) < 0.3 ? off.ty : ny;
  if (dx > 0.01 || force) {
    if (off.x === 0 && off.y === 0) camera.clearViewOffset();
    else camera.setViewOffset(w, h, off.x, off.y, w, h);
  }
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  updateViewOffset(true);
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- state
const state = { mode: 'overview', filter: null, selected: -1, hover: -1, hoverBuilding: false };
let hoverAmt = 0;

function applyHighlights() {
  building.setHighlights({ type: state.filter, hover: state.hover, selected: state.selected });
}
function draw() {
  renderPanel(state, {
    onBack: exitFocus,
    onType: (id) => { state.filter = state.filter === id ? null : id; applyHighlights(); draw(); },
  });
}

function enterFocus() {
  state.mode = 'focus';
  state.hoverBuilding = false;
  heroEl.style.display = 'none';
  hideTip();
  draw();
  showPanel(true);
  flyTo(focusView());
  document.body.classList.add('focus');
}
function exitFocus() {
  state.mode = 'overview';
  state.filter = null; state.selected = -1; state.hover = -1;
  applyHighlights();
  heroEl.style.display = '';
  showPanel(false);
  flyTo(VIEWS.overview);
  hideTip();
  document.body.classList.remove('focus');
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.mode === 'focus') exitFocus(); });

// ---------------------------------------------------------------- picking
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pointer = { x: 0, y: 0, inside: false };
const dom = renderer.domElement;

dom.addEventListener('pointermove', (e) => {
  const r = dom.getBoundingClientRect();
  pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.inside = true;
  ndc.set((pointer.x / r.width) * 2 - 1, -(pointer.y / r.height) * 2 + 1);
});
dom.addEventListener('pointerleave', () => { pointer.inside = false; });

function pick() {
  ray.setFromCamera(ndc, camera);
  const wh = ray.intersectObject(building.windows, false)[0];
  const sh = ray.intersectObjects(building.solids, false)[0];
  const winVisible = wh && (!sh || sh.distance > wh.distance - 0.05);
  return { unit: winVisible ? wh.instanceId : -1, building: !!(wh || sh) };
}

function updateHover() {
  if (!pointer.inside || fly) {
    if (state.hover !== -1) { state.hover = -1; applyHighlights(); }
    state.hoverBuilding = false;
    if (!pointer.inside) hideTip();
    return;
  }
  const hit = pick();
  if (state.mode === 'overview') {
    state.hoverBuilding = hit.building;
    dom.style.cursor = hit.building ? 'pointer' : '';
    if (hit.building) showTip('<b>UB Central Residence</b><br>Click to view room options', pointer.x, pointer.y);
    else hideTip();
  } else {
    if (hit.unit !== state.hover) { state.hover = hit.unit; applyHighlights(); }
    dom.style.cursor = hit.unit >= 0 ? 'pointer' : '';
    if (hit.unit >= 0) showTip(unitTipHTML(UNITS[hit.unit]), pointer.x, pointer.y);
    else hideTip();
  }
}

// click = pointer up close to where it went down
let down = null;
dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
dom.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 500;
  down = null;
  if (moved > 5 || !quick || fly) return;
  // touch has no hover, so refresh the ray at the tap position
  const r = dom.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  const hit = pick();
  if (state.mode === 'overview') {
    if (hit.building) enterFocus();
  } else if (hit.unit >= 0) {
    state.selected = state.selected === hit.unit ? -1 : hit.unit;
    applyHighlights();
    draw();
  }
});

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
resize();
renderer.shadowMap.needsUpdate = true;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  updateFly(dt);
  updateViewOffset();
  updateHover();
  const target = state.mode === 'overview' && state.hoverBuilding ? 1 : 0;
  hoverAmt += (target - hoverAmt) * Math.min(1, dt * 10);
  building.setHover(hoverAmt);
  controls.update();
  composer.render(dt);
  labelRenderer.render(scene, camera);
}
frame();

// handy for debugging from the console
window.__ub = { state, camera, controls, enterFocus, exitFocus, renderer, composer, scene, sun, gtao, bloom, sky };
