// Tages-Check: Knie, Aktivitäten, Garmin-Werte, Morgen-Check für den Vortag. Speichert automatisch.

import { S, saveDay, saveSession } from './store.js';
import { $, $$, esc, isoDate, addDays, fmtDate, num, debounce, weekStart, toast } from './utils.js';
import {
  ampel, MORNING, ALARMS, alarmsOf, LOCATIONS, ACTIVITIES, redStreak, loadHints, THRESH,
  PAIN_WHEN, MOBILITY, CAPACITY,
} from './logic.js';
import { ampelCard, alertBox, hintBox } from './common.js';
import { backupDue, backupNote, hasUserData } from './backup.js';
import { glanceHtml, animateGlance, openTileEditor } from './glance.js';
import { openTrainingSheet } from './workouts.js';
import { currentPlan, planCovers, planOn } from './plan.js';
import { shareCardHtml, bindShare } from './share.js';
import { MOODS } from './insights.js';
import { extText } from './reports.js';

const SRC = { apple: 'Apple Health', garmin: 'Garmin', csv: 'CSV' };
/** Kennzeichnung importierter Werte */
const SRC_SHORT = { apple: 'Apple', garmin: 'Garmin', csv: 'CSV' };
const srcTag = (d, k) => (d.src?.[k] ? ` <span class="src-tag" title="importiert aus ${SRC[d.src[k]] || d.src[k]} – wird zu deinem Wert, sobald du ihn änderst">${SRC_SHORT[d.src[k]] || d.src[k]}</span>` : '');
/** Aufgezeichnete Aktivität → Kategorie für „Als Training übernehmen“ */
function extCat(type) {
  if (/kraft|core/i.test(type)) return 'kraft';
  if (/hiit/i.test(type)) return 'hiit';
  if (/yoga|dehn|pilates|stretch|mobil/i.test(type)) return 'stretching';
  return 'cardio';
}

let date;
let root;
let checkEl;
let glanceEl;
let diaryOpen = false; // Reha-Tagebuch bleibt beim Neuzeichnen offen

const cur = () => S.days[date] || { date };

export function render(el, d) {
  root = el;
  date = d && d <= isoDate() ? d : isoDate();
  diaryOpen = false;
  root.innerHTML = '<div id="glance"></div><div id="check"></div><div id="share"></div>';
  glanceEl = $('#glance', root);
  checkEl = $('#check', root);
  drawGlance(false);
  draw();
  const shareEl = $('#share', root);
  shareEl.innerHTML = shareCardHtml(date);
  bindShare(shareEl, date);
  glanceEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-sheet]')) { openTrainingSheet(); return; }
    if (e.target.closest('[data-tiles]')) { openTileEditor(() => drawGlance(true)); return; }
    const go = e.target.closest('[data-goto]')?.dataset.goto;
    if (go) $(`#${go}`, root)?.scrollIntoView({ behavior: 'smooth', block: go === 'garmin' ? 'start' : 'center' });
  });
}

// Übersicht nur für heute; nach dem Speichern ohne erneute Animation aktualisieren
function drawGlance(instant) {
  if (date !== isoDate()) { glanceEl.innerHTML = ''; return; }
  glanceEl.innerHTML = glanceHtml();
  if (instant) glanceEl.querySelectorAll('.rise').forEach((x) => x.classList.remove('rise'));
  animateGlance(glanceEl, instant);
}

function scaleCls(i) { return i <= 2 ? 'g' : i <= 4 ? 'y' : 'r'; }

function yesNo(key, val) {
  return `<div class="seg" data-yn="${key}">
    <button class="chip ${val === false ? 'on' : ''}" data-v="false">Nein</button>
    <button class="chip ${val === true ? 'on' : ''}" data-v="true">Ja</button>
  </div>`;
}

function numField(key, label, unit, val, mode = 'numeric') {
  return `<div class="field"><label for="f-${key}">${label}${unit ? ` <span class="muted">(${unit})</span>` : ''}</label>
    <input id="f-${key}" data-num="${key}" ${mode === 'decimal' ? 'type="text" pattern="[0-9]*[.,]?[0-9]*"' : 'type="number"'} inputmode="${mode}" value="${val != null && mode === 'decimal' ? String(val).replace('.', ',') : val ?? ''}" placeholder="–"></div>`;
}

