// ---------------------------------------------------------------------------
// SAMPLE DATA — placeholder inventory for the demo.
// Replace ROOM_TYPES and the generator below with the real floor plans,
// areas, prices and availability (or load them from your CRM / a JSON API).
// ---------------------------------------------------------------------------

import layout from './model/units.json';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Floors come from the Blender model (14 apartment floors above the 2-storey ground floor).
const FLOORS = layout.units.map((u) => u.floor);
export const BUILDING = {
  name: 'UB Central Residence',
  firstUnitFloor: Math.min(...FLOORS),
  lastFloor: Math.max(...FLOORS),
};

export const ROOM_TYPES = [
  { id: 'studio', name: 'Studio',    mn: '1 өрөө', areaMin: 38,  areaMax: 44,  color: '#59d8a1' },
  { id: 'two',    name: '2 rooms',   mn: '2 өрөө', areaMin: 58,  areaMax: 66,  color: '#ffc857' },
  { id: 'three',  name: '3 rooms',   mn: '3 өрөө', areaMin: 84,  areaMax: 96,  color: '#ff7a59' },
  { id: 'pent',   name: 'Penthouse', mn: '4 өрөө', areaMin: 128, areaMax: 142, color: '#d68cff' },
];
export const TYPE_BY_ID = Object.fromEntries(ROOM_TYPES.map((t) => [t.id, t]));

// Window columns per tower on the front facade, left → right as you look at it.
// Tower A (left): outer 1.2 m, wide 3.0 m, inner 1.5 m — Tower B (right) is the mirror image.
const PATTERN = {
  A: ['studio', 'three', 'two'],
  B: ['two', 'three', 'studio'],
};

// One apartment per front-facade window in the model (units.json is written by
// blender-model/4_export_web.py straight from the window frames in the .blend).
export const UNITS = [];
{
  const rnd = mulberry32(20241216);
  for (const w of layout.units) {
    const middle = w.col === 1;
    const type = w.floor === BUILDING.lastFloor && middle ? 'pent' : PATTERN[w.wing][w.col];
    const t = TYPE_BY_ID[type];
    const area = Math.round((t.areaMin + rnd() * (t.areaMax - t.areaMin)) * 10) / 10;
    const r = rnd();
    const status = r < 0.55 ? 'available' : r < 0.68 ? 'reserved' : 'sold';
    const perM2 = 5_600_000 + w.floor * 42_000 + (type === 'pent' ? 900_000 : 0);
    const price = Math.round((area * perM2) / 100_000) * 100_000;
    const num = `${w.floor}${String(w.col + 1 + (w.wing === 'B' ? 3 : 0)).padStart(2, '0')}`;
    UNITS.push({
      id: `${w.wing}-${num}`, num, wing: w.wing, floor: w.floor, col: w.col,
      type, area, status, price, perM2,
      rect: { x: w.x, z: w.z, w: w.w, h: w.h, y: w.y }, // model metres (Blender axes)
    });
  }
}

export const fmtPrice = (p) => `₮${(p / 1e6).toFixed(1)}M`;
export const fmtM2 = (p) => `₮${(p / 1e6).toFixed(2)}M / m²`;

export function typeStats(id) {
  const us = UNITS.filter((u) => u.type === id);
  const av = us.filter((u) => u.status === 'available');
  return {
    total: us.length,
    available: av.length,
    areaMin: Math.min(...us.map((u) => u.area)),
    areaMax: Math.max(...us.map((u) => u.area)),
    from: av.length ? Math.min(...av.map((u) => u.price)) : null,
  };
}

export function totals() {
  return {
    floors: BUILDING.lastFloor,
    units: UNITS.length,
    available: UNITS.filter((u) => u.status === 'available').length,
  };
}
