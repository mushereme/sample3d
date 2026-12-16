import { ROOM_TYPES, TYPE_BY_ID, BUILDING, UNITS, typeStats, totals, fmtPrice, fmtM2 } from './data.js';

const panel = document.getElementById('panel');
const tip = document.getElementById('tip');

const STATUS_LABEL = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };

export function showPanel(open) {
  panel.classList.toggle('open', open);
}

export function renderPanel({ filter, selected }, { onBack, onType }) {
  const t = totals();
  const types = ROOM_TYPES.map((rt) => {
    const s = typeStats(rt.id);
    return `
      <button class="type ${filter === rt.id ? 'active' : ''}" data-type="${rt.id}" style="--c:${rt.color}">
        <span class="sw"></span>
        <span class="t"><b>${rt.name}</b><i>${rt.mn}</i></span>
        <span class="m">${s.areaMin.toFixed(0)}–${s.areaMax.toFixed(0)} m²${s.from ? ` · from ${fmtPrice(s.from)}` : ''}</span>
        <span class="n">${s.available}<small>/${s.total}</small></span>
      </button>`;
  }).join('');

  let unit = `<p class="hint">Hover or click a window on the facade to inspect that apartment.</p>`;
  if (selected >= 0) {
    const u = UNITS[selected];
    const rt = TYPE_BY_ID[u.type];
    unit = `
      <div class="unit" style="--c:${rt.color}">
        <div class="unit-head"><b>Apartment ${u.num}</b><span class="chip ${u.status}">${STATUS_LABEL[u.status]}</span></div>
        <dl>
          <div><dt>Tower</dt><dd>${u.wing}</dd></div>
          <div><dt>Floor</dt><dd>${u.floor}</dd></div>
          <div><dt>Type</dt><dd>${rt.name} · ${rt.mn}</dd></div>
          <div><dt>Area</dt><dd>${u.area.toFixed(1)} m²</dd></div>
          <div><dt>Price</dt><dd>${fmtPrice(u.price)}</dd></div>
          <div><dt>Per m²</dt><dd>${fmtM2(u.perM2)}</dd></div>
        </dl>
      </div>`;
  }

  panel.innerHTML = `
    <button class="back" id="back">← City view</button>
    <div class="eyebrow">Residential · Ulaanbaatar</div>
    <h1>${BUILDING.name}</h1>
    <p class="lede">Twin towers joined by a glass atrium, steps from the State Circus on Narny Road.</p>
    <div class="stats">
      <div><b>${t.floors}</b><span>floors</span></div>
      <div><b>${t.units}</b><span>apartments*</span></div>
      <div><b>${t.available}</b><span>available</span></div>
    </div>
    <h2>Room options <small>pick one to light it up on the facade</small></h2>
    <div class="types">${types}</div>
    <div class="legend">
      <span><i class="lg bright"></i>Available</span>
      <span><i class="lg dim"></i>Reserved</span>
      <span><i class="lg off"></i>Sold</span>
    </div>
    <h2>Apartment</h2>
    ${unit}
    <footer>*Floors, areas, prices and availability are sample data for the demo.</footer>`;

  panel.querySelector('#back').onclick = onBack;
  panel.querySelectorAll('.type').forEach((b) => (b.onclick = () => onType(b.dataset.type)));
}

export function showTip(html, x, y) {
  tip.innerHTML = html;
  const w = tip.offsetWidth;
  const left = x + 16 + w > innerWidth - 8 ? x - w - 16 : x + 16; // flip to the left near the edge
  tip.style.transform = `translate(${left}px, ${y + 16}px)`;
  tip.classList.add('on');
}
export function hideTip() {
  tip.classList.remove('on');
}

export function unitTipHTML(u) {
  const rt = TYPE_BY_ID[u.type];
  return `<b>Apt ${u.num}</b> · ${rt.name} (${rt.mn})<br>${u.area.toFixed(1)} m² · ${fmtPrice(u.price)}
          <span class="chip ${u.status}">${STATUS_LABEL[u.status]}</span>`;
}