const hasRehaDiary = (d) => !!(d.painWhen?.length || d.mobility || d.romFlex != null || d.romExt != null
  || d.girth != null || d.loadCap != null || d.kneeNote);

// Reha-Tagebuch: genauere Angaben fürs Knie, alles freiwillig
function rehaDiary(d) {
  return `<details class="reha-diary" id="rdiary" ${diaryOpen || hasRehaDiary(d) ? 'open' : ''}>
    <summary>Reha-Tagebuch <span class="muted small">genauer, alles optional</span></summary>
    <label class="lbl">Wann tut es weh?</label>
    <div class="chips" id="when">
      ${PAIN_WHEN.map((w) => `<button class="chip ${d.painWhen?.includes(w) ? 'on' : ''}" data-v="${esc(w)}">${esc(w)}</button>`).join('')}
    </div>
    <label class="lbl">Beweglichkeit</label>
    <div class="seg" id="mob">
      ${MOBILITY.map((m) => `<button class="chip ${d.mobility === m.v ? 'on' : ''}" data-v="${m.v}">${m.label}</button>`).join('')}
    </div>
    <label class="lbl">Belastbarkeit <span class="muted">(dein Gefühl${d.loadCap != null ? `: ${CAPACITY[d.loadCap - 1]}` : ''})</span></label>
    <div class="scale cap" id="cap">
      ${CAPACITY.map((c, i) => `<button class="sc ${i < 2 ? 'r' : i < 3 ? 'y' : 'g'} ${d.loadCap === i + 1 ? 'on' : ''}" data-v="${i + 1}" title="${c}" aria-label="Belastbarkeit ${i + 1}: ${c}">${i + 1}</button>`).join('')}
    </div>
    <div class="grid2">
      ${numField('romFlex', 'Beugung', '°', d.romFlex)}
      ${numField('romExt', 'Streckdefizit', '°', d.romExt)}
      ${numField('girth', 'Knieumfang', 'cm', d.girth, 'decimal')}
    </div>
    <p class="muted tiny">Winkel und Umfang nur eintragen, wenn gemessen (z. B. bei der Physio oder mit Maßband an derselben Stelle).</p>
    <label class="lbl" for="kneeNote">Beschwerden / Verlauf</label>
    <textarea id="kneeNote" rows="2" placeholder="z. B. Ziehen nach dem Radfahren, besser nach Aufwärmen">${esc(d.kneeNote || '')}</textarea>
  </details>`;
}

