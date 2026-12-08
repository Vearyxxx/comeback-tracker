// Schlanke SVG-Diagramme ohne externe Bibliothek (funktioniert offline).
// Leere Werte (null) werden nicht gezeichnet und unterbrechen die Linie.
// Antippen / Ziehen / Maus / Pfeiltasten zeigt den genauen Wert eines Punkts.

import { esc, fmtShort } from './utils.js';

const W = 340;
const H = 150;
const PL = 34;
const PR = 10;
const PT = 10;
const PB = 22;
let uid = 0;

function scale(values, refs, yMin, yMax) {
  const all = values.filter((v) => v != null).concat(refs.map((r) => r.y));
  let lo = yMin ?? Math.min(...all);
  let hi = yMax ?? Math.max(...all);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.12;
  if (yMin == null) lo -= pad;
  if (yMax == null) hi += pad;
  return { lo, hi };
}

/** Kurzbeschreibung für VoiceOver: Anzahl, Spanne, letzter Wert */
function summary(labels, values, fmt, labelFmt) {
  const idx = values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (!idx.length) return 'Keine Werte';
  const vs = idx.map((i) => values[i]);
  const last = idx.at(-1);
  return `${idx.length} Werte, kleinster ${fmt(Math.min(...vs))}, größter ${fmt(Math.max(...vs))}, zuletzt ${fmt(values[last])} (${labelFmt(labels[last])}). Antippen zeigt einzelne Werte.`;
}

/**
 * @param {{labels:string[], values:(number|null)[], color?:string, refs?:{y:number,label:string}[],
 *          yMin?:number, yMax?:number, fmt?:(v:number)=>string, labelFmt?:(s:string)=>string}} o
 */
export function lineChart(o) {
  const { labels, values, color = 'var(--accent)', refs = [], fmt = (v) => Math.round(v), labelFmt = fmtShort } = o;
  if (!values.some((v) => v != null)) return '<div class="chart-empty">Keine Werte im Zeitraum</div>';
  const { lo, hi } = scale(values, refs, o.yMin, o.yMax);
  const n = labels.length;
  const x = (i) => PL + (n === 1 ? (W - PL - PR) / 2 : (i * (W - PL - PR)) / (n - 1));
  const y = (v) => PT + ((hi - v) * (H - PT - PB)) / (hi - lo);
  const id = `cg${++uid}`;

  // Linie und dezente Fläche darunter, je zusammenhängendem Abschnitt
  let path = '';
  let area = '';
  let seg = [];
  const flush = () => {
    if (seg.length > 1) area += `M${seg[0][0]},${H - PB}L${seg.map((p) => p.join(',')).join('L')}L${seg.at(-1)[0]},${H - PB}Z`;
    seg = [];
  };
  values.forEach((v, i) => {
    if (v == null) { flush(); return; }
    const p = [x(i).toFixed(1), y(v).toFixed(1)];
    path += `${seg.length ? 'L' : 'M'}${p[0]},${p[1]}`;
    seg.push(p);
  });
  flush();

  const r = n > 45 ? 1.8 : 2.8;
  const dots = values.map((v, i) => (v == null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${r}" fill="${color}"/>`)).join('');
  const pts = values.map((v, i) => (v == null ? null : [+x(i).toFixed(1), +y(v).toFixed(1), `${labelFmt(labels[i])}: ${fmt(v)}`])).filter(Boolean);

  const refLines = refs.map((ref) => `
    <line x1="${PL}" x2="${W - PR}" y1="${y(ref.y)}" y2="${y(ref.y)}" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1"/>
    <text x="${W - PR}" y="${y(ref.y) - 3}" text-anchor="end" class="ct">${esc(ref.label)}</text>`).join('');

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-i" role="img" tabindex="0" aria-label="${esc(summary(labels, values, fmt, labelFmt))}" data-pts="${esc(JSON.stringify(pts))}">
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${grid(lo, hi, y, fmt)}
    ${refLines}
    ${area ? `<path d="${area}" fill="url(#${id})" stroke="none"/>` : ''}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    ${xLabels(labels, x, labelFmt)}
  </svg>`;
}

/** Balkendiagramm, optional mit Unterzeile pro Balken */
export function barChart({ labels, values, color = 'var(--accent)', fmt = (v) => v, labelFmt = fmtShort }) {
  if (!values.some((v) => v)) return '<div class="chart-empty">Keine Werte im Zeitraum</div>';
  const hi = Math.max(...values.map((v) => v || 0)) * 1.15 || 1;
  const n = labels.length;
  const slot = (W - PL - PR) / n;
  const bw = Math.min(28, slot * 0.6);
  const y = (v) => PT + ((hi - v) * (H - PT - PB)) / hi;
  const pts = [];
  const bars = values.map((v, i) => {
    if (!v) return '';
    const cx = PL + slot * i + slot / 2;
    pts.push([+cx.toFixed(1), +y(v).toFixed(1), `${labelFmt(labels[i])}: ${fmt(v)}`]);
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - PB - y(v)).toFixed(1)}" rx="4" fill="${color}"/>
      ${n <= 16 ? `<text x="${cx}" y="${y(v) - 3}" text-anchor="middle" class="ct">${esc(fmt(v))}</text>` : ''}`;
  }).join('');
  const x = (i) => PL + slot * i + slot / 2;
  const nz = values.map((v) => (v ? v : null));
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-i" role="img" tabindex="0" aria-label="${esc(summary(labels, nz, fmt, labelFmt))}" data-pts="${esc(JSON.stringify(pts))}">${grid(0, hi, y, (v) => Math.round(v))}${bars}${xLabels(labels, x, labelFmt, true)}</svg>`;
}

