// Ernährung: Mahlzeiten mit Foto, sofortige Nährwert-Schätzung (optional per Claude), Tagessummen.

import {
  S, saveMeal, deleteMeal, addPhoto, getPhoto, getMeal, setMeta,
} from './store.js';
import {
  $, $$, esc, isoDate, addDays, fmtDate, fmtNum, num, toast, resizeImage,
} from './utils.js';
import { estimateMeal, aiAuth, validProxyUrl } from './ai.js';
import { ask, askText } from './common.js';
import { ring, animateGlance } from './glance.js';
import { shareCardHtml, bindShare } from './share.js';
import {
  parseGrams, scaleItem, sumItems, kcalFrom, kcalRange, incompleteReasons, foodsList, favList, rememberFood,
  saveFavorite, deleteFavorite, forgetFood, fromPer100, waterCardHtml, bindWater, renderHistory,
} from './foods.js';

const DQ = ['protein', 'carbs', 'fat', 'fiber', 'kcal'];
export const MEAL_TYPES = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack', 'Getränk'];

let root;
let date;
let mealType = null;
let editing = null;            // ID der Mahlzeit im Bearbeiten-Modus
const running = new Map();     // laufende Schätzungen: mealId → true
const errors = new Map();      // letzte Fehlermeldung je Mahlzeit
let urls = [];

const aiReady = () => !!aiAuth(S.meta) && S.meta.aiEnabled !== false;

function defaultType() {
  const h = new Date().getHours();
  return h < 10 ? 'Frühstück' : h < 15 ? 'Mittagessen' : h < 17 ? 'Snack' : 'Abendessen';
}

export const MACROS = [
  { k: 'protein', label: 'Eiweiß', em: '🥩', cls: 'mp' },
  { k: 'carbs', label: 'Kohlenhydrate', em: '🍚', cls: 'mc' },
  { k: 'fat', label: 'Fett', em: '🥑', cls: 'mf' },
];

/** Einzelne Mahlzeiten (ohne den Eintrag „Tageswerte“) */
export function mealsOf(d) {
  return S.meals.filter((m) => m.date === d && m.kind !== 'day').sort((a, b) => ((a.time || '') < (b.time || '') ? -1 : 1));
}

/** Tageswerte für den ganzen Tag (z. B. aus Claude übernommen) – liegen im Store „meals“ mit kind: 'day' */
export function dayEntry(d) {
  return S.meals.find((m) => m.date === d && m.kind === 'day') || null;
}

const hasVals = (m) => !!m && (m.protein != null || m.carbs != null || m.fat != null || m.kcal != null);

/** Gibt es für den Tag irgendetwas zum Essen? */
export const hasFood = (d) => mealsOf(d).length > 0 || hasVals(dayEntry(d));

/**
 * Tagessumme. Sind Tageswerte eingetragen, ersetzen sie die Summe der Mahlzeiten (sonst doppelt gezählt).
 * Sonst zählen nur Mahlzeiten mit Werten. `has` = es gibt Werte.
 */
export function dayTotals(d) {
  const list = mealsOf(d);
  const withVals = list.filter((m) => m.protein != null || m.carbs != null || m.fat != null);
  const day = dayEntry(d);
  if (hasVals(day)) {
    return {
      count: list.length, counted: withVals.length, has: true, fromDay: true, source: day.source,
      protein: day.protein ?? null, carbs: day.carbs ?? null, fat: day.fat ?? null, kcal: day.kcal ?? null, fiber: day.fiber ?? null,
    };
  }
  if (!withVals.length) return { count: list.length, counted: 0, has: false };
  const sum = (k) => withVals.reduce((n, m) => n + (m[k] || 0), 0);
  const fib = withVals.filter((m) => m.fiber != null);
  return {
    count: list.length, counted: withVals.length, has: true, protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'), kcal: sum('kcal'),
    fiber: fib.length ? fib.reduce((n, m) => n + m.fiber, 0) : null, fiberN: fib.length,
  };
}

/** Ziele: { protein: { goal, lo, hi }, …, kcal: { goal } } – goal = 100 % des Rings, lo–hi = Zielbereich */
export function targetsOf() {
  const t = S.meta.nutritionTargets || {};
  const r = S.meta.nutritionRanges || {};
  const o = { kcal: { goal: t.kcal ?? null }, fiber: t.fiber ?? null };
  for (const { k } of MACROS) {
    const goal = t[k] ?? null;
    const [lo, hi] = r[k] || [goal, goal];
    o[k] = { goal, lo: lo ?? goal, hi: hi ?? goal };
  }
  return o;
}

// ---------- Claude-Antwort lesen ----------
const NUM = String.raw`\d{1,3}(?:\.\d{3})+(?!\d)|\d+(?:[.,]\d+)?`;
const TOK = new RegExp(String.raw`(ballaststoff[a-zäöü]*|fib(?:er|re)(?![a-z])|eiwei(?:ß|ss)(?![a-zäöü])|proteine?(?![a-zäöü])|kohlenhydrat[a-z]*|carbs?(?![a-z])|\bKH\b|fett(?![a-zäöüß])|fat(?![a-z])|kcal|kalorien|energie|\b[EF](?=\s*:?\s*\d))|(${NUM})(?:\s*(?:–|-|bis)\s*(${NUM}))?\s*(kcal|kj|g|%)?(?![a-zäöüß])`, 'gi');
const TOTAL = /gesamt|summe|total|tagesbilanz|tageswert|ganze[nr]? tag|über den tag/i;

function keyOf(w) {
  const s = w.toLowerCase();
  if (s.startsWith('ballast') || s.startsWith('fib')) return 'fiber';
  if (s.startsWith('eiwei') || s.startsWith('protein') || s === 'e') return 'protein';
  if (s.startsWith('kohlen') || s.startsWith('carb') || s === 'kh') return 'carbs';
  if (s.startsWith('fett') || s === 'fat' || s === 'f') return 'fat';
  return 'kcal';
}
const toNum = (s) => (/^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s.replace(',', '.')));

function tokens(text) {
  const out = [];
  TOK.lastIndex = 0;
  let m;
  while ((m = TOK.exec(text))) {
    if (m[1]) { out.push({ key: keyOf(m[1]) }); continue; }
    const unit = (m[4] || '').toLowerCase();
    if (unit === 'kj' || unit === '%') { out.push({ skip: true }); continue; }
    const a = toNum(m[2]);
    const b = m[3] != null ? toNum(m[3]) : null;
    out.push({ n: b != null ? (a + b) / 2 : a, unit }); // Bereich „80–90 g“ → Mitte
  }
  return out;
}