function draw() {
  const d = cur();
  const prev = addDays(date, -1);
  const prevDay = S.days[prev];
  const isToday = date === isoDate();
  const sleepH = d.sleepMin != null ? Math.floor(d.sleepMin / 60) : '';
  const sleepM = d.sleepMin != null ? d.sleepMin % 60 : '';
  const acts = d.activities || [];

  checkEl.innerHTML = `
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

  <div id="status"></div>

  <section class="card">
    <h3>Befinden <span class="muted small">wie fühlst du dich ${isToday ? 'heute' : 'an diesem Tag'}?</span></h3>
    <div class="moods" id="mood" role="group" aria-label="Befinden">
      ${MOODS.map((m) => `<button class="mood ${d.mood === m.v ? 'on' : ''}" data-v="${m.v}" aria-pressed="${d.mood === m.v}" aria-label="${m.label}"><span>${m.em}</span><small>${m.label}</small></button>`).join('')}
    </div>
  </section>

  <section class="card">
    <h3>Morgen-Check <span class="muted small">für ${esc(fmtDate(prev))}</span></h3>
    <p class="muted small">Knie heute Morgen im Vergleich zu gestern Abend?</p>
    <div class="chips" id="morning">
      ${MORNING.map((o) => `<button class="chip ${prevDay?.morning === o.v ? 'on' : ''}" data-v="${o.v}">${o.label}</button>`).join('')}
    </div>
  </section>

  <section class="card">
    <h3>Knie</h3>
    <label class="lbl">Schmerz 0–10 <span class="muted">(${d.pain == null ? 'nicht erfasst' : d.pain})</span></label>
    <div class="scale" id="pain">
      ${[...Array(11).keys()].map((i) => `<button class="sc ${scaleCls(i)} ${d.pain === i ? 'on' : ''}" data-v="${i}">${i}</button>`).join('')}
    </div>
    ${d.pain != null ? '<button class="link small" id="painClear">Schmerzwert entfernen</button>' : ''}
    <label class="lbl">Wo?</label>
    <div class="chips" id="loc">
      ${LOCATIONS.map((l) => `<button class="chip ${d.painLoc?.includes(l.v) ? 'on' : ''}" data-v="${l.v}">${l.label}</button>`).join('')}
    </div>
    <div class="grid2">
      <div><label class="lbl">Schwellung</label>${yesNo('swelling', d.swelling)}</div>
      <div><label class="lbl">Hinken</label>${yesNo('limp', d.limp)}</div>
    </div>
    <details class="alarms" ${alarmsOf(d).length ? 'open' : ''}>
      <summary>Warnzeichen (nur ankreuzen, wenn passiert)</summary>
      ${ALARMS.map((a) => `<label class="check"><input type="checkbox" data-alarm="${a.k}" ${d.alarms?.[a.k] ? 'checked' : ''}> ${a.label}</label>`).join('')}
    </details>
    ${rehaDiary(d)}
  </section>

  <section class="card">
    <h3>Was ich heute gemacht habe</h3>
    <div class="chips" id="act">
      ${ACTIVITIES.map((a) => `<button class="chip ${acts.includes(a) ? 'on' : ''}" data-v="${esc(a)}">${esc(a)}</button>`).join('')}
    </div>
    ${(d.ext || []).length ? `<div class="ext-list">${d.ext.map((a) => {
      const linked = S.sessions.some((s) => s.extId === a.id);
      return `<div class="ext-row"><span class="small">⌚ ${a.time ? `<span class="muted">${esc(a.time)}</span> ` : ''}${esc(extText(a))}${a.name && a.name !== a.type ? ` <span class="muted">· ${esc(a.name)}</span>` : ''}</span>
        ${linked ? '<span class="muted small">als Training ✓</span>' : `<button class="btn ghost sm" data-ext="${esc(a.id)}">Als Training übernehmen</button>`}</div>`;
    }).join('')}</div>` : ''}
    <label class="lbl" for="note">Notiz</label>
    <textarea id="note" rows="3" placeholder="optional">${esc(d.note || '')}</textarea>
  </section>

  <section class="card" id="garmin">
    <h3>Gesundheitswerte <span class="muted small">alle optional</span></h3>
    <div class="grid2">
      ${numField('rhr', `Ruhepuls <span class="muted">(bpm)</span>${srcTag(d, 'rhr')}`, '', d.rhr)}
      ${numField('hrv', `HRV <span class="muted">(ms)</span>${srcTag(d, 'hrv')}`, '', d.hrv)}
      ${numField('sleepScore', `Sleep Score${srcTag(d, 'sleepScore')}`, '', d.sleepScore)}
      <div class="field"><label>Schlafdauer${srcTag(d, 'sleepMin')}</label>
        <div class="row"><input id="sleepH" type="number" inputmode="numeric" placeholder="h" value="${sleepH}" aria-label="Schlafdauer Stunden">
        <input id="sleepM" type="number" inputmode="numeric" placeholder="min" value="${sleepM}" aria-label="Schlafdauer Minuten"></div></div>
      ${numField('stress', `Stress${srcTag(d, 'stress')}`, '', d.stress)}
      ${numField('bodyBattery', `Body Battery${srcTag(d, 'bodyBattery')}`, '', d.bodyBattery)}
      ${numField('steps', `Schritte${srcTag(d, 'steps')}`, '', d.steps)}
      ${numField('activeMin', `Aktive Min.${srcTag(d, 'activeMin')}`, '', d.activeMin)}
      ${numField('vo2max', `VO₂max${srcTag(d, 'vo2max')}`, '', d.vo2max, 'decimal')}
      ${d.hrvSdnn != null ? numField('hrvSdnn', `HRV SDNN <span class="muted">(ms)</span>${srcTag(d, 'hrvSdnn')}`, '', d.hrvSdnn) : ''}
    </div>
    ${d.src ? '<p class="muted small">Markierte Werte wurden importiert. Änderst du einen, gilt er als dein eigener Wert und wird bei späteren Importen nicht überschrieben.</p>' : ''}
    <a class="small" href="#/import">⌚ Garmin abgleichen oder Werte importieren ›</a>
  </section>
  <p class="muted small center">Wird automatisch auf diesem Gerät gespeichert.</p>
  <h2 class="section-title">An Claude</h2>`;

  drawStatus();
  bind();
}

