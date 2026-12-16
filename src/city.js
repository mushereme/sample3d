import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mulberry32 } from './data.js';

// The site map is a 960×960 px schematic with UB Central at (408, 729).
// We convert map pixels → world units with the building at the origin,
// north (map up) = −Z, so the south facade faces the camera.
const S = 0.3;
const OX = 408, OY = 729;
const wx = (x) => (x - OX) * S;
const wz = (y) => (y - OY) * S;

// ---- roads, traced from the map (pixel coordinates, width in px)
const ROADS = [
  { pts: [[265, 74], [855, 74]], w: 24 },                                              // Сөүлийн гудамж
  { pts: [[90, 842], [900, 842]], w: 32 },                                             // Нарны зам (north band)
  { pts: [[90, 880], [900, 880]], w: 30 },                                             // Нарны зам (south band)
  { pts: [[668, 85], [668, 215], [715, 285], [715, 410], [590, 578], [592, 826]], w: 22 }, // Циркийн зам
  { pts: [[675, 205], [805, 205]], w: 12 },
  { pts: [[718, 413], [855, 413]], w: 12 },
  { pts: [[713, 430], [713, 686]], w: 12 },
  { pts: [[483, 490], [588, 575]], w: 12 },
  { pts: [[350, 411], [350, 632]], w: 12 },
  { pts: [[230, 635], [588, 635]], w: 12 },
  { pts: [[90, 611], [225, 611], [237, 635]], w: 10 },
  { pts: [[91, 245], [415, 245]], w: 12 },
  { pts: [[90, 162], [415, 162], [520, 125], [570, 125], [668, 165]], w: 12 },
  { pts: [[420, 162], [420, 360], [362, 360], [362, 250]], w: 10 },
  { pts: [[520, 85], [520, 258]], w: 9 },
  { pts: [[562, 85], [562, 258]], w: 9 },
  { pts: [[548, 733], [588, 733]], w: 22 },                                            // spur to the building
];

// ---- landmarks (world-space footprints; tuned so they don't overlap the roads)
const LANDMARKS = [
  { id: 'circus', x: wx(578), z: wz(390), r: 21, h: 15, kind: 'circus', mn: 'Улсын цирк', en: 'State Circus' },
  { id: 'elite', x: wx(865) + 2, z: wz(267), w: 34, d: 26, h: 18, mn: 'Elite International School', en: '' },
  { id: 'mercury', x: wx(262), z: wz(361), w: 38, d: 30, h: 11, kind: 'market', mn: 'Меркури хүнсний зах', en: 'Mercury food market' },
  { id: 'rus3', x: wx(197), z: wz(509), w: 36, d: 30, h: 18, mn: 'Монгол Оросын хамтарсан 3-р сургууль', en: 'Mongol-Russian School No.3' },
  { id: 'school31', x: wx(774) + 6, z: wz(526), w: 34, d: 30, h: 18, mn: '31-р сургууль', en: 'School No.31' },
  { id: 'sant', x: wx(649) + 2, z: wz(662), w: 28, d: 26, h: 16, mn: 'Сант сургууль', en: 'Sant School' },
  { id: 'saruul', x: wx(187), z: 8, w: 34, d: 28, h: 28, mn: 'Саруул худалдааны төв', en: 'Saruul Trade Center' },
];

// area kept free of filler buildings around the hero
const CLEAR_BOX = { x0: -62, x1: 62, z0: -48, z1: 48 };

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function label(html, cls, pos) {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  wrap.className = cls;
  const o = new CSS2DObject(wrap);
  o.position.copy(pos);
  return o;
}

