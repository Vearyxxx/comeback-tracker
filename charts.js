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

/** Attribute für synchronisierte Diagramme (gleiche Datumsachse, gemeinsamer Cursor) */
function syncAttrs(sync, x0, dx, n, labels, labelFmt) {
  if (!sync) return '';
  return ` data-sync="${esc(sync)}" data-x0="${x0.toFixed(2)}" data-dx="${dx.toFixed(4)}" data-n="${n}" data-lbl="${esc(JSON.stringify(labels.map(labelFmt)))}"`;
}

/**
 * @param {{labels:string[], values:(number|null)[], color?:string, refs?:{y:number,label:string}[],
 *          band?:{lo:number,hi:number,label?:string}, sync?:string, height?:number,
 *          yMin?:number, yMax?:number, fmt?:(v:number)=>string, labelFmt?:(s:string)=>string}} o
 * band = persönlicher Normalbereich (dezent hinterlegt); sync = Gruppe für den gemeinsamen Cursor
 */
export function lineChart(o) {
  const { labels, values, color = 'var(--accent)', refs = [], band, sync, fmt = (v) => Math.round(v), labelFmt = fmtShort } = o;
  const axisFmt = o.axisFmt || fmt; // Achse ohne Einheit, damit sie auf schmalen Bildschirmen nicht abgeschnitten wird
  if (!values.some((v) => v != null)) return `<div class="chart-empty"${sync ? ` data-sync-empty="${esc(sync)}"` : ''}>Keine Werte im Zeitraum</div>`;
  const bandRefs = band && band.lo != null ? [{ y: band.lo }, { y: band.hi }] : [];
  const { lo, hi } = scale(values, [...refs, ...bandRefs], o.yMin, o.yMax);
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
  const pts = values.map((v, i) => (v == null ? null : [+x(i).toFixed(1), +y(v).toFixed(1), `${labelFmt(labels[i])}: ${fmt(v)}`, i])).filter(Boolean);

  const refLines = refs.map((ref) => `
    <line x1="${PL}" x2="${W - PR}" y1="${y(ref.y)}" y2="${y(ref.y)}" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1"/>
    <text x="${W - PR}" y="${y(ref.y) - 3}" text-anchor="end" class="ct">${esc(ref.label)}</text>`).join('');
  const bandRect = bandRefs.length ? `<rect class="cband" x="${PL}" y="${y(band.hi).toFixed(1)}" width="${W - PL - PR}" height="${Math.max(1, y(band.lo) - y(band.hi)).toFixed(1)}" fill="${color}" fill-opacity=".09"/>
    ${band.label ? `<text x="${PL + 4}" y="${(y(band.hi) + 10).toFixed(1)}" class="ct">${esc(band.label)}</text>` : ''}` : '';
  const desc = summary(labels, values, fmt, labelFmt) + (bandRefs.length ? ` Normalbereich ${fmt(band.lo)} bis ${fmt(band.hi)}.` : '');

  return `<svg viewBox="0 0 ${W} ${H}" class="chart-i" role="img" tabindex="0" aria-label="${esc(desc)}" data-pts="${esc(JSON.stringify(pts))}"${syncAttrs(sync, PL, n === 1 ? 0 : (W - PL - PR) / (n - 1), n, labels, labelFmt)}>
    <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${grid(lo, hi, y, axisFmt)}
    ${bandRect}
    ${refLines}
    ${area ? `<path d="${area}" fill="url(#${id})" stroke="none"/>` : ''}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    ${xLabels(labels, x, labelFmt)}
  </svg>`;
}

