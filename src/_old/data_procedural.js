// ---------------------------------------------------------------------------
// SAMPLE DATA — placeholder inventory for the demo.
// Replace ROOM_TYPES and the generator below with the real floor plans,
// areas, prices and availability (or load them from your CRM / a JSON API).
// ---------------------------------------------------------------------------

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BUILDING = {
  name: 'UB Central Residence',
  firstUnitFloor: 2,
  lastFloor: 17,
};

export const ROOM_TYPES = [
  { id: 'studio', name: 'Studio',    mn: '1 өрөө', areaMin: 38,  areaMax: 44,  color: '#59d8a1' },
  { id: 'two',    name: '2 rooms',   mn: '2 өрөө', areaMin: 58,  areaMax: 66,  color: '#ffc857' },
  { id: 'three',  name: '3 rooms',   mn: '3 өрөө', areaMin: 84,  areaMax: 96,  color: '#ff7a59' },
  { id: 'pent',   name: 'Penthouse', mn: '4 өрөө', areaMin: 128, areaMax: 142, color: '#d68cff' },
];
export const TYPE_BY_ID = Object.fromEntries(ROOM_TYPES.map((t) => [t.id, t]));

// Column pattern on the south facade (4 windows per tower, left → right).
const PATTERN = {
  A: ['studio', 'two', 'two', 'three'],
  B: ['three', 'two', 'two', 'studio'],
};

export const UNITS = [];
{
  const rnd = mulberry32(20241216);
  for (const wing of ['A', 'B']) {
    for (let floor = BUILDING.firstUnitFloor; floor <= BUILDING.lastFloor; floor++) {
      for (let col = 0; col < 4; col++) {
        const type = floor === BUILDING.lastFloor ? 'pent' : PATTERN[wing][col];
        const t = TYPE_BY_ID[type];
        const area = Math.round((t.areaMin + rnd() * (t.areaMax - t.areaMin)) * 10) / 10;
        const r = rnd();
        const status = r < 0.55 ? 'available' : r < 0.68 ? 'reserved' : 'sold';
        const perM2 = 5_600_000 + floor * 42_000 + (type === 'pent' ? 900_000 : 0);
        const price = Math.round((area * perM2) / 100_000) * 100_000;
        const num = `${floor}${String(col + 1 + (wing === 'B' ? 4 : 0)).padStart(2, '0')}`;
        UNITS.push({ id: `${wing}-${num}`, num, wing, floor, col, type, area, status, price, perM2 });
      }
    }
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