function drawStatus() {
  const d = cur();
  const prev = addDays(date, -1);
  const parts = [];
  const alarms = alarmsOf(d);
  if (alarms.length) {
    parts.push(alertBox('Arzt oder Physio kontaktieren', `${alarms.map((a) => a.label).join(', ')}. Belastung stoppen und abklären lassen.`));
  }
  parts.push(ampelCard(date === isoDate() ? 'Knie-Ampel heute' : 'Knie-Ampel dieser Tag', ampel(d)));
  const pa = ampel(S.days[prev]);
  if (pa.color) parts.push(`<div class="mini muted small">Vortag: <span class="dot ${pa.color} ${pa.provisional ? 'prov' : ''}"></span> ${pa.reasons.join(' · ')}${pa.provisional ? ' (Morgen-Check fehlt)' : ''}</div>`);

  if (date === isoDate() && planCovers(currentPlan(), date)) parts.push(planCard([ampel(d).color, pa.color]));

  const streak = redStreak(S.days, date);
  if (streak.span > THRESH.redDays) {
    parts.push(alertBox('Physio kontaktieren', `Die Ampel ist seit ${streak.span} Tagen rot (seit ${fmtDate(streak.from)}).`));
  }
  const hints = loadHints(S.days, date);
  if (hints.length) parts.push(hintBox('Heute leichter trainieren', hints));

  if (date === isoDate() && !S.weeks[weekStart(date)]) {
    parts.push('<a class="card linkcard" href="#/woche">⚖️ Wochen-Check: Gewicht dieser Woche noch nicht eingetragen ›</a>');
  }
  if (date === isoDate()) {
    const due = backupDue({ lastBackup: S.meta.lastBackup, every: S.meta.backupEvery ?? 14, hasData: hasUserData() });
    if (due) parts.push(backupNote(due));
  }
  $('#status', root).innerHTML = parts.join('');
}

/** Was der Trainingsplan für heute vorsieht; bei gelber oder roter Ampel mit Hinweis zum Bremsen */
function planCard(colors) {
  const plan = currentPlan();
  const list = planOn(plan, date);
  const slow = colors.some((c) => c === 'yellow' || c === 'red');
  if (!list.length) return '<a class="card linkcard" href="#/plan">Trainingsplan: heute Pause ›</a>';
  return `<section class="card"><h3>Heute laut Plan</h3>
    ${slow ? '<p class="small"><b>Knie-Ampel nicht grün:</b> heute nicht steigern. Geh eine Stufe zurück oder verschiebe die Einheit.</p>' : ''}
    ${list.map((p) => {
    const s = S.sessions.find((x) => x.date === date && x.tplId === p.tplId);
    return `<div class="row between plan-now"><span><b>${esc(p.name)}</b> <span class="muted small">${p.exercises.length ? `${p.exercises.length} Übungen` : p.minutes ? `${p.minutes} min` : ''}</span></span>
      ${s ? `<a class="link small" href="#/training/${s.id}">✓ erledigt</a>` : `<a class="btn sm" href="#/training/neu/${encodeURIComponent(p.tplId)}">Starten</a>`}</div>`;
  }).join('')}
    <a class="link small" href="#/kalender/${date}">Ansehen oder verschieben ›</a></section>`;
}

async function update(fn, redraw = true) {
  const d = structuredClone(cur());
  readInputs(d); // noch nicht gespeicherte Texteingaben nicht verlieren
  fn(d);
  await saveDay(d);
  if (redraw) draw(); else drawStatus();
  drawGlance(true);
}

