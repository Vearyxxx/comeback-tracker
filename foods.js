// Ernährung, Teil 2: Einzelne Lebensmittel, eigene Lebensmittel-Liste, Favoriten, Trinkmenge,
// Vollständigkeit eines Tages, Wochen-/Monatsdurchschnitte und der Ernährungs-Verlauf.
// Es gibt bewusst keine eingebaute Nährwert-Datenbank: Werte kommen nur von dir oder aus der Claude-Schätzung.

import { S, setMeta, saveDay } from './store.js';
import {
  $, $$, esc, isoDate, addDays, dateRange, weekStart, fmtDate, fmtNum, avg, num, toast,
} from './utils.js';
import { lineChart, barChart } from './charts.js';

export const NUTRIENTS = [
  { k: 'protein', label: 'Eiweiß', short: 'E', unit: 'g' },
  { k: 'carbs', label: 'Kohlenhydrate', short: 'KH', unit: 'g' },
  { k: 'fat', label: 'Fett', short: 'F', unit: 'g' },
  { k: 'fiber', label: 'Ballaststoffe', short: 'Ba', unit: 'g' },
  { k: 'kcal', label: 'kcal', short: 'kcal', unit: '' },
];
const KEYS = NUTRIENTS.map((n) => n.k);
const MAIN_MEALS = ['Frühstück', 'Mittagessen', 'Abendessen'];
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

// =====================================================================
// Reine Funktionen (getestet in tests.js)
// =====================================================================

/** Gramm (bzw. ml) aus einer Mengenangabe lesen: „150 g“, „0,3 l“, „250 ml“ → Zahl oder null */
export function parseGrams(amount) {
  const m = String(amount || '').replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  return Math.round(u === 'kg' || u === 'l' ? n * 1000 : n);
}

/** Lebensmittel auf neue Menge umrechnen (proportional zur alten Menge) */
export function scaleItem(item, grams) {
  const old = item.grams ?? parseGrams(item.amount);
  if (!old || !(grams > 0)) return { ...item, grams: grams > 0 ? grams : item.grams };
  const f = grams / old;
  const out = { ...item, grams, amount: `${grams} g` };
  for (const k of KEYS) if (item[k] != null) out[k] = k === 'kcal' ? Math.round(item[k] * f) : r1(item[k] * f);
  return out;
}

/** Werte aus „pro 100 g“ und Menge berechnen */
export function fromPer100(per100, grams) {
  const out = {};
  for (const k of KEYS) if (per100?.[k] != null) out[k] = k === 'kcal' ? Math.round((per100[k] * grams) / 100) : r1((per100[k] * grams) / 100);
  return out;
}

/** Summe der Einzelposten; ein Wert bleibt null, wenn ihn kein Posten hat */
export function sumItems(items) {
  const out = {};
  for (const k of KEYS) {
    const v = (items || []).map((i) => i[k]).filter((x) => x != null);
    out[k] = v.length ? (k === 'kcal' ? Math.round(v.reduce((a, b) => a + b, 0)) : r1(v.reduce((a, b) => a + b, 0))) : null;
  }
  return out;
}

/** kcal aus Makros (4/4/9), wenn nicht angegeben */
export const kcalFrom = (o) => (o.protein != null || o.carbs != null || o.fat != null
  ? Math.round((o.protein || 0) * 4 + (o.carbs || 0) * 4 + (o.fat || 0) * 9) : null);

/** Unsicherheits-Spanne für kcal: aus Claudes Angabe (range_pct), sonst keine Spanne */
export function kcalRange(meal) {
  if (meal?.kcal == null || meal.rangePct == null) return null;
  const d = (meal.kcal * meal.rangePct) / 100;
  return { lo: Math.max(0, Math.round(meal.kcal - d)), hi: Math.round(meal.kcal + d), pct: meal.rangePct };
}

/**
 * Ist ein Ernährungstag unvollständig? Gründe als Liste (leer = vollständig).
 * Tageswerte (als Ganzes eingetragen) gelten als vollständig.
 * @param meals alle Einträge des Tages (inkl. kind: 'day')
 */