/** Werte einer Zeile: Schlüsselwort und Zahl stehen direkt nebeneinander („Eiweiß: 85 g“ oder „85 g Eiweiß“) */
function lineVals(text) {
  const t = tokens(text);
  const out = {};
  const used = new Set();
  const iKey = t.findIndex((x) => x.key);
  const iNum = t.findIndex((x) => x.n != null);
  const keyFirst = iKey !== -1 && (iNum === -1 || iKey < iNum);
  const fits = (x, key) => x && x.n != null && !used.has(x) && (key === 'kcal' ? x.unit !== 'g' : x.unit !== 'kcal');
  t.forEach((x, i) => {
    if (!x.key) return;
    const pick = (keyFirst ? [t[i + 1], t[i - 1]] : [t[i - 1], t[i + 1]]).find((c) => fits(c, x.key));
    if (pick) { used.add(pick); if (out[x.key] == null) out[x.key] = pick.n; }
  });
  t.forEach((x) => { if (x.unit === 'kcal' && !used.has(x) && out.kcal == null) out.kcal = x.n; });
  return out;
}

/**
 * Liest Eiweiß, Kohlenhydrate, Fett und kcal aus einer eingefügten Claude-Antwort.
 * Bevorzugt eine Gesamt-/Tagessumme; ohne Summe werden mehrere Einträge addiert.
 * Gibt { protein, carbs, fat, kcal, mode, n } zurück – fehlende Werte bleiben undefined.
 */
export function parseNutrition(text) {
  const lines = String(text || '')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')                 // Uhrzeiten
    .replace(/\b\d{1,2}\.\d{1,2}\.(?:\d{2,4})?/g, ' ')  // Datumsangaben
    .split('\n');
  let header = null;
  const rows = lines.map((line) => {
    let vals;
    if (line.includes('|')) {                            // Markdown-Tabelle
      if (/^[\s|:-]+$/.test(line)) return { vals: {}, total: false };
      const cells = line.split('|').map((c) => c.trim());
      const keys = cells.map((c) => { const tk = tokens(c); return tk.some((x) => x.n != null) ? null : tk.find((x) => x.key)?.key || null; });
      if (keys.filter(Boolean).length >= 2) { header = keys; return { vals: {}, total: false }; }
      if (header) {
        vals = {};
        cells.forEach((c, i) => { const k = header[i]; const n = tokens(c).find((x) => x.n != null)?.n; if (k && n != null && vals[k] == null) vals[k] = n; });
      }
    } else if (line.trim()) header = null;
    if (!vals || !Object.keys(vals).length) vals = lineVals(line);
    return { vals, total: TOTAL.test(line) };
  });

  const cnt = (o) => ['protein', 'carbs', 'fat', 'kcal', 'fiber'].filter((k) => o[k] != null).length;
  const round = (o) => {
    const r = {};
    for (const k of ['protein', 'carbs', 'fat', 'fiber']) if (o[k] != null) r[k] = Math.round(o[k] * 10) / 10;
    if (o.kcal != null) r.kcal = Math.round(o.kcal);
    return r;
  };

  // 1) Gesamt-/Tagessumme – von unten nach oben, die letzte mit mindestens 2 Werten gewinnt
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!rows[i].total) continue;
    const out = {};
    for (let j = i; j < Math.min(rows.length, i + 8); j++) {
      if (j > i && rows[j].total) break;
      for (const [k, v] of Object.entries(rows[j].vals)) if (out[k] == null) out[k] = v;
      if (cnt(out) === 5) break;
    }
    if (cnt(out) >= 2) return { ...round(out), mode: 'total', n: 1 };
  }

  // 2) Keine Summe: einzelne Werte übernehmen, mehrere addieren
  const per = { protein: [], carbs: [], fat: [], kcal: [], fiber: [] };
  rows.forEach((r) => Object.entries(r.vals).forEach(([k, v]) => per[k].push(v)));
  const n = Math.max(...Object.values(per).map((a) => a.length));
  if (!n) return { mode: 'none', n: 0 };
  const out = {};
  for (const [k, a] of Object.entries(per)) if (a.length) out[k] = a.reduce((x, y) => x + y, 0);
  return { ...round(out), mode: n > 1 ? 'sum' : 'single', n };
}

// ---------- Einzelne Lebensmittel (Baukasten beim Hinzufügen und beim Bearbeiten) ----------
let draftItems = [];  // Lebensmittel für eine neue Mahlzeit
let editItems = null; // Lebensmittel der Mahlzeit im Bearbeiten-Modus
let builderOpen = false;

const IKEYS = [['protein', 'E'], ['carbs', 'KH'], ['fat', 'F'], ['fiber', 'Ba'], ['kcal', 'kcal']];
const vStr = (v) => (v == null ? '' : String(v).replace('.', ','));

function itemRow(it, i) {
  return `<div class="item-row" data-i="${i}">
    <div class="row"><input data-k="name" value="${esc(it.name || '')}" placeholder="Lebensmittel" aria-label="Lebensmittel">
      <input data-k="grams" class="g" inputmode="numeric" value="${vStr(it.grams ?? parseGrams(it.amount))}" placeholder="g" aria-label="Menge in g oder ml">
      <button class="x" data-irm aria-label="Lebensmittel entfernen">×</button></div>
    <div class="item-vals">${IKEYS.map(([k, l]) => `<label>${l}<input data-k="${k}" inputmode="decimal" value="${vStr(it[k])}" placeholder="–"></label>`).join('')}
      <button class="link small" data-imem title="In meine Lebensmittel übernehmen (Werte je 100 g)">merken</button></div>
  </div>`;
}
const builderRow = itemRow;

function sumLine(s) {
  return `Summe: E ${fmtNum(s.protein, 0)} · KH ${fmtNum(s.carbs, 0)} · F ${fmtNum(s.fat, 0)} · Ba ${fmtNum(s.fiber, 0)} g · ${fmtNum(s.kcal ?? kcalFrom(s), 0)} kcal`;
}

