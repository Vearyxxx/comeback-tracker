// Ernährung: Mahlzeiten mit Foto, sofortige Nährwert-Schätzung (optional per Claude), Tagessummen.

import {
  S, saveMeal, deleteMeal, addPhoto, getPhoto, getMeal, setMeta,
} from './store.js';
import {
  $, $$, esc, isoDate, addDays, fmtDate, fmtNum, num, toast, resizeImage,
} from './utils.js';
import { estimateMeal } from './ai.js';
import { ring, animateGlance } from './glance.js';
import { shareCardHtml, bindShare } from './share.js';

export const MEAL_TYPES = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack', 'Getränk'];

let root;
let date;
let mealType = null;
let editing = null;            // ID der Mahlzeit im Bearbeiten-Modus
const running = new Map();     // laufende Schätzungen: mealId → true
const errors = new Map();      // letzte Fehlermeldung je Mahlzeit
let urls = [];

const aiReady = () => !!S.meta.aiKey && S.meta.aiEnabled !== false;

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
      protein: day.protein ?? null, carbs: day.carbs ?? null, fat: day.fat ?? null, kcal: day.kcal ?? null,
    };
  }
  if (!withVals.length) return { count: list.length, counted: 0, has: false };
  const sum = (k) => withVals.reduce((n, m) => n + (m[k] || 0), 0);
  return { count: list.length, counted: withVals.length, has: true, protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'), kcal: sum('kcal') };
}

/** Ziele: { protein: { goal, lo, hi }, …, kcal: { goal } } – goal = 100 % des Rings, lo–hi = Zielbereich */
export function targetsOf() {
  const t = S.meta.nutritionTargets || {};
  const r = S.meta.nutritionRanges || {};
  const o = { kcal: { goal: t.kcal ?? null } };
  for (const { k } of MACROS) {
    const goal = t[k] ?? null;
    const [lo, hi] = r[k] || [goal, goal];
    o[k] = { goal, lo: lo ?? goal, hi: hi ?? goal };
  }
  return o;
}

// ---------- Claude-Antwort lesen ----------
const NUM = String.raw`\d{1,3}(?:\.\d{3})+(?!\d)|\d+(?:[.,]\d+)?`;
const TOK = new RegExp(String.raw`(eiwei(?:ß|ss)(?![a-zäöü])|proteine?(?![a-zäöü])|kohlenhydrat[a-z]*|carbs?(?![a-z])|\bKH\b|fett(?![a-zäöüß])|fat(?![a-z])|kcal|kalorien|energie|\b[EF](?=\s*:?\s*\d))|(${NUM})(?:\s*(?:–|-|bis)\s*(${NUM}))?\s*(kcal|kj|g|%)?(?![a-zäöüß])`, 'gi');
const TOTAL = /gesamt|summe|total|tagesbilanz|tageswert|ganze[nr]? tag|über den tag/i;

function keyOf(w) {
  const s = w.toLowerCase();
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

  const cnt = (o) => MACROS.concat({ k: 'kcal' }).filter(({ k }) => o[k] != null).length;
  const round = (o) => {
    const r = {};
    for (const k of ['protein', 'carbs', 'fat']) if (o[k] != null) r[k] = Math.round(o[k] * 10) / 10;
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
      if (cnt(out) === 4) break;
    }
    if (cnt(out) >= 2) return { ...round(out), mode: 'total', n: 1 };
  }

  // 2) Keine Summe: einzelne Werte übernehmen, mehrere addieren
  const per = { protein: [], carbs: [], fat: [], kcal: [] };
  rows.forEach((r) => Object.entries(r.vals).forEach(([k, v]) => per[k].push(v)));
  const n = Math.max(...Object.values(per).map((a) => a.length));
  if (!n) return { mode: 'none', n: 0 };
  const out = {};
  for (const [k, a] of Object.entries(per)) if (a.length) out[k] = a.reduce((x, y) => x + y, 0);
  return { ...round(out), mode: n > 1 ? 'sum' : 'single', n };
}

