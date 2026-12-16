import * as THREE from 'three';
import { UNITS, TYPE_BY_ID, mulberry32 } from './data.js';

// World units ≈ 1.2 m. The building sits at the origin, its front (south)
// facade faces +Z — that is the "one side" we display for now.
export const DIM = {
  FLOOR_H: 3.3,
  GROUND_H: 6.6, // two storeys of shops / lobby
  UPPER_FLOORS: 16, // floors 2..17
  TOWER_W: 28.8,
  TOWER_D: 28.8,
  CONN_W: 18,
  CONN_RECESS: 3,
  PITCH: 7.2, // window column pitch
};
DIM.H = DIM.GROUND_H + DIM.UPPER_FLOORS * DIM.FLOOR_H;
DIM.TOWER_X = DIM.CONN_W / 2 + DIM.TOWER_W / 2;
DIM.CONN_D = DIM.TOWER_D - DIM.CONN_RECESS * 2;
DIM.CONN_H = DIM.H - 2 * DIM.FLOOR_H;

const WIN_W = 3.8;
const WIN_H = 2.0;

export function unitPosition(u) {
  const cx = u.wing === 'A' ? -DIM.TOWER_X : DIM.TOWER_X;
  return new THREE.Vector3(
    cx + (u.col - 1.5) * DIM.PITCH,
    DIM.GROUND_H + (u.floor - 2) * DIM.FLOOR_H + DIM.FLOOR_H / 2,
    DIM.TOWER_D / 2,
  );
}

function canvasTex(w, h, draw, repeatX, repeatY) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- procedural textures
function cv(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(canvas, rx, ry, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 16;
  return t;
}

// A framed, double-sash window with a sky reflection. Used both baked into the
// side/back cladding and on the instanced front windows.
function paintWindow(g, x, y, w, h, rnd) {
  const FRAME = '#23272f';
  const i = Math.max(3, w * 0.035);
  g.fillStyle = FRAME; g.fillRect(x, y, w, h);
  const gx = x + i, gy = y + i, gw = w - 2 * i, gh = h - 2 * i;
  const k = 0.8 + rnd() * 0.4; // each window reflects a slightly different sky
  const gr = g.createLinearGradient(gx, gy, gx + gw * 0.6, gy + gh);
  gr.addColorStop(0, `hsl(210, 58%, ${Math.round(62 * k)}%)`);
  gr.addColorStop(0.55, `hsl(216, 56%, ${Math.round(36 * k)}%)`);
  gr.addColorStop(1, `hsl(222, 52%, ${Math.round(19 * k)}%)`);
  g.fillStyle = gr; g.fillRect(gx, gy, gw, gh);
  g.save();
  g.beginPath(); g.rect(gx, gy, gw, gh); g.clip();
  g.fillStyle = 'rgba(255,255,255,.17)';
  g.beginPath();
  g.moveTo(gx + gw * 0.18, gy); g.lineTo(gx + gw * 0.42, gy);
  g.lineTo(gx + gw * 0.12, gy + gh); g.lineTo(gx - gw * 0.12, gy + gh);
  g.fill();
  g.restore();
  g.fillStyle = FRAME;
  g.fillRect(x + w / 2 - i / 2, y, i, h);      // sash split
  g.fillRect(x, y + h * 0.3, w, i * 0.8);      // transom
}

// Stone-panel facade. The tile is 2 columns × 2 floors so the pattern repeats less obviously.
function claddingTextures(windowed, repX, repY) {
  const rnd = mulberry32(windowed ? 11 : 23);
  const CW = 512, CH = 235, TW = CW * 2, TH = CH * 2;
  const map = cv(TW, TH), bump = cv(TW, TH);
  const g = map.getContext('2d'), b = bump.getContext('2d');
  b.fillStyle = 'rgb(150,150,150)'; b.fillRect(0, 0, TW, TH);

  const pw = TW / 12, ph = TH / 6; // 1.2 × 1.1 world-unit panels
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 12; c++) {
      const x = c * pw, y = r * ph, t = 0.86 + rnd() * 0.2;
      g.fillStyle = `rgb(${(224 * t) | 0},${(200 * t) | 0},${(152 * t) | 0})`;
      g.fillRect(x, y, pw, ph);
      for (let i = 0; i < 45; i++) { // grain
        const dark = rnd() < 0.5;
        g.fillStyle = dark ? 'rgba(110,90,55,.2)' : 'rgba(255,250,235,.22)';
        const sx = x + rnd() * pw, sy = y + rnd() * ph, s = 1 + rnd() * 2.2;
        g.fillRect(sx, sy, s, s);
        b.fillStyle = dark ? 'rgba(90,90,90,.5)' : 'rgba(210,210,210,.5)';
        b.fillRect(sx, sy, s, s);
      }
    }
  }
  // joints between panels (dark groove + light edge) and heavier floor-slab lines
  for (let r = 0; r <= 6; r++) {
    const y = r * ph, slab = r % 3 === 0;
    g.fillStyle = slab ? 'rgba(70,54,30,.7)' : 'rgba(80,64,36,.62)';
    g.fillRect(0, y - (slab ? 2 : 1), TW, slab ? 4 : 2.5);
    g.fillStyle = 'rgba(255,250,235,.35)'; g.fillRect(0, y + (slab ? 2 : 1.5), TW, 1.5);
    b.fillStyle = 'rgb(30,30,30)'; b.fillRect(0, y - (slab ? 2 : 1), TW, slab ? 4 : 2.5);
  }
  for (let c = 0; c <= 12; c++) {
    const x = c * pw;
    g.fillStyle = 'rgba(80,64,36,.62)'; g.fillRect(x - 1, 0, 2.5, TH);
    g.fillStyle = 'rgba(255,250,235,.3)'; g.fillRect(x + 1.5, 0, 1.5, TH);
    b.fillStyle = 'rgb(30,30,30)'; b.fillRect(x - 1, 0, 2.5, TH);
  }

  if (windowed) {
    const ww = (CW * WIN_W) / DIM.PITCH, wh = (CH * WIN_H) / DIM.FLOOR_H;
    for (let cy = 0; cy < 2; cy++) {
      for (let cx = 0; cx < 2; cx++) {
        const x = cx * CW + (CW - ww) / 2, y = cy * CH + (CH - wh) / 2;
        g.fillStyle = 'rgba(40,30,15,.42)'; g.fillRect(x - 5, y - 4, ww + 10, wh + 8); // reveal shadow
        b.fillStyle = 'rgb(55,55,55)'; b.fillRect(x - 5, y - 4, ww + 10, wh + 8);       // recessed
        paintWindow(g, x, y, ww, wh, rnd);
        g.fillStyle = '#f3e9cf'; g.fillRect(x - 9, y + wh, ww + 18, 7);                  // sill
        g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 9, y + wh + 7, ww + 18, 7);        // sill shadow
        const wk = g.createLinearGradient(0, y + wh + 14, 0, y + wh + 14 + CH * 0.45);       // rain streaks below the sill
        wk.addColorStop(0, 'rgba(60,48,28,.28)'); wk.addColorStop(1, 'rgba(60,48,28,0)');
        g.fillStyle = wk; g.fillRect(x + 6, y + wh + 14, ww - 12, CH * 0.45);
        b.fillStyle = 'rgb(210,210,210)'; b.fillRect(x - 9, y + wh, ww + 18, 7);
      }
    }
  }
  return { map: tex(map, repX / 2, repY / 2), bump: tex(bump, repX / 2, repY / 2, false) };
}

