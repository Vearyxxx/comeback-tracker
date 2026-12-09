// „Zusammenhänge“: Welche deiner Werte schwanken gemeinsam?
// Reine Rechenfunktionen oben (testbar), Seite unten.
// Grundsätze:
//  - Nur Tage, an denen BEIDE Werte erfasst sind. Nichts wird geschätzt oder aufgefüllt.
//  - Angezeigt erst ab MIN_PAIRS Wertepaaren.
//  - Rangkorrelation (Spearman) – robust gegen Ausreißer und ohne Annahme einer geraden Linie.
//  - Ein Zusammenhang ist KEIN Beleg für Ursache und Wirkung. Das steht auf jeder Karte.

import { S } from './store.js';
import {
  $$, esc, isoDate, addDays, dateRange, fmtNum, fmtDate,
} from './utils.js';
import { scatterChart } from './charts.js';
import { mean, sessMinutes } from './insights.js';
import { dayTotals } from './nutrition.js';
import { incompleteReasons } from './foods.js';

export const MIN_PAIRS = 14;
export const NOT_CAUSAL = 'Ein Zusammenhang zeigt nur, dass zwei Werte gemeinsam schwanken – nicht, dass das eine das andere verursacht.';

// ---------- Statistik ----------
/** Ränge mit Mittelwert bei Gleichstand (1-basiert) */
export function ranks(a) {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avgRank;
    i = j + 1;
  }
  return r;
}
export function pearson(x, y) {
  const n = x.length;
  if (n < 3) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  if (!sxx || !syy) return null; // ein Wert ändert sich nie → keine Aussage möglich
  return sxy / Math.sqrt(sxx * syy);
}
/** Spearman-Rangkorrelation ρ (−1 … +1); null bei < 3 Paaren oder konstanten Werten */
export const spearman = (x, y) => pearson(ranks(x), ranks(y));

/** Stärke in Worten (übliche grobe Einteilung für |ρ|) */
export function strength(rho) {
  const a = Math.abs(rho ?? 0);
  if (a < 0.1) return { key: 'none', label: 'kein erkennbarer' };
  if (a < 0.3) return { key: 'weak', label: 'schwacher' };
  if (a < 0.5) return { key: 'mid', label: 'mittlerer' };
  return { key: 'strong', label: 'deutlicher' };
}
/** Aussagekraft nach Anzahl der Paare */
export const reliability = (n) => (n >= 60 ? 'gut' : n >= 30 ? 'mittel' : 'gering');

// ---------- Datenquellen ----------
/** Trainingsminuten pro Tag aus den eingetragenen Einheiten (Kraft, Cardio, HIIT, …) */
export function loadByDay(sessions) {
  const m = {};
  for (const s of sessions) {
    const min = sessMinutes(s);
    m[s.date] = (m[s.date] || 0) + (min ?? 0);
  }
  return m;
}

/**
 * Wert eines Merkmals an einem Tag.
 * 'load' = Trainingsminuten. Ein Tag ohne Einheit zählt nur dann als 0 Minuten, wenn an dem Tag
 * etwas anderes erfasst wurde (Tages-Check) – sonst wissen wir nicht, ob trainiert wurde.
 */
function valueOf(days, load, key, date) {
  if (key === 'load') {
    if (load[date] != null) return load[date];
    return days[date] ? 0 : null;
  }
  const v = days[date]?.[key];
  return v == null || !Number.isFinite(v) ? null : v;
}

/** Wertepaare (x am Tag d, y am Tag d + lag) im Zeitraum */
export function pairs(days, sessions, { x, y, lag = 0 }, from, to) {
  const load = loadByDay(sessions);
  const out = [];
  for (const d of dateRange(from, to)) {
    const yd = addDays(d, lag);
    if (yd > to) continue;
    const a = valueOf(days, load, x, d);
    const b = valueOf(days, load, y, yd);
    if (a != null && b != null) out.push({ date: d, x: a, y: b });
  }
  return out;
}