/** Balkendiagramm, optional mit Unterzeile pro Balken */
export function barChart({ labels, values, color = 'var(--accent)', fmt = (v) => v, labelFmt = fmtShort, sync }) {
  if (!values.some((v) => v)) return `<div class="chart-empty"${sync ? ` data-sync-empty="${esc(sync)}"` : ''}>Keine Werte im Zeitraum</div>`;
  const hi = Math.max(...values.map((v) => v || 0)) * 1.15 || 1;
  const n = labels.length;
  const slot = (W - PL - PR) / n;
  const bw = Math.min(28, slot * 0.6);
  const y = (v) => PT + ((hi - v) * (H - PT - PB)) / hi;
  const pts = [];
  const bars = values.map((v, i) => {
    if (!v) return '';
    const cx = PL + slot * i + slot / 2;
    pts.push([+cx.toFixed(1), +y(v).toFixed(1), `${labelFmt(labels[i])}: ${fmt(v)}`, i]);
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - PB - y(v)).toFixed(1)}" rx="4" fill="${color}"/>
      ${n <= 16 ? `<text x="${cx}" y="${y(v) - 3}" text-anchor="middle" class="ct">${esc(fmt(v))}</text>` : ''}`;
  }).join('');
  const x = (i) => PL + slot * i + slot / 2;
  const nz = values.map((v) => (v ? v : null));
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-i" role="img" tabindex="0" aria-label="${esc(summary(labels, nz, fmt, labelFmt))}" data-pts="${esc(JSON.stringify(pts))}"${syncAttrs(sync, PL + slot / 2, slot, n, labels, labelFmt)}>${grid(0, hi, y, (v) => Math.round(v))}${bars}${xLabels(labels, x, labelFmt, true)}</svg>`;
}