function latestWeight(d) {
  return Object.values(S.weeks).filter((w) => (w.date || w.week) <= d).sort((a, b) => (a.week < b.week ? 1 : -1))[0]?.weight ?? null;
}

export function render(el, d) {
  root = el;
  date = d && d <= isoDate() ? d : isoDate();
  mealType = mealType || defaultType();
  editing = null;
  keepDesc = '';
  draw();
}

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
        <input type="date" id="d" value="${date}" max="${isoDate()}" class="date-inline">
      </div>
      <button class="btn ghost sm" data-nav="1" ${isToday ? 'disabled' : ''} aria-label="Folgetag">›</button>
    </div>
  </section>

  <section class="card totals" id="totals">
    <div class="row between"><h3>Tagesziele</h3><span class="muted small">${esc(srcText)}</span></div>
    <div class="rings">${MACROS.map((M) => macroRing(M, t[M.k] ?? null, tg[M.k])).join('')}</div>
    <div class="kcal-line">${t.kcal != null ? `🔥 <b>${fmtNum(Math.round(t.kcal), 0)}</b> kcal${tg.kcal.goal ? ` <span class="muted">von ${fmtNum(tg.kcal.goal, 0)}</span>` : ''}` : '<span class="muted">🔥 kcal: noch keine Werte</span>'}
      ${kg && t.protein != null ? `<span class="muted small"> · Eiweiß ${fmtNum(t.protein / kg, 1)} g/kg (bei ${fmtNum(kg, 1)} kg)</span>` : ''}</div>
    <div class="muted small">${t.has ? 'Schätzwerte, keine exakten Messungen.' : t.count ? 'Noch keine Werte – Schätzung läuft, oder unten Tageswerte eintragen.' : 'Noch nichts eingetragen.'}</div>
  </section>

  <section class="card" id="dayq">
    <h3>Tageswerte eintragen <span class="muted small">ganzer Tag auf einmal</span></h3>
    <button class="btn block" id="cclip">📋 Claude-Antwort einfügen &amp; speichern</button>
    <details class="gap-top" ${day ? 'open' : ''}>
      <summary class="small">Text einfügen oder Werte von Hand eintragen</summary>
      <label class="lbl" for="cpaste">Claude-Antwort</label>
      <textarea id="cpaste" rows="3" placeholder="Antwort von Claude hier einfügen – Eiweiß, Kohlenhydrate, Fett und kcal werden automatisch erkannt"></textarea>
      <div class="small" id="chint" aria-live="polite"></div>
      <div class="grid4 gap-top">
        ${[['protein', 'Eiweiß g'], ['carbs', 'KH g'], ['fat', 'Fett g'], ['kcal', 'kcal']].map(([k, l]) => `<div class="field"><label for="dq-${k}">${l}</label>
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
  </section>

  ${meals.map((m) => mealCard(m, photos[m.id])).join('') || ''}

  ${shareCardHtml(date)}

  <section class="card">
    <details ${S.meta.aiKey ? '' : 'open'}>
      <summary><b>Automatische Schätzung (Claude)</b> ${aiReady() ? '<span class="ok-badge">aktiv</span>' : '<span class="muted small">nicht aktiv</span>'}</summary>
      <p class="small">Die Schätzung nutzt die Claude API mit deinem eigenen API-Schlüssel. Pro Mahlzeit werden <b>nur das Foto und die Beschreibung</b> an Anthropic gesendet – keine Knie-, Trainings- oder Garmin-Daten. Kosten: ca. 1–3 Cent pro Foto, abgerechnet über dein API-Konto.</p>
      <p class="small muted">Schlüssel erstellen: console.anthropic.com → API Keys (eigenes Konto, Guthaben aufladen). Der Schlüssel bleibt nur auf diesem Gerät und wird nicht ins Backup geschrieben.</p>
      <label class="lbl" for="aikey">API-Schlüssel</label>
      <input id="aikey" type="password" autocomplete="off" placeholder="${S.meta.aiKey ? '•••••••• gespeichert' : 'sk-ant-…'}">
      <label class="check"><input type="checkbox" id="aion" ${S.meta.aiEnabled !== false ? 'checked' : ''}> Nach dem Speichern automatisch schätzen</label>
      <div class="row wrap"><button class="btn sm" id="aisave">Speichern</button>${S.meta.aiKey ? '<button class="btn danger sm" id="aidel">Schlüssel entfernen</button>' : ''}</div>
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
  const src = m.source === 'ki' ? `geschätzt von Claude${m.confidence ? ` · Sicherheit ${m.confidence}` : ''}`
    : m.source === 'ki-korrigiert' ? 'Claude-Schätzung, von dir korrigiert' : m.source === 'manuell' ? 'manuell eingetragen' : '';

  if (editing === m.id) {
    return `<section class="card meal" data-id="${m.id}">
      <div class="chips">${MEAL_TYPES.map((x) => `<button class="chip ${m.type === x ? 'on' : ''}" data-etype="${x}">${x}</button>`).join('')}</div>
      <div class="grid2 gap-top">
        <div class="field"><label>Uhrzeit</label><input type="time" data-e="time" value="${m.time || ''}"></div>
        <div class="field"><label>Datum</label><input type="date" data-e="date" value="${m.date}" max="${isoDate()}"></div>
        <div class="field"><label>Eiweiß (g)</label><input data-e="protein" inputmode="decimal" value="${m.protein ?? ''}"></div>
        <div class="field"><label>Kohlenhydrate (g)</label><input data-e="carbs" inputmode="decimal" value="${m.carbs ?? ''}"></div>
        <div class="field"><label>Fett (g)</label><input data-e="fat" inputmode="decimal" value="${m.fat ?? ''}"></div>
        <div class="field"><label>kcal <span class="muted">(leer = berechnet)</span></label><input data-e="kcal" inputmode="numeric" value="${m.kcal ?? ''}"></div>
      </div>
      <label class="lbl">Beschreibung</label><textarea data-e="desc" rows="2">${esc(m.desc || '')}</textarea>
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
            <span class="pill f">F ${fmtNum(m.fat, 0)} g</span><span class="pill k">${fmtNum(m.kcal, 0)} kcal</span></div>
          <div class="muted small">${esc(src)}</div>` : ''}
        ${isRunning ? '<div class="small working"><span class="spinner"></span> Claude schätzt …</div>' : ''}
        ${err && !isRunning ? `<div class="small err">⚠️ ${esc(err)}</div>` : ''}
      </div>
    </div>
    ${m.items?.length ? `<details class="items"><summary class="small">Einzelposten (${m.items.length})</summary>
      <table class="simple small"><tbody>${m.items.map((i) => `<tr><td>${esc(i.name)}<br><span class="muted">${esc(i.amount)}</span></td>
        <td>E ${i.protein}</td><td>KH ${i.carbs}</td><td>F ${i.fat}</td><td>${i.kcal}</td></tr>`).join('')}</tbody></table>
      ${m.note ? `<p class="muted small">${esc(m.note)}</p>` : ''}</details>` : ''}
    <div class="row wrap gap-top">
      ${aiReady() && !isRunning ? `<button class="btn ghost sm" data-act="ai">${has ? 'Neu schätzen' : 'Schätzen'}</button>` : ''}
      <button class="btn ghost sm" data-act="edit">${has ? 'Bearbeiten' : 'Werte eintragen'}</button>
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
    const est = await estimateMeal({ blob, desc: meal.desc, type: meal.type }, S.meta.aiKey);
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
      toast('Ein Foto konnte nicht gelesen werden');
    }
  }
  toast(created.length > 1 ? `${created.length} Mahlzeiten gespeichert` : 'Mahlzeit gespeichert');
  const typed = $('#mdesc', root);
  if (typed) typed.value = '';
  keepDesc = '';
  draw();
  if (aiReady()) created.forEach((m) => runEstimate(m));
}

function bind() {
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
    if (!desc) { toast('Bitte kurz beschreiben, was du gegessen hast'); return; }
    addMeals([], desc);
  });

  $$('.meal', root).forEach((card) => {
    const m = S.meals.find((x) => x.id === Number(card.dataset.id));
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
      else if (act === 'edit') { editing = m.id; draw(); }
      else if (act === 'ecancel') { editing = null; await reloadMeal(m.id); draw(); }
      else if (act === 'esave') {
        const val = (k) => $(`[data-e="${k}"]`, card).value;
        const upd = {
          ...m,
          date: val('date') || m.date,
          time: val('time'),
          desc: val('desc').trim(),
          protein: num(val('protein')),
          carbs: num(val('carbs')),
          fat: num(val('fat')),
          kcal: num(val('kcal')),
        };
        if (upd.kcal == null && (upd.protein != null || upd.carbs != null || upd.fat != null)) {
          upd.kcal = Math.round((upd.protein || 0) * 4 + (upd.carbs || 0) * 4 + (upd.fat || 0) * 9);
        }
        const changed = ['protein', 'carbs', 'fat', 'kcal'].some((k) => upd[k] !== m[k]);
        if (changed) upd.source = m.source === 'ki' || m.source === 'ki-korrigiert' ? 'ki-korrigiert' : 'manuell';
        await saveMeal(upd);
        editing = null;
        toast('Gespeichert');
        draw();
      } else if (act === 'del') {
        if (!confirm('Diese Mahlzeit samt Foto löschen?')) return;
        await deleteMeal(m);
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

  $('#aisave', root).addEventListener('click', async () => {
    const key = $('#aikey', root).value.trim();
    if (key && !key.startsWith('sk-ant-')) { toast('Das sieht nicht nach einem Anthropic-Schlüssel aus (sk-ant-…)'); return; }
    if (key) await setMeta('aiKey', key);
    await setMeta('aiEnabled', $('#aion', root).checked);
    toast('Einstellung gespeichert');
    draw();
  });
  $('#aidel', root)?.addEventListener('click', async () => {
    if (!confirm('API-Schlüssel von diesem Gerät entfernen?')) return;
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
    const found = ['protein', 'carbs', 'fat', 'kcal'].filter((k) => p[k] != null);
    // neue Antwort ersetzt alle vier Felder (nicht erkannte bleiben leer, kcal wird dann berechnet)
    if (found.length) {
      ['protein', 'carbs', 'fat', 'kcal'].forEach((k) => {
        dq(k).value = p[k] != null ? String(p[k]).replace('.', ',') : '';
        dq(k).classList.toggle('filled', p[k] != null);
      });
    }
    hint.className = `small ${found.length ? 'ok-text' : 'err'}`;
    hint.textContent = !found.length ? 'Keine Werte erkannt – bitte von Hand eintragen.'
      : p.mode === 'total' ? `✓ Tagessumme erkannt (${found.length} von 4 Werten)`
        : p.mode === 'sum' ? `✓ ${p.n} Einträge addiert – bitte kurz prüfen`
          : `✓ ${found.length} von 4 Werten erkannt`;
    return found.length ? p : null;
  };
  const saveDay = async (vals, source) => {
    const has = ['protein', 'carbs', 'fat', 'kcal'].some((k) => vals[k] != null);
    if (!has) { toast('Bitte mindestens einen Wert eintragen'); return; }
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
  const fromFields = () => Object.fromEntries(['protein', 'carbs', 'fat', 'kcal'].map((k) => [k, num(k === 'kcal' ? dq(k).value.replace(/[.\s]/g, '') : dq(k).value)]));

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
    else toast('In der Zwischenablage wurden keine Nährwerte gefunden');
  });
  $('#dsave', root).addEventListener('click', () => saveDay(fromFields(), $('#cpaste', root).value.trim() ? 'claude' : 'manuell'));
  $('#ddel', root)?.addEventListener('click', async () => {
    if (!confirm('Tageswerte für diesen Tag löschen? Danach zählt wieder die Summe der Mahlzeiten.')) return;
    await deleteMeal(dayEntry(date));
    toast('Tageswerte gelöscht');
    draw();
  });
}