/** Eingaben in Lebensmittel-Zeilen übernehmen; Menge ändern rechnet die Werte mit um */
function bindItems(box, items, redraw, onSum) {
  box.addEventListener('change', (e) => {
    const row = e.target.closest('.item-row');
    const k = e.target.dataset.k;
    if (!row || !k) return;
    const i = Number(row.dataset.i);
    if (k === 'name') items[i].name = e.target.value.trim();
    else if (k === 'grams') {
      const g = num(e.target.value);
      const hasVals = IKEYS.some(([key]) => items[i][key] != null);
      items[i] = hasVals && (items[i].grams ?? parseGrams(items[i].amount)) ? scaleItem(items[i], g) : { ...items[i], grams: g, amount: g ? `${g} g` : '' };
      redraw();
      return;
    } else items[i][k] = num(e.target.value);
    onSum?.();
  });
  box.addEventListener('click', async (e) => {
    const row = e.target.closest('.item-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.closest('[data-irm]')) { items.splice(i, 1); redraw(); }
    if (e.target.closest('[data-imem]')) {
      try {
        if (!items[i].name) throw new Error('Bitte zuerst einen Namen eintragen.');
        await rememberFood(items[i]);
        toast(`„${items[i].name}“ gemerkt`);
      } catch (err) { toast(err.message); }
    }
  });
}

/** Werte einer Mahlzeit aus ihren Lebensmitteln (kcal fehlt → aus Makros) */
function totalsFromItems(items) {
  const s = sumItems(items.map((it) => ({ ...it, kcal: it.kcal ?? kcalFrom(it) })));
  return s;
}

function latestWeight(d) {
  return Object.values(S.weeks).filter((w) => (w.date || w.week) <= d).sort((a, b) => (a.week < b.week ? 1 : -1))[0]?.weight ?? null;
}

export function render(el, d) {
  root = el;
  date = d && d <= isoDate() ? d : isoDate();
  mealType = mealType || defaultType();
  editing = null;
  editItems = null;
  keepDesc = '';
  draw();
}

/** Ernährungs-Verlauf (#/essen/verlauf) */
export const renderHistoryPage = (el) => renderHistory(el, { dayTotals, mealsOf });

let keepDesc = '';

async function draw() {
  const typed = $('#mdesc', root);
  if (typed) keepDesc = typed.value; // Eingabe nicht verlieren, wenn eine Schätzung fertig wird
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  const isToday = date === isoDate();
  const meals = mealsOf(date);
  const t = dayTotals(date);
  const kg = latestWeight(date);
  const tg = targetsOf();
  const day = dayEntry(date);
  const srcText = t.fromDay ? `Tageswerte${t.source === 'claude' ? ' aus Claude' : ''}${t.counted ? ' (ersetzen die Mahlzeiten-Summe)' : ''}`
    : t.has ? `${t.counted} von ${t.count} ${t.count === 1 ? 'Mahlzeit' : 'Mahlzeiten'} mit Werten` : '';
  const dv = (k) => (day?.[k] != null ? String(day[k]).replace('.', ',') : '');
  const incomplete = incompleteReasons(S.meals.filter((m) => m.date === date));
  const favs = favList();
  const foods = foodsList();

  const photos = {};
  for (const m of meals) {
    if (m.photoId == null) continue;
    const p = await getPhoto(m.photoId);
    if (p?.blob) { photos[m.id] = URL.createObjectURL(p.blob); urls.push(photos[m.id]); }
  }

  root.innerHTML = `
  <section class="card">
    <div class="row between">
      <button class="btn ghost sm" data-nav="-1" aria-label="Vortag">‹</button>
      <div class="center grow">
        <div class="h2">${isToday ? 'Heute' : esc(fmtDate(date, { weekday: 'long' }))}</div>
        <input type="date" id="d" value="${date}" max="${isoDate()}" class="date-inline" aria-label="Datum">
      </div>
      <button class="btn ghost sm" data-nav="1" ${isToday ? 'disabled' : ''} aria-label="Folgetag">›</button>
    </div>
  </section>

  <section class="card totals" id="totals">
    <div class="row between"><h3>Tagesziele</h3><span class="muted small">${esc(srcText)}</span></div>
    <div class="rings">${MACROS.map((M) => macroRing(M, t[M.k] ?? null, tg[M.k])).join('')}</div>
    <div class="kcal-line">${t.kcal != null ? `🔥 <b>${fmtNum(Math.round(t.kcal), 0)}</b> kcal${tg.kcal.goal ? ` <span class="muted">von ${fmtNum(tg.kcal.goal, 0)}</span>` : ''}` : '<span class="muted">🔥 kcal: noch keine Werte</span>'}
      ${kg && t.protein != null ? `<span class="muted small"> · Eiweiß ${fmtNum(t.protein / kg, 1)} g/kg (bei ${fmtNum(kg, 1)} kg)</span>` : ''}</div>
    ${t.fiber != null || tg.fiber ? `<div class="small fiber-line">🌾 Ballaststoffe <b>${t.fiber != null ? fmtNum(t.fiber, 0) : '–'} g</b>${tg.fiber ? ` <span class="muted">· Orientierung ${tg.fiber} g</span>` : ''}${t.fiberN != null && t.fiberN < t.counted ? ` <span class="muted">(aus ${t.fiberN} von ${t.counted} Mahlzeiten)</span>` : ''}</div>` : ''}
    <div class="muted small">${t.has ? 'Schätzwerte, keine exakten Messungen.' : t.count ? 'Noch keine Werte – Schätzung läuft, oder unten Tageswerte eintragen.' : 'Noch nichts eingetragen.'}</div>
    ${incomplete.length && (t.count || t.fromDay) ? `<div class="small hint-line">📝 Unvollständig: ${esc(incomplete.join(', '))}</div>` : ''}
    <a class="btn ghost sm block" href="#/essen/verlauf">📈 Verlauf, Durchschnitte & alle Mahlzeiten</a>
  </section>

  ${waterCardHtml(date)}

  <section class="card" id="dayq">
    <h3>Tageswerte eintragen <span class="muted small">ganzer Tag auf einmal</span></h3>
    <button class="btn block" id="cclip">📋 Claude-Antwort einfügen &amp; speichern</button>
    <details class="gap-top" ${day ? 'open' : ''}>
      <summary class="small">Text einfügen oder Werte von Hand eintragen</summary>
      <label class="lbl" for="cpaste">Claude-Antwort</label>
      <textarea id="cpaste" rows="3" placeholder="Antwort von Claude hier einfügen – Eiweiß, Kohlenhydrate, Fett und kcal werden automatisch erkannt"></textarea>
      <div class="small" id="chint" aria-live="polite"></div>
      <div class="grid4 gap-top">
        ${[['protein', 'Eiweiß g'], ['carbs', 'KH g'], ['fat', 'Fett g'], ['fiber', 'Ballastst. g'], ['kcal', 'kcal']].map(([k, l]) => `<div class="field"><label for="dq-${k}">${l}</label>
          <input id="dq-${k}" data-dq="${k}" inputmode="${k === 'kcal' ? 'numeric' : 'decimal'}" value="${dv(k)}" placeholder="–"></div>`).join('')}
      </div>
      <div class="row wrap gap-top">
        <button class="btn sm" id="dsave">✓ Tageswerte speichern</button>
        ${day ? '<button class="btn ghost sm" id="ddel">Tageswerte löschen</button>' : ''}
      </div>
    </details>
    <p class="muted small">Tageswerte ersetzen für diesen Tag die Summe der einzelnen Mahlzeiten. Leere Felder bleiben leer; kcal leer = aus Eiweiß/KH/Fett berechnet.</p>
  </section>

  <section class="card">
    <h3>Mahlzeit hinzufügen</h3>
    <div class="chips" id="mtype">${MEAL_TYPES.map((x) => `<button class="chip ${mealType === x ? 'on' : ''}" data-v="${x}">${x}</button>`).join('')}</div>
    <label class="lbl" for="mdesc">Beschreibung <span class="muted">(optional, verbessert die Schätzung)</span></label>
    <textarea id="mdesc" rows="2" placeholder="z. B. 2 Scheiben Vollkornbrot mit Butter und 1 Ei, 300 ml Milch">${esc(keepDesc)}</textarea>
    <div class="grid2 gap-top">
      <label class="btn filebtn">📷 Foto<input id="mfile" type="file" accept="image/*" multiple hidden></label>
      <button class="btn ghost" id="mtext">Nur Text</button>
    </div>
    <p class="muted small">${aiReady() ? '✨ Nährwerte werden nach dem Speichern automatisch von Claude geschätzt.' : 'Automatische Schätzung ist nicht eingerichtet (siehe unten). Werte kannst du manuell eintragen.'}</p>
    ${favs.length ? `<span class="lbl">⭐ Favorit eintragen</span>
      <div class="chips" id="favs">${favs.map((f) => `<button class="chip" data-fav="${esc(f.id)}" title="${esc(f.desc || '')}">${esc(f.name)}${f.protein != null ? ` <small class="muted">E ${fmtNum(f.protein, 0)}</small>` : ''}</button>`).join('')}</div>` : ''}
    <details class="gap-top" id="builder" ${builderOpen || draftItems.length ? 'open' : ''}>
      <summary class="small"><b>Lebensmittel einzeln erfassen</b> <span class="muted">mit Menge und Werten</span></summary>
      <div id="bItems">${draftItems.map((it, i) => builderRow(it, i)).join('')}</div>
      ${foods.length ? `<div class="row wrap gap-top"><select id="bFood" aria-label="Gemerktes Lebensmittel"><option value="">Gemerktes Lebensmittel …</option>${foods.map((f, i) => `<option value="${i}">${esc(f.name)}</option>`).join('')}</select>
        <input id="bGrams" inputmode="numeric" placeholder="g" aria-label="Menge in g" style="width:80px"><button class="btn ghost sm" id="bAddFood">+ Hinzufügen</button></div>` : ''}
      <button class="btn ghost sm gap-top" id="bAddRow">+ Lebensmittel von Hand</button>
      ${draftItems.length ? `<div class="small gap-top" id="bSum">${sumLine(sumItems(draftItems))}</div>
        <button class="btn block gap-top" id="bSave">Als ${esc(mealType)} speichern</button>` : ''}
      <p class="muted tiny">Werte pro Lebensmittel aus der Packung oder einer Nährwerttabelle. Mit „merken“ landet ein Lebensmittel in deiner eigenen Liste (Werte je 100 g) – die App enthält keine eigene Nährwert-Datenbank.</p>
    </details>
  </section>

  ${meals.map((m) => mealCard(m, photos[m.id])).join('') || ''}

  ${shareCardHtml(date)}

  ${favs.length || foods.length ? `<section class="card"><details><summary><b>Favoriten & Lebensmittel verwalten</b> <span class="muted small">${favs.length} ⭐ · ${foods.length} Lebensmittel</span></summary>
    ${favs.length ? `<span class="lbl">Favoriten</span><ul class="notes">${favs.map((f) => `<li class="row between"><span>${esc(f.name)} <span class="muted small">${f.protein != null ? `E ${fmtNum(f.protein, 0)} · KH ${fmtNum(f.carbs, 0)} · F ${fmtNum(f.fat, 0)} g` : ''}</span></span><button class="x" data-favdel="${esc(f.id)}" aria-label="Favorit ${esc(f.name)} löschen">×</button></li>`).join('')}</ul>` : ''}
    ${foods.length ? `<span class="lbl">Meine Lebensmittel (je 100 g)</span><ul class="notes">${foods.map((f) => `<li class="row between"><span>${esc(f.name)} <span class="muted small">E ${fmtNum(f.per100.protein, 1)} · KH ${fmtNum(f.per100.carbs, 1)} · F ${fmtNum(f.per100.fat, 1)}${f.per100.fiber != null ? ` · Ba ${fmtNum(f.per100.fiber, 1)}` : ''} g · ${fmtNum(f.per100.kcal, 0)} kcal</span></span><button class="x" data-fooddel="${esc(f.name)}" aria-label="${esc(f.name)} löschen">×</button></li>`).join('')}</ul>` : ''}
  </details></section>` : ''}

  <section class="card">
    <details ${aiAuth(S.meta) ? '' : 'open'}>
      <summary><b>Automatische Schätzung (Claude)</b> ${aiReady() ? `<span class="ok-badge">aktiv${aiAuth(S.meta).mode === 'proxy' ? ' · über Proxy' : ''}</span>` : '<span class="muted small">nicht aktiv</span>'}</summary>
      <p class="small">Die Schätzung nutzt die Claude API mit deinem eigenen Zugang (API-Schlüssel oder eigener Proxy). Pro Mahlzeit werden <b>nur das Foto und die Beschreibung</b> an Anthropic gesendet – keine Knie-, Trainings- oder Garmin-Daten. Kosten: ca. 1–3 Cent pro Foto, abgerechnet über dein API-Konto.</p>
      <p class="small muted">Schlüssel erstellen: console.anthropic.com → API Keys (eigenes Konto, Guthaben aufladen). Der Schlüssel bleibt nur auf diesem Gerät und wird nicht ins Backup geschrieben.</p>
      <details class="keysafe">
        <summary class="small"><b>Wie sicher ist der Schlüssel hier?</b></summary>
        <p class="small">Ehrlich: <b>nicht vollständig geschützt.</b> Er liegt unverschlüsselt im Speicher dieses Browsers. Wer das entsperrte Gerät in der Hand hat, Zugriff auf die Entwicklerwerkzeuge bekommt oder fremden Code in diese Seite einschleust, könnte ihn auslesen und auf deine Kosten nutzen. Gesundheitsdaten sind dadurch nicht gefährdet – der Schlüssel öffnet nur dein API-Konto.</p>
        <p class="small"><b>So begrenzt du das Risiko:</b></p>
        <ul class="plain small">
          <li>• In der Console ein <b>monatliches Ausgabenlimit</b> setzen (z. B. 5 €) und nur wenig Guthaben aufladen.</li>
          <li>• Einen <b>eigenen Schlüssel nur für diese App</b> anlegen (eigener Workspace), nicht den Hauptschlüssel.</li>
          <li>• Bei Verdacht den Schlüssel in der Console <b>sofort löschen</b> und einen neuen anlegen.</li>
          <li>• Gerät mit Code/Face ID sperren; den Schlüssel hier entfernen, wenn du die Schätzung nicht brauchst.</li>
        </ul>
        <p class="small"><b>Sicherere Alternative: eigener Proxy.</b> Ein kleiner Vermittler (Cloudflare Worker, Vorlage <code>proxy-worker.js</code>) hält den echten Schlüssel geheim. Auf diesem Gerät liegen dann nur Proxy-Adresse und ein eigenes App-Token, das nur die Nährwert-Schätzung erlaubt und sich jederzeit austauschen lässt. Nachteil: Er muss einmal eingerichtet werden, und Foto + Beschreibung laufen über ihn. Anleitung im README.</p>
      </details>
      ${aiAuth(S.meta)?.mode === 'proxy' ? '<p class="small ok-text">Proxy ist eingerichtet und wird verwendet. Ein API-Schlüssel auf diesem Gerät ist dafür nicht nötig.</p>' : `
      <label class="lbl" for="aikey">API-Schlüssel</label>
      <input id="aikey" type="password" autocomplete="off" placeholder="${S.meta.aiKey ? '•••••••• gespeichert' : 'sk-ant-…'}">`}
      <label class="check"><input type="checkbox" id="aion" ${S.meta.aiEnabled !== false ? 'checked' : ''}> Nach dem Speichern automatisch schätzen</label>
      <div class="row wrap"><button class="btn sm" id="aisave">Speichern</button>${S.meta.aiKey ? '<button class="btn danger sm" id="aidel">Schlüssel entfernen</button>' : ''}</div>
      <details class="gap-top" ${S.meta.aiProxyUrl ? 'open' : ''}>
        <summary class="small"><b>Eigener Proxy</b> <span class="muted">(optional, sicherer)</span></summary>
        <label class="lbl" for="aiproxy">Proxy-Adresse</label>
        <input id="aiproxy" type="url" inputmode="url" autocomplete="off" placeholder="https://dein-worker.dein-name.workers.dev" value="${esc(S.meta.aiProxyUrl || '')}">
        <label class="lbl" for="aitoken">App-Token</label>
        <input id="aitoken" type="password" autocomplete="off" placeholder="${S.meta.aiProxyToken ? '•••••••• gespeichert' : 'dein APP_TOKEN aus dem Worker'}">
        <p class="small muted">Adresse und Token bleiben nur auf diesem Gerät und kommen nicht ins Backup.</p>
        <div class="row wrap"><button class="btn sm" id="proxysave">Proxy speichern</button>${S.meta.aiProxyUrl ? '<button class="btn danger sm" id="proxydel">Proxy entfernen</button>' : ''}</div>
      </details>
    </details>
  </section>

  <section class="card">
    <details>
      <summary><b>Zielbereiche ändern</b> <span class="muted small">Ring voll = Mitte des Bereichs</span></summary>
      ${MACROS.map((M) => `<div class="tg-row"><span>${M.em} ${M.label} (g)</span>
        <input data-lo="${M.k}" inputmode="numeric" value="${tg[M.k].lo ?? ''}" placeholder="von" aria-label="${M.label} von">
        <span class="muted">–</span>
        <input data-hi="${M.k}" inputmode="numeric" value="${tg[M.k].hi ?? ''}" placeholder="bis" aria-label="${M.label} bis"></div>`).join('')}
      <div class="tg-row"><span>🔥 kcal <span class="muted small">(optional)</span></span>
        <input data-target="kcal" inputmode="numeric" value="${tg.kcal.goal ?? ''}" placeholder="–" aria-label="kcal-Ziel"></div>
      <div class="tg-row"><span>🌾 Ballaststoffe g <span class="muted small">(optional)</span></span>
        <input data-target="fiber" inputmode="numeric" value="${tg.fiber ?? ''}" placeholder="–" aria-label="Ballaststoff-Orientierung"></div>
      <p class="muted tiny">Ziele sind Orientierung für ausreichende Versorgung und Regeneration – kein Pflichtwert. Über dem Bereich zu liegen ist kein Fehler.</p>
      <button class="btn ghost sm" id="tsave">Ziele speichern</button>
    </details>
  </section>`;
  bind();
  bindShare($('.share-card', root), date);
  animateGlance($('#totals', root));
}

/** Ein Makro-Ring: gegessen / Ziel, darunter was bis zum Zielbereich fehlt */
function macroRing(M, v, tg) {
  const val = v != null ? Math.round(v) : null;
  const range = tg.goal == null ? null : tg.lo === tg.hi ? `${tg.goal}` : `${tg.lo}–${tg.hi}`;
  let state = '';
  let status;
  if (range == null) status = 'kein Ziel – unten festlegen';
  else if (val == null) status = 'noch nichts erfasst';
  else if (val < tg.lo) status = `noch ${tg.lo - val}${tg.hi > tg.lo ? `–${tg.hi - val}` : ''} g`;
  else if (val <= tg.hi) { status = '✓ im Zielbereich'; state = 'in'; } else { status = `${val - tg.hi} g über Bereich`; state = 'over'; }
  return ring({
    color: `${M.cls} ${state}`,
    value: val,
    goal: tg.goal,
    label: `${M.em} ${M.label}`,
    valHtml: val != null ? `${val}<small>${tg.goal != null ? `von ${tg.goal} g` : 'g'}</small>` : '–',
    sub: `${range != null ? `Ziel ${range} g<br>` : ''}<span class="st ${state}">${status}</span>`,
  });
}

function mealCard(m, img) {
  const isRunning = running.has(m.id);
  const err = errors.get(m.id);
  const has = m.protein != null || m.carbs != null || m.fat != null;
  const when = m.estimatedAt ? new Date(m.estimatedAt).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const src = m.source === 'ki' ? `geschätzt von Claude${when ? ` am ${when}` : ''} aus ${m.photoId != null ? 'Foto' : ''}${m.photoId != null && m.desc ? ' und ' : ''}${m.desc ? 'Beschreibung' : ''}`
    : m.source === 'ki-korrigiert' ? 'Claude-Schätzung, von dir korrigiert' : m.source === 'favorit' ? 'aus Favorit übernommen'
      : m.source === 'manuell' ? 'von dir eingetragen' : '';
  const rng = kcalRange(m);

  if (editing === m.id) {
    const items = editItems || [];
    return `<section class="card meal" data-id="${m.id}">
      <div class="chips">${MEAL_TYPES.map((x) => `<button class="chip ${m.type === x ? 'on' : ''}" data-etype="${x}">${x}</button>`).join('')}</div>
      <div class="grid2 gap-top">
        <div class="field"><label>Uhrzeit</label><input type="time" data-e="time" value="${m.time || ''}"></div>
        <div class="field"><label>Datum</label><input type="date" data-e="date" value="${m.date}" max="${isoDate()}"></div>
      </div>
      <label class="lbl">Beschreibung</label><textarea data-e="desc" rows="2">${esc(m.desc || '')}</textarea>
      <span class="lbl">Lebensmittel <span class="muted">Menge ändern rechnet die Werte mit um</span></span>
      <div class="e-items">${items.map(itemRow).join('')}</div>
      <button class="btn ghost sm" data-act="iadd">+ Lebensmittel</button>
      ${items.length ? `<div class="small gap-top e-sum">${sumLine(totalsFromItems(items))}</div>` : `
      <div class="grid2 gap-top">
        <div class="field"><label>Eiweiß (g)</label><input data-e="protein" inputmode="decimal" value="${m.protein ?? ''}"></div>
        <div class="field"><label>Kohlenhydrate (g)</label><input data-e="carbs" inputmode="decimal" value="${m.carbs ?? ''}"></div>
        <div class="field"><label>Fett (g)</label><input data-e="fat" inputmode="decimal" value="${m.fat ?? ''}"></div>
        <div class="field"><label>Ballaststoffe (g)</label><input data-e="fiber" inputmode="decimal" value="${m.fiber ?? ''}"></div>
        <div class="field"><label>kcal <span class="muted">(leer = berechnet)</span></label><input data-e="kcal" inputmode="numeric" value="${m.kcal ?? ''}"></div>
      </div>`}
      <div class="row wrap gap-top"><button class="btn sm" data-act="esave">Speichern</button><button class="btn ghost sm" data-act="ecancel">Abbrechen</button></div>
    </section>`;
  }

  return `<section class="card meal" data-id="${m.id}">
    <div class="meal-row">
      ${img ? `<img class="thumb" src="${img}" alt="Foto der Mahlzeit" data-act="zoom">` : '<div class="thumb none">🍽️</div>'}
      <div class="grow">
        <div class="row between"><b>${esc(m.type || 'Mahlzeit')}</b><span class="muted small">${esc(m.time || '')}</span></div>
        ${m.desc ? `<div class="small">${esc(m.desc)}</div>` : ''}
        ${has ? `<div class="macros">
            <span class="pill p">E ${fmtNum(m.protein, 0)} g</span><span class="pill c">KH ${fmtNum(m.carbs, 0)} g</span>
            <span class="pill f">F ${fmtNum(m.fat, 0)} g</span>${m.fiber != null ? `<span class="pill b">Ba ${fmtNum(m.fiber, 0)} g</span>` : ''}<span class="pill k">${fmtNum(m.kcal, 0)} kcal</span></div>
          ${m.source === 'ki' && (m.confidence || rng) ? `<div class="small conf ${m.confidence || ''}">Sicherheit: <b>${esc(m.confidence || '–')}</b>${rng ? ` · realistisch ${rng.lo}–${rng.hi} kcal (±${rng.pct} %)` : ''}</div>` : ''}
          <div class="muted small">${esc(src)}</div>` : ''}
        ${isRunning ? '<div class="small working"><span class="spinner"></span> Claude schätzt …</div>' : ''}
        ${err && !isRunning ? `<div class="small err">⚠️ ${esc(err)}</div>` : ''}
      </div>
    </div>
    ${m.items?.length ? `<details class="items" ${m.source === 'ki' ? 'open' : ''}><summary class="small">Aufschlüsselung (${m.items.length} Lebensmittel)</summary>
      <table class="simple small"><thead><tr><th></th><th>E</th><th>KH</th><th>F</th><th>Ba</th><th>kcal</th></tr></thead><tbody>${m.items.map((i) => `<tr><td>${esc(i.name)}<br><span class="muted">${esc(i.amount || (i.grams ? `${i.grams} g` : ''))}</span></td>
        <td>${fmtNum(i.protein, 0)}</td><td>${fmtNum(i.carbs, 0)}</td><td>${fmtNum(i.fat, 0)}</td><td>${i.fiber != null ? fmtNum(i.fiber, 0) : '–'}</td><td>${fmtNum(i.kcal, 0)}</td></tr>`).join('')}</tbody></table>
      ${m.note ? `<p class="muted small">Unsicherheit laut Claude: ${esc(m.note)}</p>` : ''}
      <p class="muted tiny">Falsch erkannt oder andere Menge? „Bearbeiten“ → Menge oder Werte je Lebensmittel ändern.</p></details>` : ''}
    <div class="row wrap gap-top">
      ${aiReady() && !isRunning ? `<button class="btn ghost sm" data-act="ai">${has ? 'Neu schätzen' : 'Schätzen'}</button>` : ''}
      <button class="btn ghost sm" data-act="edit">${has ? 'Bearbeiten' : 'Werte eintragen'}</button>
      ${has ? '<button class="btn ghost sm" data-act="fav" aria-label="Als Favorit speichern">⭐</button>' : ''}
      <button class="x" data-act="del" aria-label="Mahlzeit löschen">🗑</button>
    </div>
  </section>`;
}
async function runEstimate(meal) {
  running.set(meal.id, true);
  errors.delete(meal.id);
  redrawIfVisible(meal.date);
  try {
    const blob = meal.photoId != null ? (await getPhoto(meal.photoId))?.blob : null;
    const est = await estimateMeal({ blob, desc: meal.desc, type: meal.type }, aiAuth(S.meta));
    const cur = S.meals.find((x) => x.id === meal.id);
    if (cur) {
      await saveMeal({
        ...cur, ...est, source: 'ki', estimatedAt: new Date().toISOString(),
      });
    }
  } catch (e) {
    errors.set(meal.id, e.message);
  } finally {
    running.delete(meal.id);
    redrawIfVisible(meal.date);
  }
}

/** Ungespeicherte Änderung (Mahlzeit-Art) verwerfen */
async function reloadMeal(id) {
  const fresh = await getMeal(id);
  if (fresh) S.meals = S.meals.map((x) => (x.id === id ? fresh : x));
}

function redrawIfVisible(d) {
  if (root?.isConnected && d === date && editing == null) draw();
}

async function addMeals(files, desc) {
  const time = new Date().toTimeString().slice(0, 5);
  const created = [];
  if (!files.length) {
    created.push(await saveMeal({ date, time: date === isoDate() ? time : '', type: mealType, desc }));
  }
  for (const f of files) {
    try {
      const photoId = await addPhoto({ date, blob: await resizeImage(f), added: new Date().toISOString() });
      created.push(await saveMeal({ date, time: date === isoDate() ? time : '', type: mealType, desc, photoId }));
    } catch {
      toast('Ein Foto konnte nicht gelesen werden', 'error');
    }
  }
  toast(created.length > 1 ? `${created.length} Mahlzeiten gespeichert` : 'Mahlzeit gespeichert');
  const typed = $('#mdesc', root);
  if (typed) typed.value = '';
  keepDesc = '';
  draw();
  if (aiReady()) created.forEach((m) => runEstimate(m));
}

/** Noch nicht gespeicherte Eingaben im Bearbeiten-Modus vor dem Neuzeichnen merken (Abbrechen lädt neu) */
function keepEdit(card, m) {
  for (const k of ['time', 'date', 'desc']) {
    const el = $(`[data-e="${k}"]`, card);
    if (el) m[k] = k === 'date' ? el.value || m.date : el.value;
  }
}

async function addBuiltMeal() {
  const items = draftItems.filter((it) => it.name || IKEYS.some(([k]) => it[k] != null));
  if (!items.length) { toast('Bitte mindestens ein Lebensmittel eintragen', 'warn'); return; }
  const vals = totalsFromItems(items);
  const time = new Date().toTimeString().slice(0, 5);
  await saveMeal({
    date, time: date === isoDate() ? time : '', type: mealType, desc: $('#mdesc', root)?.value.trim() || items.map((i) => i.name).filter(Boolean).join(', '),
    items: items.map((it) => ({ ...it, amount: it.grams ? `${it.grams} g` : '', kcal: it.kcal ?? kcalFrom(it) })), ...vals, source: 'manuell',
  });
  draftItems = [];
  keepDesc = '';
  const ta = $('#mdesc', root);
  if (ta) ta.value = '';
  toast('Mahlzeit gespeichert');
  draw();
}

function bind() {
  $$('[data-favdel]', root).forEach((b) => b.addEventListener('click', async () => { await deleteFavorite(b.dataset.favdel); toast('Favorit gelöscht'); draw(); }));
  $$('[data-fooddel]', root).forEach((b) => b.addEventListener('click', async () => { await forgetFood(b.dataset.fooddel); toast('Lebensmittel gelöscht'); draw(); }));
  $('#water', root) && bindWater($('#water', root), date, () => draw());
  $('#favs', root)?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-fav]');
    if (!b) return;
    const f = favList().find((x) => x.id === b.dataset.fav);
    if (!f) return;
    const time = new Date().toTimeString().slice(0, 5);
    const { id, name, ...rest } = f;
    await saveMeal({ ...structuredClone(rest), date, time: date === isoDate() ? time : '', type: mealType || f.type, source: 'favorit', favId: id });
    toast(`⭐ „${name}“ eingetragen`);
    draw();
  });
  const bBox = $('#bItems', root);
  if (bBox) {
    bindItems(bBox, draftItems, () => { builderOpen = true; draw(); }, () => {
      const s = $('#bSum', root);
      if (s) s.textContent = sumLine(sumItems(draftItems.map((it) => ({ ...it, kcal: it.kcal ?? kcalFrom(it) }))));
    });
    $('#builder', root).addEventListener('toggle', (e) => { builderOpen = e.target.open; });
    $('#bAddRow', root).addEventListener('click', () => { draftItems.push({ name: '', grams: null }); builderOpen = true; draw(); });
    $('#bAddFood', root)?.addEventListener('click', () => {
      const f = foodsList()[Number($('#bFood', root).value)];
      if (!f) { toast('Bitte ein Lebensmittel wählen', 'warn'); return; }
      const g = num($('#bGrams', root).value) || f.defGrams || 100;
      draftItems.push({ name: f.name, grams: g, amount: `${g} g`, ...fromPer100(f.per100, g) });
      builderOpen = true;
      draw();
    });
    $('#bSave', root)?.addEventListener('click', addBuiltMeal);
  }
  $$('[data-nav]', root).forEach((b) => b.addEventListener('click', () => {
    location.hash = `#/essen/${addDays(date, Number(b.dataset.nav))}`;
  }));
  $('#d', root).addEventListener('change', (e) => { if (e.target.value) location.hash = `#/essen/${e.target.value}`; });

  $('#mtype', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    mealType = v;
    $$('#mtype .chip', root).forEach((c) => c.classList.toggle('on', c.dataset.v === v));
  });
  $('#mfile', root).addEventListener('change', (e) => {
    const files = [...e.target.files];
    if (files.length) addMeals(files, $('#mdesc', root).value.trim());
  });
  $('#mtext', root).addEventListener('click', () => {
    const desc = $('#mdesc', root).value.trim();
    if (!desc) { toast('Bitte kurz beschreiben, was du gegessen hast', 'warn'); return; }
    addMeals([], desc);
  });

  $$('.meal', root).forEach((card) => {
    const m = S.meals.find((x) => x.id === Number(card.dataset.id));
    const eBox = $('.e-items', card);
    if (eBox && editItems) {
      bindItems(eBox, editItems, () => { keepEdit(card, m); draw(); }, () => {
        const s = $('.e-sum', card);
        if (s) s.textContent = sumLine(totalsFromItems(editItems));
      });
    }
    card.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-act],[data-etype]');
      if (!t) return;
      if (t.dataset.etype) {
        m.type = t.dataset.etype;
        $$('[data-etype]', card).forEach((c) => c.classList.toggle('on', c === t));
        return;
      }
      const act = t.dataset.act;
      if (act === 'ai') runEstimate(m);
      else if (act === 'edit') { editing = m.id; editItems = structuredClone(m.items || []); draw(); }
      else if (act === 'ecancel') { editing = null; editItems = null; await reloadMeal(m.id); draw(); }
      else if (act === 'iadd') { keepEdit(card, m); editItems.push({ name: '', grams: null }); draw(); }
      else if (act === 'fav') {
        const name = await askText({ title: 'Als Favorit speichern', label: 'Name des Favoriten', value: m.desc?.slice(0, 40) || m.type || 'Mahlzeit' });
        if (name == null) return;
        await saveFavorite(m, name || m.type || 'Mahlzeit');
        toast('⭐ Als Favorit gespeichert');
        draw();
      } else if (act === 'esave') {
        const val = (k) => $(`[data-e="${k}"]`, card)?.value ?? '';
        const items = (editItems || []).filter((it) => it.name || IKEYS.some(([k]) => it[k] != null));
        const vals = items.length ? totalsFromItems(items) : {
          protein: num(val('protein')), carbs: num(val('carbs')), fat: num(val('fat')), fiber: num(val('fiber')), kcal: num(val('kcal')),
        };
        const upd = {
          ...m, date: val('date') || m.date, time: val('time'), desc: val('desc').trim(), ...vals,
          items: items.map((it) => ({ ...it, amount: it.grams ? `${it.grams} g` : it.amount || '', kcal: it.kcal ?? kcalFrom(it) })),
        };
        if (!upd.items.length) delete upd.items;
        if (upd.kcal == null) upd.kcal = kcalFrom(upd);
        const changed = ['protein', 'carbs', 'fat', 'fiber', 'kcal'].some((k) => (upd[k] ?? null) !== (m[k] ?? null))
          || JSON.stringify(upd.items || []) !== JSON.stringify(m.items || []);
        if (changed) {
          upd.source = m.source === 'ki' || m.source === 'ki-korrigiert' ? 'ki-korrigiert' : 'manuell';
          delete upd.rangePct; // die Spanne gilt nur für die unveränderte Claude-Schätzung
        }
        editItems = null;
        await saveMeal(upd);
        editing = null;
        toast('Gespeichert');
        draw();
      } else if (act === 'del') {
        if (!await ask({ title: 'Mahlzeit löschen?', text: 'Die Mahlzeit kommt samt Foto in den Papierkorb und lässt sich 30 Tage lang zurückholen.', ok: 'Löschen', danger: true })) return;
        await deleteMeal(m);
        toast('In den Papierkorb verschoben');
        draw();
      } else if (act === 'zoom') {
        const ov = document.createElement('div');
        ov.className = 'overlay';
        ov.innerHTML = `<img src="${t.src}" alt=""><button class="btn ghost sm">Schließen</button>`;
        ov.addEventListener('click', () => ov.remove());
        root.appendChild(ov);
      }
    });
  });

  $('#proxysave', root).addEventListener('click', async () => {
    const url = $('#aiproxy', root).value.trim();
    const token = $('#aitoken', root).value.trim();
    if (!validProxyUrl(url)) { toast('Bitte eine https-Adresse eingeben.', 'warn'); return; }
    if (!token && !S.meta.aiProxyToken) { toast('Bitte das App-Token eintragen.', 'warn'); return; }
    if (token && token.length < 16) { toast('Das App-Token sollte mindestens 16 Zeichen lang sein.', 'warn'); return; }
    await setMeta('aiProxyUrl', url);
    if (token) await setMeta('aiProxyToken', token);
    toast('Proxy gespeichert');
    draw();
  });
  $('#proxydel', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Proxy entfernen?', text: 'Adresse und App-Token werden von diesem Gerät gelöscht.', ok: 'Entfernen', danger: true })) return;
    await setMeta('aiProxyUrl', null);
    await setMeta('aiProxyToken', null);
    draw();
  });
  $('#aisave', root).addEventListener('click', async () => {
    const key = $('#aikey', root)?.value.trim() || '';
    if (key && !key.startsWith('sk-ant-')) { toast('Das sieht nicht nach einem Anthropic-Schlüssel aus (sk-ant-…)', 'warn'); return; }
    if (key) await setMeta('aiKey', key);
    await setMeta('aiEnabled', $('#aion', root).checked);
    toast('Einstellung gespeichert');
    draw();
  });
  $('#aidel', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'API-Schlüssel entfernen?', text: 'Der Schlüssel wird von diesem Gerät gelöscht. Die KI-Schätzung ist danach aus.', ok: 'Entfernen', danger: true })) return;
    await setMeta('aiKey', null);
    draw();
  });
  $('#tsave', root).addEventListener('click', async () => {
    const t = {};
    const r = {};
    for (const { k } of MACROS) {
      let lo = num($(`[data-lo="${k}"]`, root).value);
      let hi = num($(`[data-hi="${k}"]`, root).value);
      if (lo == null && hi == null) continue;
      lo ??= hi; hi ??= lo;
      if (lo > hi) [lo, hi] = [hi, lo];
      r[k] = [lo, hi];
      t[k] = Math.round((lo + hi) / 2);
    }
    const kc = num($('[data-target="kcal"]', root).value);
    if (kc != null) t.kcal = kc;
    const fb = num($('[data-target="fiber"]', root).value);
    if (fb != null) t.fiber = fb;
    await setMeta('nutritionTargets', t);
    await setMeta('nutritionRanges', r);
    toast('Ziele gespeichert');
    draw();
  });

  // ---------- Tageswerte ----------
  const dq = (k) => $(`[data-dq="${k}"]`, root);
  const hint = $('#chint', root);
  const fill = (text) => {
    const p = parseNutrition(text);
    const found = DQ.filter((k) => p[k] != null);
    // neue Antwort ersetzt alle vier Felder (nicht erkannte bleiben leer, kcal wird dann berechnet)
    if (found.length) {
      DQ.forEach((k) => {
        dq(k).value = p[k] != null ? String(p[k]).replace('.', ',') : '';
        dq(k).classList.toggle('filled', p[k] != null);
      });
    }
    hint.className = `small ${found.length ? 'ok-text' : 'err'}`;
    hint.textContent = !found.length ? 'Keine Werte erkannt – bitte von Hand eintragen.'
      : p.mode === 'total' ? `✓ Tagessumme erkannt (${found.length} von 5 Werten)`
        : p.mode === 'sum' ? `✓ ${p.n} Einträge addiert – bitte kurz prüfen`
          : `✓ ${found.length} von 5 Werten erkannt`;
    return found.length ? p : null;
  };
  const saveDay = async (vals, source) => {
    const has = DQ.some((k) => vals[k] != null);
    if (!has) { toast('Bitte mindestens einen Wert eintragen', 'warn'); return; }
    if (vals.kcal == null && (vals.protein != null || vals.carbs != null || vals.fat != null)) {
      vals.kcal = Math.round((vals.protein || 0) * 4 + (vals.carbs || 0) * 4 + (vals.fat || 0) * 9);
    }
    const old = dayEntry(date);
    await saveMeal({
      ...(old || {}), date, kind: 'day', type: 'Tageswerte', ...vals, source, savedAt: new Date().toISOString(),
    });
    toast(`Tageswerte gespeichert: E ${fmtNum(vals.protein, 0)} · KH ${fmtNum(vals.carbs, 0)} · F ${fmtNum(vals.fat, 0)} g`);
    draw();
    $('#totals', root)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const fromFields = () => Object.fromEntries(DQ.map((k) => [k, num(k === 'kcal' ? dq(k).value.replace(/[.\s]/g, '') : dq(k).value)]));

  $('#cpaste', root).addEventListener('input', (e) => { if (e.target.value.trim()) fill(e.target.value); });
  $('#cclip', root).addEventListener('click', async () => {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      $('#dayq details', root).open = true;
      $('#cpaste', root).focus();
      toast('Kein Zugriff auf die Zwischenablage – bitte ins Textfeld einfügen');
      return;
    }
    $('#dayq details', root).open = true;
    $('#cpaste', root).value = text;
    const p = fill(text);
    if (p) await saveDay(fromFields(), 'claude');
    else toast('In der Zwischenablage wurden keine Nährwerte gefunden', 'warn');
  });
  $('#dsave', root).addEventListener('click', () => saveDay(fromFields(), $('#cpaste', root).value.trim() ? 'claude' : 'manuell'));
  $('#ddel', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Tageswerte löschen?', text: 'Danach zählt wieder die Summe der Mahlzeiten. Die Werte kommen in den Papierkorb (30 Tage).', ok: 'Löschen', danger: true })) return;
    await deleteMeal(dayEntry(date));
    toast('Tageswerte in den Papierkorb verschoben');
    draw();
  });
}