/** Mini-Verlauf ohne Achsen (Favoriten). Lücken unterbrechen die Linie. */
export function sparkline(values, color = 'var(--accent)') {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return '';
  const lo = Math.min(...v); const hi = Math.max(...v) === lo ? lo + 1 : Math.max(...v);
  const n = values.length;
  let d = ''; let pen = false;
  values.forEach((val, i) => {
    if (val == null) { pen = false; return; }
    const px = ((i / Math.max(1, n - 1)) * 96 + 2).toFixed(1);
    const py = (26 - ((val - lo) / (hi - lo)) * 22).toFixed(1);
    d += `${pen ? 'L' : 'M'}${px},${py}`; pen = true;
  });
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

/**
 * Streudiagramm für Zusammenhänge: ein Punkt pro Tag (x, y). Keine Ausgleichsgerade,
 * damit kein Ursache-Wirkungs-Eindruck entsteht.
 * @param {{points:{x:number,y:number,label:string}[], xLabel:string, yLabel:string, fmtX?:Function, fmtY?:Function, color?:string}} o
 */
export function scatterChart({ points, xLabel, yLabel, fmtX = (v) => Math.round(v), fmtY = (v) => Math.round(v), color = 'var(--accent)' }) {
  if (!points.length) return '<div class="chart-empty">Keine Wertepaare</div>';
  const H2 = 170; const PB2 = 30;
  const sx = scale(points.map((p) => p.x), [], undefined, undefined);
  const sy = scale(points.map((p) => p.y), [], undefined, undefined);
  // Beschriftung nur mit echten Werten (kleinster, mittlerer, größter) – keine Werte aus dem Rand-Abstand
  const xs = points.map((p) => p.x); const ys = points.map((p) => p.y);
  const tick = (a) => { const lo = Math.min(...a); const hi = Math.max(...a); return lo === hi ? [lo] : [lo, (lo + hi) / 2, hi]; };
  const x = (v) => PL + ((v - sx.lo) * (W - PL - PR)) / (sx.hi - sx.lo);
  const y = (v) => PT + ((sy.hi - v) * (H2 - PT - PB2)) / (sy.hi - sy.lo);
  const pts = points.map((p) => [+x(p.x).toFixed(1), +y(p.y).toFixed(1), `${p.label}: ${fmtX(p.x)} / ${fmtY(p.y)}`]).sort((a, b) => a[0] - b[0]);
  const dots = pts.map(([px, py]) => `<circle cx="${px}" cy="${py}" r="3.2" fill="${color}" fill-opacity=".55"/>`).join('');
  const yGrid = tick(ys).map((v) => `<line x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${PL - 4}" y="${y(v) + 4}" text-anchor="end" class="ct">${esc(fmtY(v))}</text>`).join('');
  const xTicks = tick(xs).map((v) => `<text x="${x(v)}" y="${H2 - PB2 + 14}" text-anchor="middle" class="ct">${esc(fmtX(v))}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H2}" class="chart-i scatter" role="img" tabindex="0" aria-label="${esc(`Streudiagramm, ${points.length} Tage: ${xLabel} (waagerecht) und ${yLabel} (senkrecht). Antippen zeigt einzelne Tage.`)}" data-pts="${esc(JSON.stringify(pts))}" data-h="${H2}">
    ${yGrid}${dots}${xTicks}
    <text x="${W - PR}" y="${H2 - 2}" text-anchor="end" class="ct">${esc(xLabel)} →</text>
  </svg>`;
}

/**
 * Ereignisleiste (z. B. Physio-Termine, Trainings) auf derselben Datumsachse wie lineChart.
 * @param {{labels:string[], events:{i:number,text:string,color?:string}[], sync?:string, labelFmt?:Function}} o
 */
export function eventStrip({ labels, events, sync, labelFmt = fmtShort }) {
  const H3 = 44; const n = labels.length;
  const x = (i) => PL + (n === 1 ? (W - PL - PR) / 2 : (i * (W - PL - PR)) / (n - 1));
  const pts = events.map((e) => [+x(e.i).toFixed(1), 18, `${labelFmt(labels[e.i])}: ${e.text}`, e.i]);
  const marks = events.map((e) => `<rect x="${(x(e.i) - 3).toFixed(1)}" y="10" width="6" height="16" rx="3" fill="${e.color || 'var(--accent)'}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H3}" class="chart-i strip" role="img" tabindex="0" aria-label="${esc(events.length ? `${events.length} Termine: ${events.map((e) => `${labelFmt(labels[e.i])} ${e.text}`).join(', ')}` : 'Keine Termine im Zeitraum')}" data-pts="${esc(JSON.stringify(pts))}" data-h="${H3}"${syncAttrs(sync, PL, n === 1 ? 0 : (W - PL - PR) / (n - 1), n, labels, labelFmt)}>
    <line x1="${PL}" x2="${W - PR}" y1="18" y2="18" stroke="var(--line)"/>${marks}
    ${events.length ? '' : `<text x="${W / 2}" y="38" text-anchor="middle" class="ct">keine Termine im Zeitraum</text>`}
  </svg>`;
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

const heightOf = (svg) => Number(svg.dataset.h) || H;

/** Zeichnet Cursor-Linie, Punkt und Wert-Etikett. text=null → nur Linie + „kein Wert“ */
function drawTip(svg, px, py, text) {
  const h = heightOf(svg);
  let g = svg.querySelector('.ctip');
  if (!g) { g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'ctip'); g.setAttribute('aria-hidden', 'true'); svg.append(g); }
  const tw = Math.max(40, text.length * 6.3 + 14);
  const bx = Math.max(2, Math.min(W - tw - 2, px - tw / 2));
  const by = py == null ? 2 : py - 32 < 0 ? py + 10 : py - 32;
  g.innerHTML = '';
  const mk = (tag, attrs, txt) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (txt != null) e.textContent = txt;
    g.append(e);
  };
  mk('line', { x1: px, x2: px, y1: PT, y2: h - (h === H ? PB : 4), class: 'ctip-l' });
  if (py != null) mk('circle', { cx: px, cy: py, r: 4.5, class: 'ctip-c' });
  mk('rect', { x: bx, y: by, width: tw, height: 22, rx: 8, class: `ctip-b${py == null ? ' empty' : ''}` });
  mk('text', { x: bx + tw / 2, y: by + 15, 'text-anchor': 'middle', class: 'ctip-t' }, text);
}

function showTip(svg, i) {
  const pts = ptsOf(svg);
  if (!pts.length) return;
  i = Math.max(0, Math.min(pts.length - 1, i));
  svg._tipIdx = i;
  const [px, py, text] = pts[i];
  drawTip(svg, px, py, text);
}

function hideTip(svg) {
  svg?.querySelector('.ctip')?.remove();
  if (svg) svg._tipIdx = null;
}

// ---------- Synchronisierte Diagramme: gleicher Tag in allen Diagrammen einer Gruppe ----------
const groupOf = (svg) => (svg?.dataset.sync ? [...document.querySelectorAll(`svg.chart-i[data-sync="${CSS.escape(svg.dataset.sync)}"]`)] : null);

/** Zeigt den Tag mit Datums-Index `idx` in einem Diagramm (Wert oder „kein Wert“) */
function showDay(svg, idx) {
  const n = Number(svg.dataset.n);
  idx = Math.max(0, Math.min(n - 1, idx));
  svg._day = idx;
  const pts = ptsOf(svg);
  const k = pts.findIndex((p) => p[3] === idx);
  if (k >= 0) { svg._tipIdx = k; drawTip(svg, pts[k][0], pts[k][1], pts[k][2]); return; }
  svg._tipIdx = null;
  let lbl = '';
  try { lbl = JSON.parse(svg.dataset.lbl || '[]')[idx] || ''; } catch { /* leer */ }
  drawTip(svg, Number(svg.dataset.x0) + idx * Number(svg.dataset.dx), null, `${lbl}: kein Wert`);
}
function syncTo(svg, clientX) {
  const box = svg.getBoundingClientRect();
  const vx = ((clientX - box.left) * W) / box.width;
  const dx = Number(svg.dataset.dx) || 1;
  const idx = Math.round((vx - Number(svg.dataset.x0)) / dx);
  groupOf(svg).forEach((s) => showDay(s, idx));
}
const hideGroup = (svg) => (groupOf(svg) || [svg]).forEach(hideTip);

function nearest(svg, clientX) {
  const pts = ptsOf(svg);
  const box = svg.getBoundingClientRect();
  const vx = ((clientX - box.left) * W) / box.width;
  let best = 0;
  pts.forEach((p, i) => { if (Math.abs(p[0] - vx) < Math.abs(pts[best][0] - vx)) best = i; });
  return best;
}

let active = null;
const show = (svg, clientX) => { if (svg.dataset.sync) syncTo(svg, clientX); else showTip(svg, nearest(svg, clientX)); };
const sameGroup = (a, b) => a && b && (a === b || (a.dataset.sync && a.dataset.sync === b.dataset.sync));
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const svg = e.target.closest?.('svg.chart-i');
    if (active && !sameGroup(active, svg)) hideGroup(active);
    active = svg || null;
    if (svg) show(svg, e.clientX);
  });
  document.addEventListener('pointermove', (e) => {
    const svg = e.target.closest?.('svg.chart-i');
    if (e.pointerType === 'mouse') {
      if (svg) { if (active && !sameGroup(active, svg)) hideGroup(active); active = svg; show(svg, e.clientX); }
      else if (active) { hideGroup(active); active = null; }
    } else if (svg && sameGroup(svg, active)) { active = svg; show(svg, e.clientX); }
  });
  document.addEventListener('keydown', (e) => {
    const svg = document.activeElement;
    if (!svg?.matches?.('svg.chart-i')) return;
    if (svg.dataset.sync) {
      const n = Number(svg.dataset.n);
      const cur = svg._day ?? n;
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (step) { e.preventDefault(); const idx = svg._day == null ? n - 1 : cur + step; groupOf(svg).forEach((s) => showDay(s, idx)); }
      else if (e.key === 'Escape') hideGroup(svg);
      return;
    }
    const n = ptsOf(svg).length;
    if (!n) return;
    const cur = svg._tipIdx ?? n;
    if (e.key === 'ArrowLeft') { e.preventDefault(); showTip(svg, cur - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); showTip(svg, svg._tipIdx == null ? n - 1 : cur + 1); }
    else if (e.key === 'Escape') hideTip(svg);
  });
  document.addEventListener('focusout', (e) => {
    if (!e.target?.matches?.('svg.chart-i')) return;
    if (sameGroup(e.target, e.relatedTarget)) return;
    hideGroup(e.target);
  });
}