// Front windows (instanced): one window per apartment.
function windowTexture() {
  const c = cv(256, 135);
  paintWindow(c.getContext('2d'), 0, 0, 256, 135, mulberry32(3));
  return tex(c, 1, 1);
}

// Curtain-wall glass: 2 × 2 panes per tile, each with vision glass over a dark spandrel panel.
function curtainWallTexture(repX, repY) {
  const rnd = mulberry32(5);
  const PW = 128, PH = 188;
  const c = cv(PW * 2, PH * 2), g = c.getContext('2d');
  for (let r = 0; r < 2; r++) {
    for (let q = 0; q < 2; q++) {
      const x = q * PW, y = r * PH, sp = PH * 0.22, k = 0.8 + rnd() * 0.4;
      const gr = g.createLinearGradient(x, y, x + PW * 0.7, y + PH);
      gr.addColorStop(0, `hsl(212, 72%, ${Math.round(56 * k)}%)`);
      gr.addColorStop(0.6, `hsl(218, 70%, ${Math.round(36 * k)}%)`);
      gr.addColorStop(1, `hsl(222, 66%, ${Math.round(24 * k)}%)`);
      g.fillStyle = gr; g.fillRect(x, y, PW, PH - sp);
      g.save(); g.beginPath(); g.rect(x, y, PW, PH - sp); g.clip();
      g.fillStyle = 'rgba(255,255,255,.2)';
      g.beginPath(); g.moveTo(x + PW * 0.2, y); g.lineTo(x + PW * 0.5, y); g.lineTo(x + PW * 0.1, y + PH); g.lineTo(x - PW * 0.2, y + PH); g.fill();
      g.restore();
      g.fillStyle = '#14284a'; g.fillRect(x, y + PH - sp, PW, sp);                      // spandrel
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y + PH - sp + 2, PW, 2);
    }
  }
  g.fillStyle = '#0b1830'; // mullions + transoms
  for (let q = 0; q <= 2; q++) g.fillRect(q * PW - 2, 0, 4, PH * 2);
  for (let r = 0; r <= 2; r++) g.fillRect(0, r * PH - 2, PW * 2, 4);
  g.fillRect(0, PH - PH * 0.22 - 2, PW * 2, 3); g.fillRect(0, PH * 2 - PH * 0.22 - 2, PW * 2, 3);
  return tex(c, repX / 2, repY / 2);
}