// ---------- Die Paare ----------
const H = (v) => `${fmtNum(v / 60, 1)} h`;
// xs/ys = Satzbausteine für die Beschreibung
export const PAIRS = [
  { id: 'sleep-hrv', title: 'Schlaf und HRV', x: 'sleepMin', y: 'hrv', lag: 0, xl: 'Schlafdauer', yl: 'HRV', xs: 'mehr Schlaf', ys: 'deine HRV', fx: H, fy: (v) => `${Math.round(v)} ms` },
  { id: 'sleep-rhr', title: 'Schlaf und Ruhepuls', x: 'sleepMin', y: 'rhr', lag: 0, xl: 'Schlafdauer', yl: 'Ruhepuls', xs: 'mehr Schlaf', ys: 'dein Ruhepuls', fx: H, fy: (v) => `${Math.round(v)} bpm` },
  { id: 'sleep-mood', title: 'Schlaf und Befinden', x: 'sleepMin', y: 'mood', lag: 0, xl: 'Schlafdauer', yl: 'Befinden', xs: 'mehr Schlaf', ys: 'dein Befinden', fx: H, fy: (v) => fmtNum(v, 1) },
  { id: 'load-hrv', title: 'Trainingsbelastung und HRV am Folgetag', x: 'load', y: 'hrv', lag: 1, xl: 'Trainingsminuten', yl: 'HRV am Folgetag', xs: 'mehr Trainingsminuten', ys: 'deine HRV am Folgetag', fx: (v) => `${Math.round(v)} min`, fy: (v) => `${Math.round(v)} ms` },
  { id: 'load-rhr', title: 'Trainingsbelastung und Ruhepuls am Folgetag', x: 'load', y: 'rhr', lag: 1, xl: 'Trainingsminuten', yl: 'Ruhepuls am Folgetag', xs: 'mehr Trainingsminuten', ys: 'dein Ruhepuls am Folgetag', fx: (v) => `${Math.round(v)} min`, fy: (v) => `${Math.round(v)} bpm` },
  { id: 'load-pain', title: 'Trainingsbelastung und Knie am Folgetag', x: 'load', y: 'pain', lag: 1, xl: 'Trainingsminuten', yl: 'Knie-Schmerz am Folgetag', xs: 'mehr Trainingsminuten', ys: 'dein Knie-Schmerz am Folgetag', fx: (v) => `${Math.round(v)} min`, fy: (v) => fmtNum(v, 1) },
];
const BADGE = { none: 'kein', weak: 'schwach', mid: 'mittel', strong: 'deutlich' };
const fmtRho = (r) => `${r < 0 ? '−' : ''}${fmtNum(Math.abs(r), 2)}`;

/** Ergebnis eines Paars: { n, rho, strength, enough, points } */
export function analyzePair(days, sessions, def, from, to) {
  const p = pairs(days, sessions, def, from, to);
  const rho = p.length >= 3 ? spearman(p.map((q) => q.x), p.map((q) => q.y)) : null;
  return {
    def, n: p.length, rho, strength: strength(rho), reliability: reliability(p.length),
    enough: p.length >= MIN_PAIRS && rho != null, constant: p.length >= MIN_PAIRS && rho == null, points: p,
  };
}

/** Satz ohne Ursache-Wirkungs-Sprache */
export function describe(r) {
  const { def, rho } = r;
  if (r.strength.key === 'none') return `Kein erkennbarer Zusammenhang zwischen ${def.xl} und ${def.yl}.`;
  const dir = rho > 0 ? 'eher höher' : 'eher niedriger';
  return `An Tagen mit ${def.xs} war ${def.ys} ${dir} (${r.strength.label} Zusammenhang).`;
}

/**
 * Ernährung an Trainingstagen vs. trainingsfreien Tagen.
 * Nur Tage mit vollständig erfassten Mahlzeiten (nutritionOf(date).complete), damit fehlende Einträge
 * die Durchschnitte nicht nach unten ziehen. Ab je 5 Tagen pro Gruppe.
 */
export function nutritionVsTraining(days, sessions, from, to, nutritionOf) {
  const load = loadByDay(sessions);
  const train = []; const rest = []; let incomplete = 0;
  for (const d of dateRange(from, to)) {
    const nu = nutritionOf(d);
    if (!nu) continue;
    if (!nu.complete) { incomplete++; continue; }
    (load[d] != null ? train : rest).push(nu);
  }
  const stat = (list, k) => mean(list.map((x) => x[k]));
  const res = {
    train: { n: train.length, protein: stat(train, 'protein'), kcal: stat(train, 'kcal') },
    rest: { n: rest.length, protein: stat(rest, 'protein'), kcal: stat(rest, 'kcal') },
    incomplete,
  };
  res.enough = train.length >= 5 && rest.length >= 5;
  return res;
}

// ---------- Seite ----------
let period = 90;

function nutritionOf(d) {
  const t = dayTotals(d);
  if (!t.has) return null;
  const complete = t.fromDay || !incompleteReasons(S.meals.filter((m) => m.date === d)).length;
  return { protein: t.protein, kcal: t.kcal, complete };
}