export function incompleteReasons(meals) {
  const day = meals.find((m) => m.kind === 'day');
  const list = meals.filter((m) => m.kind !== 'day');
  const hasV = (m) => m.protein != null || m.carbs != null || m.fat != null || m.kcal != null;
  if (day && hasV(day)) return [];
  if (!list.length) return ['nichts eingetragen'];
  const out = [];
  const noVals = list.filter((m) => !hasV(m)).length;
  if (noVals) out.push(`${noVals} ${noVals === 1 ? 'Mahlzeit' : 'Mahlzeiten'} ohne Werte`);
  const mains = new Set(list.map((m) => m.type).filter((t) => MAIN_MEALS.includes(t)));
  if (mains.size < 2) out.push(`nur ${mains.size} von 3 Hauptmahlzeiten`);
  return out;
}

/** Durchschnitt pro Tag über eine Liste von Tagessummen; n je Wert */
export function avgTotals(totals) {
  const out = {};
  for (const k of KEYS) {
    const v = totals.map((t) => t[k]).filter((x) => x != null);
    out[k] = { v: v.length ? avg(v) : null, n: v.length };
  }
  return out;
}

/** Zeiträume für die Übersicht: Kalenderwochen oder -monate rückwärts ab heute */
export function nutritionPeriods(kind, count, today = isoDate()) {
  const out = [];
  if (kind === 'week') {
    let ws = weekStart(today);
    for (let i = 0; i < count; i++) { out.push({ from: ws, to: addDays(ws, 6) < today ? addDays(ws, 6) : today, label: `KW ab ${fmtDate(ws, { day: '2-digit', month: '2-digit' })}` }); ws = addDays(ws, -7); }
  } else {
    let [y, m] = today.split('-').map(Number);
    for (let i = 0; i < count; i++) {
      const from = `${y}-${String(m).padStart(2, '0')}-01`;
      const last = new Date(y, m, 0).getDate();
      const end = `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
      out.push({ from, to: end < today ? end : today, label: new Date(y, m - 1, 15).toLocaleDateString('de-AT', { month: 'long', year: 'numeric' }) });
      m--; if (!m) { m = 12; y--; }
    }
  }
  return out;
}

// =====================================================================
// Eigene Lebensmittel & Favoriten (S.meta.foods, S.meta.mealFavs)
// =====================================================================
export const foodsList = () => S.meta.foods || [];
export const favList = () => S.meta.mealFavs || [];

/** Lebensmittel merken: Werte auf 100 g umrechnen (nur mit Gramm-Angabe möglich) */
export async function rememberFood(item) {
  const g = item.grams ?? parseGrams(item.amount);
  if (!g) throw new Error('Zum Merken braucht es eine Menge in g oder ml.');
  const per100 = {};
  for (const k of KEYS) if (item[k] != null) per100[k] = k === 'kcal' ? Math.round((item[k] * 100) / g) : r1((item[k] * 100) / g);
  const name = item.name.trim();
  const list = foodsList().filter((f) => f.name.toLowerCase() !== name.toLowerCase());
  await setMeta('foods', [...list, { name, per100, defGrams: g, added: isoDate() }].sort((a, b) => a.name.localeCompare(b.name, 'de')));
}
export async function forgetFood(name) {
  await setMeta('foods', foodsList().filter((f) => f.name !== name));
}

export async function saveFavorite(meal, name) {
  const fav = {
    id: `f-${Date.now().toString(36)}`, name: name || meal.desc?.slice(0, 40) || meal.type || 'Mahlzeit', type: meal.type, desc: meal.desc || '',
    items: structuredClone(meal.items || []),
  };
  for (const k of KEYS) if (meal[k] != null) fav[k] = meal[k];
  await setMeta('mealFavs', [...favList(), fav]);
  return fav;
}
export async function deleteFavorite(id) {
  await setMeta('mealFavs', favList().filter((f) => f.id !== id));
}

// =====================================================================
// Trinkmenge (im Tages-Eintrag gespeichert: day.water in ml)
// =====================================================================
export async function addWater(date, ml) {
  const d = structuredClone(S.days[date] || { date });
  const v = Math.max(0, (d.water || 0) + ml);
  d.water = v || null;
  await saveDay(d);
  return d.water;
}
export async function setWater(date, ml) {
  const d = structuredClone(S.days[date] || { date });
  d.water = ml > 0 ? Math.round(ml) : null;
  await saveDay(d);
}

export function waterCardHtml(date) {
  const w = S.days[date]?.water ?? null;
  const goal = S.meta.waterTarget ?? null;
  const pct = goal && w ? Math.min(100, Math.round((w / goal) * 100)) : 0;
  return `<section class="card water" id="water">
    <div class="row between"><h3>💧 Trinken</h3><span class="muted small">${w != null ? `${fmtNum(w / 1000, 2)} l` : 'noch nichts'}${goal ? ` von ${fmtNum(goal / 1000, 1)} l` : ''}</span></div>
    ${goal ? `<div class="wk-bar"><span style="width:${pct}%"></span></div>` : ''}
    <div class="row wrap gap-top">
      ${[250, 330, 500].map((ml) => `<button class="btn ghost sm" data-water="${ml}">+${ml} ml</button>`).join('')}
      ${w ? '<button class="btn ghost sm" data-water="-250" aria-label="250 ml abziehen">−250</button>' : ''}
    </div>
    <details class="gap-top"><summary class="small">Menge oder Ziel einstellen</summary>
      <div class="grid2">
        <div class="field"><label for="wTotal">Heute gesamt (ml)</label><input id="wTotal" inputmode="numeric" value="${w ?? ''}" placeholder="–"></div>
        <div class="field"><label for="wGoal">Ziel (ml, optional)</label><input id="wGoal" inputmode="numeric" value="${goal ?? ''}" placeholder="kein Ziel"></div>
      </div>
      <button class="btn ghost sm" id="wSave">Übernehmen</button>
    </details>
  </section>`;
}

export function bindWater(el, date, after) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-water]');
    if (b) { const v = await addWater(date, Number(b.dataset.water)); toast(`💧 ${fmtNum((v || 0) / 1000, 2)} l`); after(); return; }
    if (e.target.closest('#wSave')) {
      const t = num($('#wTotal', el).value);
      const g = num($('#wGoal', el).value);
      await setWater(date, t ?? 0);
      await setMeta('waterTarget', g > 0 ? Math.round(g) : null);
      toast('Gespeichert');
      after();
    }
  });
}

// =====================================================================
// Ernährungs-Verlauf: Historie, Durchschnitte, unvollständige Tage
// =====================================================================
let mode = 'week';
let onlyComplete = true;
let query = '';
let root;

export function renderHistory(el, deps) {
  root = el;
  drawHistory(deps);
}

function drawHistory({ dayTotals, mealsOf }) {
  const today = isoDate();
  const allDates = [...new Set(S.meals.map((m) => m.date))].sort().reverse();
  const complete = (d) => !incompleteReasons(S.meals.filter((m) => m.date === d)).length;
  const periods = nutritionPeriods(mode, mode === 'week' ? 8 : 6, today);
  const rows = periods.map((p) => {
    const ds = dateRange(p.from, p.to).filter((d) => S.meals.some((m) => m.date === d));
    const used = ds.filter((d) => dayTotals(d).has && (!onlyComplete || complete(d)));
    const water = dateRange(p.from, p.to).map((d) => S.days[d]?.water).filter((x) => x != null);
    return { ...p, logged: ds.length, used: used.length, a: avgTotals(used.map(dayTotals)), water: water.length ? avg(water) : null, waterN: water.length };
  });
  const last30 = dateRange(addDays(today, -29), today);
  const prot = last30.map((d) => (dayTotals(d).has && (!onlyComplete || complete(d)) ? dayTotals(d).protein ?? null : null));
  const waterSeries = last30.map((d) => S.days[d]?.water ?? null);
  const incomplete = allDates.slice(0, 60).map((d) => ({ d, why: incompleteReasons(S.meals.filter((m) => m.date === d)) })).filter((x) => x.why.length);
  const q = query.trim().toLowerCase();
  const hist = allDates.map((d) => ({ d, meals: mealsOf(d).filter((m) => !q || `${m.type} ${m.desc || ''} ${(m.items || []).map((i) => i.name).join(' ')}`.toLowerCase().includes(q)) }))
    .filter((x) => x.meals.length || (!q && dayTotals(x.d).fromDay));
  const f = (v, d = 0) => (v == null ? '–' : fmtNum(v, d));

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Ernährungs-Verlauf</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${[['week', 'Wochen'], ['month', 'Monate']].map(([k, l]) => `<button class="chip ${mode === k ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</div>
    </div>
    <a class="small muted" href="#/essen">‹ Zurück zu Essen</a>
    <label class="check"><input type="checkbox" id="onlyC" ${onlyComplete ? 'checked' : ''}> Nur vollständige Tage für Durchschnitte</label>
  </section>

  <section class="card">
    <h3>Ø pro Tag</h3>
    <div class="table-scroll"><table class="cmp period">
      <thead><tr><th></th><th>Tage</th><th>E g</th><th>KH g</th><th>F g</th><th>Ba g</th><th>kcal</th><th>💧 l</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><th>${esc(r.label)}</th><td>${r.used}/${r.logged}</td><td>${f(r.a.protein.v)}</td><td>${f(r.a.carbs.v)}</td><td>${f(r.a.fat.v)}</td><td>${f(r.a.fiber.v)}${r.a.fiber.n && r.a.fiber.n < r.used ? `<sup>${r.a.fiber.n}</sup>` : ''}</td><td>${f(r.a.kcal.v)}</td><td>${r.water != null ? f(r.water / 1000, 1) : '–'}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted tiny">Tage = in den Durchschnitt eingeflossen / mit Einträgen. Nicht erfasste Tage zählen nicht als 0. Hochgestellte Zahl = an so vielen Tagen war der Wert erfasst. Alle Nährwerte sind Schätzungen.</p>
  </section>

  <section class="card"><h3>Eiweiß pro Tag (30 Tage)</h3><div class="chart">${lineChart({ labels: last30, values: prot, color: 'var(--accent)' })}</div>
    <div class="muted small">${onlyComplete ? 'Nur vollständige Tage.' : 'Alle Tage mit Werten.'}</div></section>
  ${waterSeries.some((v) => v != null) ? `<section class="card"><h3>Trinken pro Tag (l)</h3><div class="chart">${barChart({ labels: last30.slice(-14), values: waterSeries.slice(-14).map((v) => (v == null ? 0 : v / 1000)), color: 'var(--blue)', fmt: (v) => fmtNum(v, 1) })}</div></section>` : ''}

  <section class="card">
    <h3>Unvollständige Tage <span class="muted small">${incomplete.length}</span></h3>
    ${incomplete.length ? `<ul class="notes">${incomplete.slice(0, 15).map((x) => `<li><a href="#/essen/${x.d}"><b>${esc(fmtDate(x.d))}</b> ${esc(x.why.join(', '))} ›</a></li>`).join('')}</ul>`
      : '<p class="muted small">Keine – alle Tage mit Einträgen sind vollständig.</p>'}
    <p class="muted tiny">Ein Tag gilt als unvollständig, wenn Mahlzeiten ohne Werte dabei sind oder weniger als 2 Hauptmahlzeiten eingetragen sind. Tageswerte (ganzer Tag) gelten als vollständig. Es ist nur ein Hinweis zum Nachtragen – keine Bewertung.</p>
  </section>

  <section class="card">
    <h3>Alle Mahlzeiten</h3>
    <input id="hq" type="search" placeholder="Suchen, z. B. Haferflocken" value="${esc(query)}" aria-label="Mahlzeiten durchsuchen">
    ${hist.length ? hist.slice(0, 60).map((x) => { const t = dayTotals(x.d); return `<div class="hist-day">
      <a class="row between" href="#/essen/${x.d}"><b>${esc(fmtDate(x.d))}</b><span class="muted small">${t.has ? `E ${f(t.protein)} · KH ${f(t.carbs)} · F ${f(t.fat)} g · ${f(t.kcal)} kcal${t.fromDay ? ' (Tageswerte)' : ''}` : 'ohne Werte'} ›</span></a>
      ${x.meals.map((m) => `<div class="small hist-meal">${esc(m.time || '')} <b>${esc(m.type || 'Mahlzeit')}</b> ${esc(m.desc || (m.items || []).map((i) => i.name).join(', '))}${m.protein != null ? ` <span class="muted">· E ${f(m.protein)} g</span>` : ''}</div>`).join('')}
    </div>`; }).join('') : '<p class="muted small">Keine Treffer.</p>'}
    ${hist.length > 60 ? `<p class="muted small">… ${hist.length - 60} weitere Tage. Alles steht auch im CSV-Export unter Mehr.</p>` : ''}
  </section>`;

  const deps = { dayTotals, mealsOf };
  $$('[data-mode]', root).forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; drawHistory(deps); }));
  $('#onlyC', root).addEventListener('change', (e) => { onlyComplete = e.target.checked; drawHistory(deps); });
  $('#hq', root).addEventListener('input', (e) => {
    query = e.target.value;
    clearTimeout(drawHistory.t);
    drawHistory.t = setTimeout(() => { drawHistory(deps); const i = $('#hq', root); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300);
  });
}
