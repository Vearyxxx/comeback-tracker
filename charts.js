// Schlanke SVG-Diagramme ohne externe Bibliothek (funktioniert offline).
// Leere Werte (null) werden nicht gezeichnet und unterbrechen die Linie.

import { esc, fmtShort } from './utils.js';

const W = 340;
const H = 150;
const PL = 34;
const PR = 10;
const PT = 10;
const PB = 22;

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

  let path = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  const r = n > 45 ? 1.8 : 2.8;
  const dots = values.map((v, i) => (v == null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${r}" fill="${color}"/>`)).join('');

  const refLines = refs.map((ref) => `
    <line x1="${PL}" x2="${W - PR}" y1="${y(ref.y)}" y2="${y(ref.y)}" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1"/>
    <text x="${W - PR}" y="${y(ref.y) - 3}" text-anchor="end" class="ct">${esc(ref.label)}</text>`).join('');

  return `<svg viewBox="0 0 ${W} ${H}" role="img">
    ${grid(lo, hi, y, fmt)}
    ${refLines}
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
  const bars = values.map((v, i) => {
    if (!v) return '';
    const cx = PL + slot * i + slot / 2;
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - PB - y(v)).toFixed(1)}" rx="4" fill="${color}"/>
      <text x="${cx}" y="${y(v) - 3}" text-anchor="middle" class="ct">${esc(fmt(v))}</text>`;
  }).join('');
  const x = (i) => PL + slot * i + slot / 2;
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${grid(0, hi, y, (v) => Math.round(v))}${bars}${xLabels(labels, x, labelFmt, true)}</svg>`;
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