// Narrow blue glass strip at the tower edges (one floor per repeat).
function stripTexture(repY) {
  const c = cv(48, 188), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 48, 188);
  gr.addColorStop(0, '#4a86dc'); gr.addColorStop(1, '#1d4f9e');
  g.fillStyle = gr; g.fillRect(0, 0, 48, 188);
  g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(8, 0, 8, 188);
  g.fillStyle = '#0b1830'; g.fillRect(0, 0, 3, 188); g.fillRect(45, 0, 3, 188); g.fillRect(0, 0, 48, 4); g.fillRect(0, 184, 48, 4);
  return tex(c, 1, repY);
}

// Ground-floor storefront: dark glazing, steel mullions, stone plinth.
function storefrontTexture(repX) {
  const c = cv(128, 375), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 375);
  gr.addColorStop(0, '#1b2f45'); gr.addColorStop(0.6, '#0e1c2c'); gr.addColorStop(1, '#16110d');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 375);
  g.fillStyle = 'rgba(255,255,255,.1)';
  g.beginPath(); g.moveTo(20, 0); g.lineTo(60, 0); g.lineTo(30, 330); g.lineTo(-10, 330); g.fill();
  g.fillStyle = 'rgba(255,200,120,.1)'; g.fillRect(0, 240, 128, 90);                 // warm interior light
  g.fillStyle = '#555b66'; g.fillRect(0, 0, 5, 375); g.fillRect(123, 0, 5, 375);    // mullions
  g.fillRect(0, 110, 128, 5);                                                       // transom
  g.fillStyle = '#3b3a3e'; g.fillRect(0, 335, 128, 40);                             // plinth
  g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, 335, 128, 2);
  return tex(c, repX, 1);
}

// Speckled stone / concrete, for roofs, pillars and the top faces.
function stoneTexture(hex, rx, ry, seed = 9) {
  const rnd = mulberry32(seed);
  const c = cv(256, 256), g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.1)';
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
  return tex(c, rx, ry);
}

function signTexture() {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#7a1315'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 54px system-ui, sans-serif'; g.fillText('UB CENTRAL', w / 2, 48);
    g.font = '300 34px system-ui, sans-serif'; g.fillText('R e s i d e n c e', w / 2, 94);
  }, 1, 1);
}