const saveText = debounce(() => update(() => {}, false), 500);

function readInputs(d) {
  if (!$('#note', root)) return; // Ansicht wurde inzwischen verlassen
  // Änderst du einen importierten Wert, wird er zu deinem eigenen (Herkunft entfernen)
  const own = (k, v) => { if (d.src?.[k] && d[k] !== v) { d.src = { ...d.src }; delete d.src[k]; if (!Object.keys(d.src).length) delete d.src; } d[k] = v; };
  for (const inp of $$('[data-num]', root)) own(inp.dataset.num, num(inp.value));
  const h = num($('#sleepH', root).value);
  const m = num($('#sleepM', root).value);
  own('sleepMin', h == null && m == null ? null : (h || 0) * 60 + (m || 0));
  d.note = $('#note', root).value.trim();
  const kn = $('#kneeNote', root);
  if (kn) d.kneeNote = kn.value.trim();
}

function bind() {
  $$('[data-nav]', root).forEach((b) => b.addEventListener('click', () => {
    location.hash = `#/heute/${addDays(date, Number(b.dataset.nav))}`;
  }));
  $('#d', root).addEventListener('change', (e) => { if (e.target.value) location.hash = `#/heute/${e.target.value}`; });

  $('#morning', root).addEventListener('click', async (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    await update(() => {}, false);
    const prev = addDays(date, -1);
    const pd = structuredClone(S.days[prev] || { date: prev });
    pd.morning = pd.morning === v ? null : v;
    await saveDay(pd);
    draw();
    drawGlance(true);
  });

  $('#mood', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v != null) update((d) => { d.mood = d.mood === Number(v) ? null : Number(v); });
  });

  $('#pain', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v != null) update((d) => { d.pain = Number(v); });
  });
  $('#painClear', root)?.addEventListener('click', () => update((d) => { d.pain = null; }));

  $('#loc', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) update((d) => { d.painLoc = toggle(d.painLoc, v); });
  });
  $('#rdiary', root).addEventListener('toggle', (e) => { diaryOpen = e.target.open; });
  $('#when', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) update((d) => { d.painWhen = toggle(d.painWhen, v); });
  });
  $('#mob', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) update((d) => { d.mobility = d.mobility === v ? null : v; });
  });
  $('#cap', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) update((d) => { d.loadCap = d.loadCap === Number(v) ? null : Number(v); });
  });
  $('#act', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) update((d) => { d.activities = toggle(d.activities, v); });
  });

  $$('[data-yn]', root).forEach((g) => g.addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v == null) return;
    const key = g.dataset.yn;
    const val = v === 'true';
    update((d) => { d[key] = d[key] === val ? null : val; });
  }));

  $$('[data-alarm]', root).forEach((cb) => cb.addEventListener('change', () => {
    update((d) => { d.alarms = { ...(d.alarms || {}), [cb.dataset.alarm]: cb.checked }; });
    if (cb.checked) toast('Warnzeichen gespeichert – bitte Arzt oder Physio kontaktieren');
  }));

  $$('[data-ext]', root).forEach((b) => b.addEventListener('click', async () => {
    const a = (cur().ext || []).find((x) => x.id === b.dataset.ext);
    if (!a || S.sessions.some((s) => s.extId === a.id)) return;
    const cat = extCat(a.type);
    const base = { date, name: a.name && a.name !== a.type ? `${a.type} – ${a.name}` : a.type, cat, note: `Aus ${SRC[a.src] || a.src} übernommen`, extId: a.id, source: a.src, startedAt: Date.now() };
    await saveSession(cat === 'kraft' ? { ...base, kind: 'strength', duration: a.min, exercises: [] }
      : { ...base, kind: 'cardio', cardio: { minutes: a.min, mode: null, intervals: '', avgHr: a.avgHr, pain: null } });
    toast('Als Training eingetragen');
    draw();
    drawGlance(true);
  }));

  for (const inp of [...$$('[data-num]', root), $('#sleepH', root), $('#sleepM', root), $('#note', root), $('#kneeNote', root)]) {
    inp.addEventListener('input', saveText);
  }
}

function toggle(arr = [], v) {
  return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
}