function grid(lo, hi, y, fmt) {
  return [hi, (hi + lo) / 2, lo].map((v) => `
    <line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/>
    <text x="${PL - 4}" y="${y(v) + 4}" text-anchor="end" class="ct">${esc(fmt(v))}</text>`).join('');
}

function xLabels(labels, x, labelFmt, all = false) {
  const n = labels.length;
  const idx = all && n <= 6 ? labels.map((_, i) => i) : [...new Set([0, Math.floor((n - 1) / 2), n - 1])];
  return idx.map((i) => {
    const anchor = all ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
    return `<text x="${x(i)}" y="${H - 6}" text-anchor="${anchor}" class="ct">${esc(labelFmt(labels[i]))}</text>`;
  }).join('');
}

// ---------- Werte-Anzeige beim Antippen ----------
const NS = 'http://www.w3.org/2000/svg';
const ptsOf = (svg) => {
  if (!svg._pts) { try { svg._pts = JSON.parse(svg.dataset.pts || '[]'); } catch { svg._pts = []; } }
  return svg._pts;
};

function showTip(svg, i) {
  const pts = ptsOf(svg);
  if (!pts.length) return;
  i = Math.max(0, Math.min(pts.length - 1, i));
  svg._tipIdx = i;
  const [px, py, text] = pts[i];
  let g = svg.querySelector('.ctip');
  if (!g) { g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'ctip'); g.setAttribute('aria-hidden', 'true'); svg.append(g); }
  const tw = Math.max(40, text.length * 6.3 + 14);
  const bx = Math.max(2, Math.min(W - tw - 2, px - tw / 2));
  const by = py - 32 < 0 ? py + 10 : py - 32;
  g.innerHTML = '';
  const mk = (tag, attrs, txt) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (txt != null) e.textContent = txt;
    g.append(e);
  };
  mk('line', { x1: px, x2: px, y1: PT, y2: H - PB, class: 'ctip-l' });
  mk('circle', { cx: px, cy: py, r: 4.5, class: 'ctip-c' });
  mk('rect', { x: bx, y: by, width: tw, height: 22, rx: 8, class: 'ctip-b' });
  mk('text', { x: bx + tw / 2, y: by + 15, 'text-anchor': 'middle', class: 'ctip-t' }, text);
}

function hideTip(svg) {
  svg?.querySelector('.ctip')?.remove();
  if (svg) svg._tipIdx = null;
}

function nearest(svg, clientX) {
  const pts = ptsOf(svg);
  const box = svg.getBoundingClientRect();
  const vx = ((clientX - box.left) * W) / box.width;
  let best = 0;
  pts.forEach((p, i) => { if (Math.abs(p[0] - vx) < Math.abs(pts[best][0] - vx)) best = i; });
  return best;
}

let active = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const svg = e.target.closest?.('svg.chart-i');
    if (active && active !== svg) hideTip(active);
    active = svg || null;
    if (svg) showTip(svg, nearest(svg, e.clientX));
  });
  document.addEventListener('pointermove', (e) => {
    const svg = e.target.closest?.('svg.chart-i');
    if (e.pointerType === 'mouse') {
      if (svg) { if (active && active !== svg) hideTip(active); active = svg; showTip(svg, nearest(svg, e.clientX)); }
      else if (active) { hideTip(active); active = null; }
    } else if (svg && svg === active) showTip(svg, nearest(svg, e.clientX));
  });
  document.addEventListener('keydown', (e) => {
    const svg = document.activeElement;
    if (!svg?.matches?.('svg.chart-i')) return;
    const n = ptsOf(svg).length;
    if (!n) return;
    const cur = svg._tipIdx ?? n;
    if (e.key === 'ArrowLeft') { e.preventDefault(); showTip(svg, cur - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); showTip(svg, svg._tipIdx == null ? n - 1 : cur + 1); }
    else if (e.key === 'Escape') hideTip(svg);
  });
  document.addEventListener('focusout', (e) => { if (e.target?.matches?.('svg.chart-i')) hideTip(e.target); });
}