export function createCity() {
  const group = new THREE.Group();
  const labels = new THREE.Group();
  group.add(labels);

  // ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    new THREE.MeshStandardMaterial({ color: 0xecebe7, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- roads
  const roadMat = new THREE.MeshStandardMaterial({ color: 0xd2c19a, roughness: 0.95 });
  const segs = []; // world-space segments for filler exclusion
  for (const road of ROADS) {
    const pts = road.pts.map(([x, y]) => new THREE.Vector2(wx(x), wz(y)));
    const w = road.w * S;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, w), roadMat);
      m.position.set((a.x + b.x) / 2, 0.15, (a.y + b.y) / 2);
      m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      m.receiveShadow = true;
      group.add(m);
      segs.push({ ax: a.x, az: a.y, bx: b.x, bz: b.y, hw: w / 2 });
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.3, 20), roadMat);
      c.position.set(pts[i].x, 0.15, pts[i].y);
      c.receiveShadow = true;
      group.add(c);
    }
  }

  // (the courtyard paving, deck and lawn in front of the building come from the Blender model)

  // ---- landmarks
  const body = new THREE.MeshStandardMaterial({ color: 0xe6e1d3, roughness: 0.9 });
  const roofBrown = new THREE.MeshStandardMaterial({ color: 0x9c7b4f, roughness: 0.8 });
  const dome = new THREE.MeshStandardMaterial({ color: 0xd9714a, roughness: 0.55 });
  const exclusions = [];

  for (const l of LANDMARKS) {
    let top;
    if (l.kind === 'circus') {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(l.r, l.r, l.h, 40), body);
      cyl.position.set(l.x, l.h / 2, l.z);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(l.r, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2.4), dome);
      cap.scale.y = 0.6;
      cap.position.set(l.x, l.h, l.z);
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.7, 6, 8), roofBrown);
      spire.position.set(l.x, l.h + l.r * 0.6 + 2.5, l.z);
      for (const m of [cyl, cap, spire]) { m.castShadow = m.receiveShadow = true; group.add(m); }
      top = l.h + l.r * 0.6 + 8;
      exclusions.push({ x: l.x, z: l.z, r: l.r + 10 });
    } else {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(l.w, l.h, l.d), body);
      mesh.position.set(l.x, l.h / 2, l.z);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(l.w + 1.2, 0.8, l.d + 1.2), roofBrown);
      slab.position.set(l.x, l.h + 0.4, l.z);
      for (const m of [mesh, slab]) { m.castShadow = m.receiveShadow = true; group.add(m); }
      top = l.h + 5;
      exclusions.push({ x: l.x, z: l.z, r: Math.hypot(l.w, l.d) / 2 + 8 });
    }
    const html = `<div class="pin"><div class="txt">${l.mn}${l.en ? `<small>${l.en}</small>` : ''}</div><div class="dot"></div></div>`;
    labels.add(label(html, 'pin-wrap', new THREE.Vector3(l.x, top, l.z)));
  }

  // road name labels
  labels.add(label('<div class="road-label">СӨҮЛИЙН ГУДАМЖ</div>', 'pin-wrap', new THREE.Vector3(wx(410), 2, wz(74))));
  labels.add(label('<div class="road-label">НАРНЫ ЗАМ</div>', 'pin-wrap', new THREE.Vector3(wx(470), 2, wz(880))));
  labels.add(label('<div class="road-label small">ЦИРКИЙН ЗАМ</div>', 'pin-wrap', new THREE.Vector3(wx(592), 2, wz(640))));

  // ---- filler massing (instanced) — keeps the city context calm so the hero stands out
  const rnd = mulberry32(7);
  const palette = ['#dad6cc', '#d2d0cb', '#e0dcd2', '#c9ccd0', '#d6cfc2'].map((c) => new THREE.Color(c));
  const cells = [];
  // Only the neighbourhood around the property: the area of the site map plus a small margin.
  // Blocks near the edge get lower, so the city thins out instead of ending in a wall.
  const AREA = { x0: -135, x1: 185, z0: -205, z1: 80 };
  const FADE = 45; // metres-ish over which heights fall off towards the edge
  for (let x = AREA.x0; x <= AREA.x1; x += 27) {
    for (let z = AREA.z0; z <= AREA.z1; z += 27) {
      const px = x + (rnd() - 0.5) * 9, pz = z + (rnd() - 0.5) * 9;
      const w = 13 + rnd() * 9, d = 13 + rnd() * 9;
      const rad = Math.max(w, d) / 2;
      const hp = pz > CLEAR_BOX.z0 - rad && pz < CLEAR_BOX.z1 + rad && px > CLEAR_BOX.x0 - rad && px < CLEAR_BOX.x1 + rad;
      if (hp) continue;
      if (segs.some((s) => distToSeg(px, pz, s.ax, s.az, s.bx, s.bz) < s.hw + rad + 2)) continue;
      if (exclusions.some((e) => Math.hypot(px - e.x, pz - e.z) < e.r + rad)) continue;
      const dist = Math.hypot(px - 30, pz + 60);
      // keep the neighbourhood lower than the hero (59) and keep the foreground low so it never blocks the view
      const inside = Math.min(px - AREA.x0, AREA.x1 - px, pz - AREA.z0, AREA.z1 - pz);
      if (inside < 4) continue;
      const edge = Math.min(1, inside / FADE); // 0 at the outer edge → 1 well inside
      let h = (9 + rnd() * rnd() * 30) * (0.35 + 0.65 * edge);
      if (pz > 40) h = 7 + rnd() * 7;
      cells.push({ px, pz, w, d, h });
    }
  }
  const filler = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }),
    cells.length,
  );
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  cells.forEach((c, i) => {
    m4.compose(v.set(c.px, c.h / 2, c.pz), q, sc.set(c.w, c.h, c.d));
    filler.setMatrixAt(i, m4);
    filler.setColorAt(i, palette[Math.floor(rnd() * palette.length)]);
  });
  filler.castShadow = filler.receiveShadow = true;
  filler.frustumCulled = false;
  group.add(filler);

  // ---- trees along the plaza and building sides
  const treePos = [];
  for (let x = -40; x <= 40; x += 8) treePos.push([x, 28]);
  for (let z = -10; z <= 14; z += 8) treePos.push([-37, z], [37, z]);
  const foliage = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(2.3, 1),
    new THREE.MeshStandardMaterial({ color: 0x8fb58a, roughness: 0.9, flatShading: true }),
    treePos.length,
  );
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.3, 0.4, 3, 6),
    new THREE.MeshStandardMaterial({ color: 0x7a6a55, roughness: 1 }),
    treePos.length,
  );
  treePos.forEach(([x, z], i) => {
    const s = 0.85 + rnd() * 0.4;
    m4.compose(v.set(x, 4.2 * s, z), q, sc.set(s, s, s)); foliage.setMatrixAt(i, m4);
    m4.compose(v.set(x, 1.5 * s, z), q, sc.set(s, s, s)); trunks.setMatrixAt(i, m4);
  });
  foliage.castShadow = trunks.castShadow = true;
  group.add(foliage, trunks);

  return { group, labels };
}