export function createBuilding() {
  const group = new THREE.Group();
  const solids = []; // everything that counts as "the property" for hover
  const claddingMats = []; // materials that glow on hover

  const add = (mesh, { solid = true, shadow = true } = {}) => {
    mesh.castShadow = shadow; mesh.receiveShadow = true;
    group.add(mesh);
    if (solid) solids.push(mesh);
    return mesh;
  };

  const { TOWER_W: W, TOWER_D: D, H, GROUND_H, CONN_W, CONN_D, CONN_H, TOWER_X, FLOOR_H } = DIM;
  const rows = H / FLOOR_H; // 18

  // ----- materials
  const plain = new THREE.MeshStandardMaterial({ map: stoneTexture('#d6c294', 6, 6), roughness: 0.85 });
  const stoneMat = (windowed, repX) => {
    const { map, bump } = claddingTextures(windowed, repX, rows);
    return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 0.8 });
  };
  const mkSide = () => stoneMat(true, D / DIM.PITCH);
  const mkBack = () => stoneMat(true, W / DIM.PITCH);
  const mkFront = () => stoneMat(false, W / DIM.PITCH);
  const storefront = (repX) => new THREE.MeshStandardMaterial({ map: storefrontTexture(repX), metalness: 0.55, roughness: 0.3, envMapIntensity: 2.2 });
  const towerBaseMat = storefront(13);
  const connBaseMat = storefront(8);
  // glass: tinted base (the painted map) under a glossy clearcoat that mirrors the sky
  const blueGlass = new THREE.MeshPhysicalMaterial({
    map: stripTexture(DIM.UPPER_FLOORS), metalness: 0.55, roughness: 0.16, envMapIntensity: 2.4,
    clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.52,
  });
  const connGlass = new THREE.MeshPhysicalMaterial({
    map: curtainWallTexture(CONN_W / 2.25, (CONN_H - GROUND_H) / FLOOR_H),
    metalness: 0.55, roughness: 0.12, envMapIntensity: 2.6,
    clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.52,
  });
  const roofMat = new THREE.MeshStandardMaterial({ map: stoneTexture('#d9c79c', 5, 5, 4), roughness: 0.85 });
  const cornice = new THREE.MeshStandardMaterial({ color: '#7a6a4c', roughness: 0.9 });
  const red = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.28, metalness: 0.15, envMapIntensity: 2.0 });
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture('#4a4a52', 1, 3, 6), roughness: 0.6 });

  // ----- towers
  const towers = [];
  for (const sx of [-1, 1]) {
    const side = mkSide(), side2 = mkSide(), front = mkFront(), back = mkBack();
    claddingMats.push(side, side2, front, back, plain);
    const tower = new THREE.Mesh(
      new THREE.BoxGeometry(W, H, D),
      [side, side2, plain, plain, front, back],
    );
    tower.position.set(sx * TOWER_X, H / 2, 0);
    add(tower);
    towers.push(tower);

    // ground floor (shops / lobby): dark glass band
    const base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, GROUND_H, D + 0.5), towerBaseMat);
    base.position.set(sx * TOWER_X, GROUND_H / 2, 0);
    add(base);

    // shadowed cornice under the roof overhang
    const cor = new THREE.Mesh(new THREE.BoxGeometry(W + 0.7, 0.7, D + 0.7), cornice);
    cor.position.set(sx * TOWER_X, H - 0.35, 0);
    add(cor, { solid: false });

    // roof overhang
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 2.2, 1.0, D + 2.2), roofMat);
    roof.position.set(sx * TOWER_X, H + 0.5, 0);
    add(roof);
    towers.push(roof);

    // blue glass strips on both vertical edges of the front facade
    for (const ex of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.5, H - GROUND_H, 0.5), blueGlass);
      strip.position.set(sx * TOWER_X + ex * (W / 2 - 0.75), GROUND_H + (H - GROUND_H) / 2, D / 2 + 0.1);
      add(strip);
    }
  }

  // ----- glass connector
  const connector = new THREE.Mesh(new THREE.BoxGeometry(CONN_W, CONN_H - GROUND_H, CONN_D), connGlass);
  connector.position.set(0, GROUND_H + (CONN_H - GROUND_H) / 2, 0);
  add(connector);
  towers.push(connector);

  const connBase = new THREE.Mesh(new THREE.BoxGeometry(CONN_W, GROUND_H, CONN_D), connBaseMat);
  connBase.position.set(0, GROUND_H / 2, 0);
  add(connBase);

  const connRoof = new THREE.Mesh(new THREE.BoxGeometry(CONN_W, 0.6, CONN_D), roofMat);
  connRoof.position.set(0, CONN_H + 0.3, 0);
  add(connRoof);

  // entrance doors, canopy, railing, pillars
  const doors = new THREE.Mesh(
    new THREE.BoxGeometry(8, 4.2, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x8fb9d6, metalness: 0.5, roughness: 0.2 }),
  );
  doors.position.set(0, 2.1, CONN_D / 2 + 0.1);
  add(doors);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(CONN_W + 4, 1.0, 8), red);
  canopy.position.set(0, GROUND_H - 0.5, CONN_D / 2 + 4);
  add(canopy);

  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(CONN_W + 4, 0.9, 0.15),
    new THREE.MeshStandardMaterial({ color: 0xcfd8dc, transparent: true, opacity: 0.6, metalness: 0.4, roughness: 0.3 }),
  );
  rail.userData.noAO = true;
  rail.position.set(0, GROUND_H + 0.45, CONN_D / 2 + 7.9);
  add(rail, { shadow: false });

  for (const px of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.2, GROUND_H - 1, 1.2), stone);
    pillar.position.set(px * (CONN_W / 2 + 1.4), (GROUND_H - 1) / 2, CONN_D / 2 + 7.2);
    add(pillar);
  }

  // rooftop sign
  const maroon = new THREE.MeshStandardMaterial({ color: 0x7a1315, roughness: 0.6 });
  const signFront = new THREE.MeshBasicMaterial({ map: signTexture(), toneMapped: false });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(13, 3.2, 0.3), [maroon, maroon, maroon, maroon, signFront, maroon]);
  sign.position.set(0, CONN_H + 2.2, CONN_D / 2 - 0.8);
  add(sign);

  // ----- windows (one instance per apartment on the south facade)
  const winMat = new THREE.MeshPhysicalMaterial({
    map: windowTexture(), metalness: 0.3, roughness: 0.16, envMapIntensity: 2.4,
    clearcoat: 1, clearcoatRoughness: 0.04, ior: 1.52,
  });
  const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(WIN_W, WIN_H, 0.4), winMat, UNITS.length);
  windows.castShadow = false; windows.receiveShadow = true; windows.frustumCulled = false;
  group.add(windows);

  const sills = new THREE.InstancedMesh(
    new THREE.BoxGeometry(WIN_W + 1.2, 0.28, 0.75),
    new THREE.MeshStandardMaterial({ color: '#e2d6b8', roughness: 0.8 }),
    UNITS.length,
  );
  sills.castShadow = true; sills.receiveShadow = true; sills.frustumCulled = false;
  sills.raycast = () => {};
  group.add(sills);

  const ovMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false });
  const overlay = new THREE.InstancedMesh(new THREE.PlaneGeometry(WIN_W, WIN_H), ovMat, UNITS.length);
  overlay.frustumCulled = false;
  overlay.raycast = () => {};
  group.add(overlay);

  const dummy = new THREE.Object3D();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const ovMatrix = [];
  const white = new THREE.Color(1, 1, 1);
  UNITS.forEach((u, i) => {
    const p = unitPosition(u);
    p.z += 0.05;
    dummy.position.copy(p); dummy.updateMatrix();
    windows.setMatrixAt(i, dummy.matrix);
    windows.setColorAt(i, white);
    dummy.position.set(p.x, p.y - WIN_H / 2 - 0.1, p.z + 0.05); dummy.updateMatrix();
    sills.setMatrixAt(i, dummy.matrix);
    dummy.position.copy(p); dummy.position.z += 0.25; dummy.updateMatrix();
    ovMatrix[i] = dummy.matrix.clone();
    overlay.setMatrixAt(i, hidden);
    overlay.setColorAt(i, white);
  });

  // ----- hover outline (back-faced, slightly enlarged copies of the big masses)
  const outline = new THREE.Group();
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0xffb347, side: THREE.BackSide, transparent: true, opacity: 0, toneMapped: false });
  const T = 0.9;
  for (const m of towers) {
    const p = m.geometry.parameters;
    const o = new THREE.Mesh(m.geometry, outlineMat);
    o.position.copy(m.position);
    o.scale.set((p.width + 2 * T) / p.width, (p.height + 2 * T) / p.height, (p.depth + 2 * T) / p.depth);
    outline.add(o);
  }
  outline.visible = false;
  outline.traverse((o) => { o.userData.noAO = true; });
  overlay.userData.noAO = true;
  group.add(outline);

  // ----- API
  const emissive = new THREE.Color(0xffa94d);
  function setHover(a) {
    outlineMat.opacity = a;
    outline.visible = a > 0.01;
    for (const m of claddingMats) {
      m.emissive.copy(emissive).multiplyScalar(a * 0.22);
    }
  }

  const typeColor = {};
  for (const id in TYPE_BY_ID) typeColor[id] = new THREE.Color(TYPE_BY_ID[id].color);
  const tmp = new THREE.Color();

  function setHighlights({ type = null, hover = -1, selected = -1 } = {}) {
    // spotlight effect: darken the cladding while a room type is selected
    for (const m of claddingMats) m.color.setScalar(type ? 0.5 : 1);
    UNITS.forEach((u, i) => {
      let winShade = 1;
      let ov = null;
      if (type) {
        if (u.type !== type) winShade = 0.3;
        else if (u.status === 'available') ov = tmp.copy(typeColor[u.type]);
        else if (u.status === 'reserved') ov = tmp.copy(typeColor[u.type]).multiplyScalar(0.4);
        else winShade = 0.5;
      }
      windows.setColorAt(i, white.clone().multiplyScalar(winShade));
      if (i === hover) ov = tmp.set('#ffe08a');
      if (i === selected) ov = tmp.set('#ffffff');
      if (ov) { overlay.setMatrixAt(i, ovMatrix[i]); overlay.setColorAt(i, ov); }
      else overlay.setMatrixAt(i, hidden);
    });
    windows.instanceColor.needsUpdate = true;
    overlay.instanceMatrix.needsUpdate = true;
    overlay.instanceColor.needsUpdate = true;
  }

  return { group, solids, windows, setHover, setHighlights };
}