export function render(root) {
  const today = isoDate();
  const from = addDays(today, -(period - 1));
  const results = PAIRS.map((def) => analyzePair(S.days, S.sessions, def, from, today));
  const nut = nutritionVsTraining(S.days, S.sessions, from, today, nutritionOf);
  const shown = results.filter((r) => r.enough).length;

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Zusammenhänge</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${[30, 90, 180, 365].map((n) => `<button class="chip ${period === n ? 'on' : ''}" data-p="${n}">${n < 365 ? `${n} T` : '1 Jahr'}</button>`).join('')}</div>
    </div>
    <p class="small">Welche deiner Werte schwanken gemeinsam? ${fmtDate(from)} bis heute · ${shown} von ${PAIRS.length} Paaren mit genug Daten.</p>
    <details class="small"><summary>So wird gerechnet</summary>
      <p class="small">Gezählt werden nur Tage, an denen <b>beide</b> Werte erfasst sind – nichts wird ergänzt. Die Stärke ist eine Rangkorrelation (Spearman, ρ von −1 bis +1): kein erkennbarer (|ρ| &lt; 0,1), schwacher (&lt; 0,3), mittlerer (&lt; 0,5), deutlicher Zusammenhang. Angezeigt wird erst ab ${MIN_PAIRS} Tagen. Aussagekraft: gering unter 30, mittel ab 30, gut ab 60 Tagen.</p>
      <p class="small">Trainingsbelastung = eingetragene Trainingsminuten des Tages. Ein Tag ohne Einheit zählt nur als 0 Minuten, wenn du an diesem Tag den Tages-Check ausgefüllt hast. Erholungswerte werden mit dem <b>Folgetag</b> verglichen.</p>
    </details>
    <p class="note-causal">ⓘ ${esc(NOT_CAUSAL)}</p>
  </section>

  ${results.map(pairCard).join('')}
  ${nutritionCard(nut)}
  <p class="muted tiny">Orientierung aus deinen eigenen Daten – keine medizinische Bewertung.</p>`;

  $$('[data-p]', root).forEach((b) => b.addEventListener('click', () => { period = Number(b.dataset.p); render(root); }));
}

function pairCard(r) {
  const { def } = r;
  const head = `<div class="row between"><h3>${esc(def.title)}</h3>${r.enough ? `<span class="corr-b ${r.strength.key}">${BADGE[r.strength.key]}</span>` : ''}</div>`;
  if (!r.enough) {
    return `<section class="card corr">${head}
      <p class="muted small">${r.constant ? `Ein Wert hat sich im Zeitraum nicht verändert (${r.n} Tage) – dann lässt sich kein Zusammenhang berechnen.` : `Noch zu wenig Daten: ${r.n} von ${MIN_PAIRS} Tagen mit beiden Werten (${esc(def.xl)} und ${esc(def.yl)}).`}</p>
      <div class="corr-bar" aria-hidden="true"><i data-w="${Math.round(Math.min(100, (r.n / MIN_PAIRS) * 100))}"></i></div>
    </section>`;
  }
  return `<section class="card corr">${head}
    <p class="small">${esc(describe(r))}</p>
    <p class="muted tiny">ρ = ${fmtRho(r.rho)} · ${r.n} Tage · Aussagekraft ${r.reliability}${def.lag ? ' · Erholungswert vom Folgetag' : ''}</p>
    <div class="chart">${scatterChart({ points: r.points.map((p) => ({ x: p.x, y: p.y, label: fmtDate(p.date) })), xLabel: def.xl, yLabel: def.yl, fmtX: def.fx, fmtY: def.fy })}</div>
    <p class="muted tiny">${esc(NOT_CAUSAL)}</p>
  </section>`;
}

function nutritionCard(nut) {
  const head = '<h3>Ernährung und Training</h3>';
  if (!nut.enough) {
    return `<section class="card corr">${head}
      <p class="muted small">Noch zu wenig Daten: je mindestens 5 Tage mit vollständig erfassten Mahlzeiten an Trainingstagen (jetzt ${nut.train.n}) und an trainingsfreien Tagen (jetzt ${nut.rest.n}).${nut.incomplete ? ` ${nut.incomplete} Tage mit unvollständigen Mahlzeiten wurden nicht gezählt.` : ''}</p>
    </section>`;
  }
  const row = (label, k, f) => {
    const a = nut.train[k]; const b = nut.rest[k];
    return `<tr><th>${label}</th><td>${a.avg != null ? f(a.avg) : '–'} <span class="muted tiny">n=${a.n}</span></td><td>${b.avg != null ? f(b.avg) : '–'} <span class="muted tiny">n=${b.n}</span></td></tr>`;
  };
  const dP = nut.train.protein.avg != null && nut.rest.protein.avg != null ? nut.train.protein.avg - nut.rest.protein.avg : null;
  return `<section class="card corr">${head}
    <table class="cmp"><thead><tr><th></th><th>Trainingstage</th><th>Ohne Training</th></tr></thead><tbody>
      ${row('Ø Eiweiß', 'protein', (v) => `${fmtNum(v, 0)} g`)}
      ${row('Ø kcal', 'kcal', (v) => fmtNum(v, 0))}
    </tbody></table>
    ${dP != null ? `<p class="small">An Trainingstagen hast du im Schnitt ${Math.abs(dP) < 5 ? 'etwa gleich viel' : `${fmtNum(Math.abs(dP), 0)} g ${dP > 0 ? 'mehr' : 'weniger'}`} Eiweiß gegessen.</p>` : ''}
    <p class="muted tiny">Nur Tage mit vollständig erfassten Mahlzeiten (${nut.train.n + nut.rest.n} Tage${nut.incomplete ? `, ${nut.incomplete} unvollständige nicht gezählt` : ''}). Nährwerte sind Schätzungen. ${esc(NOT_CAUSAL)}</p>
  </section>`;
}
