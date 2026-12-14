// Trainings-Log: Einheiten eintragen, Verlauf, Steigerungsvorschläge, Vorlagen bearbeiten.

import {
  S, saveSession, deleteSession, saveTemplates, addProgression, saveDay, setMeta, addPhoto, getPhoto, getPhotos, deletePhoto,
} from './store.js';
import {
  $, $$, esc, isoDate, fmtDate, fmtNum, num, toast, resizeImage,
} from './utils.js';
import {
  sessionsDesc, lastEntry, entrySummary, cardioSummary, targetText, valueKey, suggestionFor, allSuggestions,
} from './progress.js';
import { DISCLAIMER, ask } from './common.js';
import {
  workoutListHtml, bindWorkoutList, actCard, catOf, CATS, CAT_ORDER, baseOf, applyCustomCats, BUILTIN_CATS, DOW,
} from './workouts.js';
import { entryVolume, newBests } from './trainstats.js';
import { currentPlan, planCovers, planEntry } from './plan.js';

let root;
let draft = null;

// =====================================================================
// Übersicht
// =====================================================================
export function renderList(el) {
  root = el;
  applyCustomCats(); // nicht gespeicherte Kategorie-Entwürfe verwerfen
  // Solange ein Plan läuft, bestimmt er die Steigerung – zwei Stimmen gleichzeitig wären zu viel
  const plan = currentPlan();
  const planned = planCovers(plan, isoDate());
  const sugg = planned ? [] : allSuggestions();
  const sessions = sessionsDesc().slice(0, 40);

  root.innerHTML = `
  <div class="row between title-row"><h2 class="section-title">Training starten</h2><span class="row"><a class="btn ghost sm" href="#/kalender">📅 Kalender</a><a class="btn ghost sm" href="#/training/statistik">📊 Statistik</a></span></div>
  <section class="card" id="wkList">${workoutListHtml()}</section>

  ${sugg.length ? `<section class="card accent"><h3>Steigerungsvorschläge</h3>
    ${sugg.map(suggestionHtml).join('')}
    <p class="muted small">${esc(DISCLAIMER)}</p></section>` : ''}

  ${planned ? `<p class="muted small center">Bis ${esc(fmtDate(plan.to))} gibt dein Plan die Steigerung vor. Danach erscheinen hier wieder Vorschläge.</p>` : ''}

  <h2 class="section-title">Verlauf</h2>
  ${sessions.length ? `<div class="acts">${sessions.map(actCard).join('')}</div>`
    : '<section class="card"><p class="muted">Noch keine Einheiten eingetragen – tippe oben auf ein Training.</p></section>'}`;
  bindWorkoutList($('#wkList', root));
  bindSuggestions(() => renderList(root));
}

function suggestionHtml(sg) {
  return `<div class="sugg" data-ex="${esc(sg.exId)}">
    <div><b>${esc(sg.name)}</b>: ${esc(sg.text)}</div>
    <div class="muted small">2× alle Sätze oben geschafft und Ampel grün (${sg.dates.map((d) => fmtDate(d)).join(', ')})</div>
    <div class="row"><button class="btn sm" data-acc="1">Übernehmen</button><button class="btn ghost sm" data-acc="0">Diese Woche nicht</button></div>
  </div>`;
}

function bindSuggestions(after) {
  $$('.sugg', root).forEach((el) => el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    const sg = suggestionFor(el.dataset.ex);
    if (!sg) return;
    await addProgression({
      date: isoDate(), exId: sg.exId, name: sg.name, text: sg.text, status: b.dataset.acc === '1' ? 'accepted' : 'declined',
    });
    toast(b.dataset.acc === '1' ? 'Steigerung vermerkt' : 'Vorschlag für diese Woche ausgeblendet');
    after();
  }));
}

// =====================================================================
// Einheit eintragen / bearbeiten
// =====================================================================
const emptySet = () => ({ weight: null, reps: null, secs: null, pain: null });
const tplTarget = (e) => ({ sets: e.sets, min: e.min, max: e.max, unit: e.unit, side: e.side, ...(e.rest ? { rest: e.rest } : {}) });
/** Aktuelle Übungs-Infos (Beschreibung, Bild, Pause) aus den Vorlagen */
const exInfo = (exId) => S.templates.flatMap((t) => t.exercises || []).find((e) => e.id === exId) || null;

/** Einheit aus dem eingefügten Plan: Soll-Werte des Tages, Felder bleiben leer */
const planTarget = (e) => ({ ...tplTarget(e), plan: true, ...(e.kg != null ? { kg: e.kg } : {}), ...(e.tip ? { tip: e.tip } : {}) });
const planExercise = (e) => ({ exId: e.id, name: e.name, target: planTarget(e), sets: Array.from({ length: e.sets }, emptySet) });
function newFromPlan(d) {
  const base = { date: d.date, tplId: d.tplId, name: d.name, kind: d.cat === 'kraft' ? 'strength' : 'cardio', cat: d.cat, note: '', startedAt: Date.now(), planNote: d.note, planMin: d.minutes };
  if (base.kind === 'cardio') return { ...base, cardio: { minutes: null, mode: d.cat === 'hiit' ? 'intervalle' : d.cat === 'stretching' ? null : 'locker', intervals: '', avgHr: null, pain: null } };
  return { ...base, duration: null, exercises: d.exercises.map(planExercise) };
}

function newFromTemplate(t) {
  const cat = catOf(t);
  const base = { date: isoDate(), tplId: t.id, name: t.name, kind: t.kind, cat, note: '', startedAt: Date.now() };
  if (t.kind === 'cardio') {
    const mode = cat === 'hiit' ? 'intervalle' : cat === 'stretching' ? null : 'locker';
    return { ...base, cardio: { minutes: null, mode, intervals: t.intervals || '', avgHr: null, pain: null } };
  }
  return {
    ...base,
    duration: null,
    exercises: t.exercises.map((e) => ({
      exId: e.id,
      name: e.name,
      target: tplTarget(e),
      sets: Array.from({ length: e.sets }, emptySet),
    })),
  };
}

export function renderEditor(el, { tplId, id }) {
  root = el;
  if (id != null) {
    const s = S.sessions.find((x) => x.id === id);
    if (!s) { root.innerHTML = '<p class="card">Einheit nicht gefunden.</p>'; return; }
    draft = structuredClone(s);
    // Robust gegen unvollständige Datensätze (z. B. aus alten oder fremden Backups)
    if (draft.kind === 'cardio') draft.cardio = draft.cardio && typeof draft.cardio === 'object' ? draft.cardio : { minutes: null, mode: null, intervals: '', avgHr: null, pain: null };
    else if (!Array.isArray(draft.exercises)) draft.exercises = [];
    // beim Bearbeiten 1 leere Zeile pro fehlendem Soll-Satz ergänzen
    for (const e of draft.exercises || []) {
      if (!Array.isArray(e.sets)) e.sets = [];
      while (e.sets.length < (e.target?.sets || 0)) e.sets.push(emptySet());
    }
    if (draft.kind === 'strength') addMissingExercises(draft);
  } else {
    const t = S.templates.find((x) => x.id === tplId);
    const p = planEntry(currentPlan(), isoDate(), tplId);
    if (!t && !p) { root.innerHTML = '<p class="card">Vorlage nicht gefunden.</p>'; return; }
    draft = p ? newFromPlan(p) : newFromTemplate(t);
  }
  dirty = false;
  root.addEventListener('input', () => { dirty = true; });
  drawEditor();
}

/** Übungen der Vorlage, die beim Speichern leer waren, wieder anbieten */
function addMissingExercises(d) {
  const p = planEntry(currentPlan(), d.date, d.tplId);
  if (p) {
    for (const e of p.exercises) if (!d.exercises.some((x) => x.exId === e.id)) d.exercises.push(planExercise(e));
    return;
  }
  if (d.exercises.some((x) => x.target?.plan)) return; // aus einem früheren Plan: nichts aus der Vorlage ergänzen
  const t = S.templates.find((x) => x.id === d.tplId);
  if (!t?.exercises) return;
  for (const e of t.exercises) {
    if (!d.exercises.some((x) => x.exId === e.id)) {
      d.exercises.push({
        exId: e.id, name: e.name, target: tplTarget(e), sets: Array.from({ length: e.sets }, emptySet),
      });
    }
  }
}

const painOptions = (v) => `<option value="">–</option>${[...Array(11).keys()].map((i) => `<option value="${i}" ${v === i ? 'selected' : ''}>${i}</option>`).join('')}`;

function exerciseCard(e, i) {
  const key = valueKey(e.target);
  const last = lastEntry(e.exId, draft.id);
  const lastSets = last?.entry.sets || [];
  const tg = e.target || {};
  const sg = tg.plan ? null : suggestionFor(e.exId);
  const info = exInfo(e.exId);
  const rest = tg.plan ? tg.rest : info?.rest ?? tg.rest;
  const phKg = (j) => (tg.plan && tg.kg != null ? tg.kg : lastSets[j]?.weight ?? '');
  const phVal = (j) => (tg.plan ? tg.max : lastSets[j]?.[key] ?? '');
  const vol = entryVolume(e);
  return `<section class="card ex" data-i="${i}">
    <div class="row between"><h3>${esc(e.name)}</h3><span class="muted small nowrap">${esc(targetText(e.target))}</span></div>
    ${info?.desc || info?.photoId != null ? `<details class="ex-info" data-photo="${info.photoId ?? ''}"><summary>Anleitung</summary>
      <div class="ex-img-box"></div>${info.desc ? `<p class="ex-desc">${esc(info.desc)}</p>` : ''}</details>` : ''}
    ${tg.plan ? `<div class="sugg-inline">Plan: ${esc(targetText(tg))}${tg.kg != null ? ` mit ${fmtNum(tg.kg)} kg` : ''}${tg.tip ? `<br><span class="small">${esc(tg.tip)}</span>` : ''}
      <br><button class="link small" data-plan="${i}">Planwerte eintragen</button></div>` : ''}
    ${last ? `<div class="muted small">Letztes Mal (${esc(fmtDate(last.session.date))}): ${esc(entrySummary(last.entry))}
      <button class="link small" data-copy="${i}">übernehmen</button></div>` : '<div class="muted small">Noch keine früheren Werte.</div>'}
    ${sg ? `<div class="sugg-inline">💡 Vorschlag: ${esc(sg.text)} <span class="muted small">(siehe Trainings-Übersicht)</span></div>` : ''}
    <table class="sets">
      <thead><tr><th>#</th><th>kg</th><th>${key === 'secs' ? 'Sek.' : 'Wdh.'}</th><th>Knie</th><th></th></tr></thead>
      <tbody>
        ${e.sets.map((s, j) => `<tr>
          <td class="muted">${j + 1}</td>
          <td><input data-f="weight" data-j="${j}" inputmode="decimal" value="${s.weight ?? ''}" placeholder="${phKg(j)}" aria-label="${esc(e.name)}, Satz ${j + 1}: Gewicht in kg"></td>
          <td><input data-f="${key}" data-j="${j}" inputmode="numeric" value="${s[key] ?? ''}" placeholder="${phVal(j)}" aria-label="${esc(e.name)}, Satz ${j + 1}: ${key === 'secs' ? 'Sekunden' : 'Wiederholungen'}"></td>
          <td><select data-f="pain" data-j="${j}" aria-label="${esc(e.name)}, Satz ${j + 1}: Knieschmerz">${painOptions(s.pain)}</select></td>
          <td><button class="x" data-del="${j}" aria-label="Satz ${j + 1} löschen">×</button></td>
        </tr>`).join('')}
      </tbody>
    </table>
    <div class="row between ex-foot">
      <button class="btn ghost sm" data-add="${i}">+ Satz</button>
      <button class="btn ghost sm" data-rest="${rest || 90}">⏱ Pause ${rest || 90} s</button>
    </div>
    <div class="muted small ex-vol" data-vol="${i}">${vol != null ? `Volumen: ${fmtNum(vol, 0)} kg` : ''}</div>
  </section>`;
}

// ---------- Pausen-Timer (läuft nur, solange die Einheit offen ist) ----------
let restTimer = null;
function startRest(secs) {
  clearInterval(restTimer);
  $('#restBar')?.remove();
  const end = Date.now() + secs * 1000;
  const bar = document.createElement('div');
  bar.id = 'restBar';
  bar.className = 'rest-bar';
  bar.setAttribute('role', 'timer');
  bar.innerHTML = '<span class="rest-t"></span><div class="rest-p"><i></i></div><button class="btn sm ghost" data-plus>+15 s</button><button class="btn sm" data-stop>Fertig</button>';
  document.body.append(bar); // außerhalb der Ansicht, damit Neuzeichnen (z. B. + Satz) den Timer nicht beendet
  window.addEventListener('hashchange', () => { clearInterval(restTimer); bar.remove(); }, { once: true });
  let until = end;
  const tick = () => {
    if (!bar.isConnected) { clearInterval(restTimer); return; }
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    bar.querySelector('.rest-t').textContent = `Pause ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    bar.querySelector('.rest-p i').style.width = `${Math.min(100, (left / secs) * 100)}%`;
    if (!left) {
      clearInterval(restTimer);
      navigator.vibrate?.([200, 100, 200]);
      toast('Pause vorbei – nächster Satz');
      bar.remove();
    }
  };
  bar.addEventListener('click', (e) => {
    if (e.target.closest('[data-stop]')) { clearInterval(restTimer); bar.remove(); }
    if (e.target.closest('[data-plus]')) { until += 15000; tick(); }
  });
  tick();
  restTimer = setInterval(tick, 250);
}

/** Felder je nach Trainingsart: Stretching nur Dauer + Knie, HIIT ohne Locker/Intervall-Wahl */
function cardioCard() {
  const c = draft.cardio;
  const cat = baseOf(catOf(draft));
  const mins = `<div class="field"><label for="cmin">Dauer (min)</label><input id="cmin" data-c="minutes" inputmode="numeric" value="${c.minutes ?? ''}" placeholder="${draft.planMin ?? 'z. B. 30'}"></div>`;
  const pain = `<div class="field"><label for="cpain">Knie-Schmerz dabei</label><select id="cpain" data-c="pain">${painOptions(c.pain)}</select></div>`;
  const hr = '<div class="field"><label for="chr">Ø Puls (optional)</label><input id="chr" data-c="avgHr" inputmode="numeric" value="' + (c.avgHr ?? '') + '"></div>';
  if (cat === 'stretching') {
    return `<section class="card"><div class="grid2">${mins}${pain}</div></section>`;
  }
  const intervals = `<div class="field"><label for="cint">${cat === 'hiit' ? 'Runden / Intervalle' : 'Intervalle'}</label><input id="cint" data-c="intervals" value="${esc(c.intervals || '')}" placeholder="${cat === 'hiit' ? 'z. B. 8 × 20 s / 10 s Pause' : 'z. B. 6 × 30 s zügig / 90 s locker'}"></div>`;
  if (cat === 'hiit') {
    return `<section class="card"><div class="grid2">${mins}${hr}${pain}</div>${intervals}</section>`;
  }
  return `<section class="card">
    <div class="grid2">
      ${mins}
      <div class="field"><label for="cmode">Art</label><select id="cmode" data-c="mode">
        <option value="locker" ${c.mode === 'locker' ? 'selected' : ''}>Locker</option>
        <option value="intervalle" ${c.mode === 'intervalle' ? 'selected' : ''}>Intervalle</option></select></div>
      ${hr}${pain}
    </div>
    ${intervals}
  </section>`;
}

const elapsedMin = () => (draft.startedAt ? Math.max(1, Math.round((Date.now() - draft.startedAt) / 60000)) : null);
let dirty = false;
let timerId = null;

function drawEditor() {
  const isNew = draft.id == null;
  const cat = catOf(draft);
  const canCopyAll = draft.kind === 'strength' && draft.exercises.some((e) => lastEntry(e.exId, draft.id));
  root.innerHTML = `
  <section class="card">
    <div class="row between">
      <div><div class="muted small">${esc(CATS[cat].label)}</div><h2>${esc(draft.name)}</h2></div>
      <button class="btn ghost sm" id="cancel">${isNew ? 'Abbrechen' : 'Zurück'}</button>
    </div>
    ${isNew && draft.startedAt ? `<div class="timer" aria-live="off">⏱ <span id="tmin">${elapsedMin()}</span> min seit Start
      <button class="link small" id="usetime">als Dauer übernehmen</button></div>` : ''}
    ${draft.planNote ? `<p class="small"><b>Plan:</b> ${esc(draft.planNote)}</p>` : ''}
    <div class="grid2">
      <div class="field"><label for="sdate">Datum</label><input type="date" id="sdate" value="${draft.date}" max="${isoDate()}"></div>
      ${draft.kind === 'strength' ? `<div class="field"><label for="sdur">Dauer (min, optional)</label><input id="sdur" inputmode="numeric" value="${draft.duration ?? ''}"></div>` : ''}
    </div>
    ${canCopyAll ? '<button class="btn ghost block" id="copyAll">↺ Alle Werte wie letztes Mal</button>' : ''}
  </section>
  ${draft.kind === 'cardio' ? cardioCard() : draft.exercises.length ? draft.exercises.map(exerciseCard).join('')
    : '<section class="card"><p class="muted">Dieses Training hat noch keine Übungen.</p><a class="btn ghost block" href="#/vorlagen">Übungen hinzufügen</a></section>'}
  <section class="card">
    <label class="lbl" for="snote">Notiz</label>
    <textarea id="snote" rows="2" placeholder="optional">${esc(draft.note || '')}</textarea>
  </section>
  <div class="sticky-actions">
    <button class="btn block big" id="save">${isNew ? '✓ Training beenden & speichern' : 'Änderungen speichern'}</button>
  </div>
  ${isNew ? '' : '<button class="btn danger block" id="del">Einheit löschen</button>'}
  <p class="muted small">Leere Sätze werden nicht gespeichert. Platzhalter zeigen die Planwerte oder die Werte vom letzten Mal.</p>`;
  bindEditor();
}

function setDuration(min) {
  if (draft.kind === 'cardio') draft.cardio.minutes = min; else draft.duration = min;
  const inp = $(draft.kind === 'cardio' ? '#cmin' : '#sdur', root);
  if (inp) inp.value = min;
  dirty = true;
}

function bindEditor() {
  clearInterval(timerId);
  if ($('#tmin', root)) {
    timerId = setInterval(() => {
      const el = $('#tmin', root);
      if (!el?.isConnected) { clearInterval(timerId); return; }
      el.textContent = elapsedMin();
    }, 30000);
  }
  $('#usetime', root)?.addEventListener('click', () => { setDuration(elapsedMin()); toast(`Dauer: ${elapsedMin()} min`); });
  $('#cancel', root).addEventListener('click', async () => {
    if (dirty && draft.id == null && !await ask({ title: 'Training verwerfen?', text: 'Eingetragene Werte gehen verloren.', ok: 'Verwerfen', cancel: 'Weiter eintragen', danger: true })) return;
    dirty = false;
    history.length > 1 ? history.back() : (location.hash = '#/training');
  });
  $('#copyAll', root)?.addEventListener('click', () => {
    for (const e of draft.exercises) {
      const last = lastEntry(e.exId, draft.id);
      if (last) e.sets = last.entry.sets.map((s) => ({ ...s, pain: null }));
    }
    dirty = true;
    drawEditor();
    toast('Werte übernommen – nur noch anpassen und Knie eintragen');
  });
  $('#sdate', root).addEventListener('change', (e) => { draft.date = e.target.value || draft.date; });
  $('#sdur', root)?.addEventListener('input', (e) => { draft.duration = num(e.target.value); });
  $('#snote', root).addEventListener('input', (e) => { draft.note = e.target.value; });

  $$('[data-c]', root).forEach((inp) => inp.addEventListener('input', () => {
    const k = inp.dataset.c;
    draft.cardio[k] = k === 'mode' || k === 'intervals' ? inp.value : num(inp.value);
  }));
  $$('select[data-c]', root).forEach((inp) => inp.addEventListener('change', () => {
    const k = inp.dataset.c;
    draft.cardio[k] = k === 'mode' ? inp.value : num(inp.value);
  }));

  $$('.ex', root).forEach((card) => {
    const e = draft.exercises[Number(card.dataset.i)];
    const showVol = () => {
      const v = entryVolume(e);
      const el = $('.ex-vol', card);
      if (el) el.textContent = v != null ? `Volumen: ${fmtNum(v, 0)} kg` : '';
    };
    card.addEventListener('input', (ev) => {
      const f = ev.target.dataset.f;
      if (!f) return;
      e.sets[Number(ev.target.dataset.j)][f] = num(ev.target.value);
      showVol();
    });
    $('.ex-info', card)?.addEventListener('toggle', async (ev) => {
      const det = ev.target;
      const id = det.dataset.photo;
      const box = $('.ex-img-box', det);
      if (!det.open || id === '' || box.firstChild) return;
      const p = await getPhoto(Number(id));
      if (p?.blob) box.innerHTML = `<img class="ex-img" alt="Bild zu ${esc(e.name)}" src="${URL.createObjectURL(p.blob)}">`;
    });
    card.addEventListener('change', (ev) => {
      const f = ev.target.dataset.f;
      if (f) e.sets[Number(ev.target.dataset.j)][f] = num(ev.target.value);
    });
    card.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.rest != null) { startRest(Number(b.dataset.rest)); return; }
      if (b.dataset.add != null) { e.sets.push(emptySet()); drawEditor(); }
      if (b.dataset.del != null) { e.sets.splice(Number(b.dataset.del), 1); drawEditor(); }
      if (b.dataset.plan != null) {
        const t = e.target;
        e.sets = e.sets.map((s) => ({ ...s, ...(t.kg != null ? { weight: t.kg } : {}), [valueKey(t)]: t.max }));
        dirty = true;
        drawEditor();
      }
      if (b.dataset.copy != null) {
        const last = lastEntry(e.exId, draft.id);
        if (last) e.sets = last.entry.sets.map((s) => ({ ...s, pain: null }));
        drawEditor();
      }
    });
  });

  $('#save', root).addEventListener('click', save);
  $('#del', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Einheit löschen?', text: 'Die Einheit kommt in den Papierkorb und lässt sich 30 Tage lang zurückholen (Mehr → Papierkorb).', ok: 'Löschen', danger: true })) return;
    await deleteSession(draft.id);
    toast('Einheit in den Papierkorb verschoben');
    location.hash = '#/training';
  });
}

async function save() {
  const s = structuredClone(draft);
  delete s.startedAt;
  delete s.planNote;
  delete s.planMin;
  if (s.kind === 'strength') {
    for (const e of s.exercises) {
      e.sets = e.sets.filter((x) => Object.values(x).some((v) => v != null));
    }
    s.exercises = s.exercises.filter((e) => e.sets.length);
    if (!s.exercises.length) { toast('Noch kein Satz eingetragen', 'warn'); return; }
  } else if (Object.entries(s.cardio).every(([k, v]) => k === 'mode' || k === 'intervals' || v == null)) {
    toast('Bitte mindestens die Dauer eintragen', 'warn');
    return;
  }
  s.note = (s.note || '').trim();
  const saved = await saveSession(s);
  const bests = s.kind === 'strength' ? newBests(saved) : [];
  clearInterval(restTimer);

  // Einheit auch beim Tages-Check als Aktivität markieren
  const day = structuredClone(S.days[s.date] || { date: s.date });
  if (!(day.activities || []).includes(s.name)) {
    day.activities = [...(day.activities || []), s.name];
    await saveDay(day);
  }
  const isNew = draft.id == null;
  dirty = false;
  const pbText = bests.length ? ` 🏅 Neue Bestleistung: ${bests.slice(0, 2).map((b) => `${b.name} ${b.text}`).join(', ')}${bests.length > 2 ? ` (+${bests.length - 2})` : ''}` : '';
  toast(`${isNew ? '💪 Training gespeichert – stark!' : 'Änderungen gespeichert'}${pbText}`);
  location.hash = isNew ? '#/heute' : '#/training';
}

// =====================================================================
// Vorlagen bearbeiten
// =====================================================================
let tdraft;
let tcats; // eigene Kategorien (Entwurf)

export async function renderTemplates(el) {
  root = el;
  tdraft = structuredClone(S.templates);
  tcats = structuredClone(S.meta.customCats || []);
  applyCustomCats(tcats);
  drawTemplates();
  cleanOrphanPhotos();
}

/** Übungsbilder, die keiner Vorlage mehr gehören (z. B. ersetzt, ohne zu speichern), entfernen */
async function cleanOrphanPhotos() {
  const used = new Set(S.templates.flatMap((t) => (t.exercises || []).map((e) => e.photoId)).filter((x) => x != null));
  for (const p of await getPhotos()) {
    if (p.kind === 'exercise' && !used.has(p.id) && !tdraft.some((t) => (t.exercises || []).some((e) => e.photoId === p.id))) await deletePhoto(p.id);
  }
}

function slug(s) {
  return `${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'uebung'}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Bekannte Übungen (aus allen Vorlagen und gespeicherten Einheiten) zum Wiederverwenden */
function libraryOptions(t) {
  const have = new Set((t.exercises || []).map((e) => e.id));
  const map = new Map();
  for (const x of tdraft.flatMap((tp) => tp.exercises || [])) if (!map.has(x.id)) map.set(x.id, x);
  for (const s of S.sessions) for (const e of s.exercises || []) if (!map.has(e.exId)) map.set(e.exId, { id: e.exId, name: e.name, ...e.target });
  return [...map.values()].filter((x) => !have.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

function exRow(e, ei) {
  return `
      <div class="exrow" data-e="${ei}">
        <div class="row"><input data-ef="name" value="${esc(e.name)}" aria-label="Übung">
          <button class="x" data-up aria-label="nach oben">↑</button><button class="x" data-edel aria-label="Übung löschen">×</button></div>
        <div class="row small">
          <label>Sätze<input data-ef="sets" inputmode="numeric" value="${e.sets}"></label>
          <label>von<input data-ef="min" inputmode="numeric" value="${e.min}"></label>
          <label>bis<input data-ef="max" inputmode="numeric" value="${e.max}"></label>
          <label>Einheit<select data-ef="unit"><option value="reps" ${e.unit !== 's' ? 'selected' : ''}>Wdh.</option><option value="s" ${e.unit === 's' ? 'selected' : ''}>Sek.</option></select></label>
          <label class="cb">/Seite<input type="checkbox" data-ef="side" ${e.side ? 'checked' : ''}></label>
        </div>
        <details class="ex-more">
          <summary>Beschreibung, Pause & Bild${e.desc || e.rest || e.photoId != null ? ' ✓' : ''}</summary>
          <label class="lbl">Beschreibung / Ausführung</label>
          <textarea data-ef="desc" rows="3" placeholder="z. B. Knie über dem Fuß, langsam ablassen (3 s)">${esc(e.desc || '')}</textarea>
          <div class="row small"><label>Pause (s)<input data-ef="rest" inputmode="numeric" value="${e.rest ?? ''}" placeholder="90"></label></div>
          <div class="ex-photo">
            ${e.photoId != null ? `<div class="ex-thumb" data-pid="${e.photoId}"></div><button class="btn ghost sm" data-imgdel>Bild entfernen</button>` : ''}
            <label class="btn ghost sm file-btn">${e.photoId != null ? 'Bild ersetzen' : '+ Bild / GIF'}<input type="file" accept="image/*" data-img hidden></label>
          </div>
          <p class="muted tiny">Bilder bleiben auf diesem Gerät und sind im Backup enthalten. GIFs bis 3 MB bleiben animiert.</p>
        </details>
      </div>`;
}

function drawTemplates() {
  root.innerHTML = `
  <section class="card"><div class="row between"><h2>Pläne & Übungen</h2><a class="link" href="#/training">Zurück</a></div>
  <p class="muted small">Änderungen gelten für neue Einheiten. Bereits gespeicherte Einheiten bleiben unverändert. Geplante Tage erscheinen im Wochenplan und Kalender.</p></section>
  ${tdraft.map((t, ti) => `
  <section class="card tpl" data-t="${ti}">
    <div class="row"><input data-tf="name" value="${esc(t.name)}" aria-label="Name des Trainings"><button class="x" data-tdel aria-label="Training löschen">🗑</button></div>
    <div class="field"><label>Art</label><select data-tf="cat">${CAT_ORDER.filter((c) => CATS[c].kind === t.kind).map((c) => `<option value="${c}" ${catOf(t) === c ? 'selected' : ''}>${esc(CATS[c].label)}</option>`).join('')}</select></div>
    <span class="lbl">Geplante Tage</span>
    <div class="chips days" role="group" aria-label="Geplante Tage">${DOW.map((d, i) => `<button class="chip ${(t.days || []).includes(i + 1) ? 'on' : ''}" data-day="${i + 1}">${d}</button>`).join('')}</div>
    ${t.kind === 'cardio' ? `<div class="field"><label>Standard-Intervalle</label><input data-tf="intervals" value="${esc(t.intervals || '')}"></div>` : `
      ${t.exercises.map(exRow).join('')}
      <div class="row wrap">
        <button class="btn ghost sm" data-eadd>+ Neue Übung</button>
        ${libraryOptions(t).length ? `<select data-lib aria-label="Vorhandene Übung hinzufügen"><option value="">+ Vorhandene Übung …</option>${libraryOptions(t).map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
      </div>`}
  </section>`).join('')}
  <div class="row wrap">
    ${CAT_ORDER.map((c) => `<button class="btn ghost sm" data-addcat="${c}">+ ${esc(CATS[c].label)}</button>`).join('')}
  </div>

  <section class="card">
    <h3>Eigene Kategorien</h3>
    ${tcats.length ? `<ul class="notes">${tcats.map((c, i) => `<li class="row between"><span><b>${esc(c.label)}</b> <span class="muted small">wie ${esc(CATS[c.base]?.label || c.base)}</span></span><button class="x" data-catdel="${i}" aria-label="Kategorie ${esc(c.label)} löschen">×</button></li>`).join('')}</ul>` : '<p class="muted small">Z. B. „Reha-Übungen“, „Klettern“ oder „Fußball-Technik“.</p>'}
    <div class="grid2">
      <div class="field"><label for="ncName">Name</label><input id="ncName" placeholder="z. B. Klettern"></div>
      <div class="field"><label for="ncBase">Erfassen wie</label><select id="ncBase">${BUILTIN_CATS.map((c) => `<option value="${c}">${esc(CATS[c].label)}${CATS[c].kind === 'strength' ? ' (Sätze)' : ' (Dauer)'}</option>`).join('')}</select></div>
    </div>
    <button class="btn ghost sm block" id="ncAdd">Kategorie anlegen</button>
  </section>
  <div class="sticky-actions"><button class="btn block" id="tsave">Speichern</button></div>`;
  bindTemplates();
  $$('.ex-thumb', root).forEach(async (box) => {
    const p = await getPhoto(Number(box.dataset.pid));
    if (p?.blob) box.innerHTML = `<img alt="" src="${URL.createObjectURL(p.blob)}">`;
  });
}

async function imageBlob(file) {
  if (file.type === 'image/gif' && file.size <= 3 * 1024 * 1024) return file; // Animation erhalten
  return resizeImage(file, 900);
}

function bindTemplates() {
  $$('.tpl', root).forEach((card) => {
    const t = tdraft[Number(card.dataset.t)];
    card.addEventListener('input', (ev) => {
      const el = ev.target;
      if (el.dataset.tf) t[el.dataset.tf] = el.value;
      if (el.dataset.ef) {
        const e = t.exercises[Number(el.closest('.exrow').dataset.e)];
        const k = el.dataset.ef;
        if (k === 'side') e.side = el.checked;
        else if (k === 'name' || k === 'unit' || k === 'desc') e[k] = el.value;
        else e[k] = num(el.value);
      }
    });
    card.addEventListener('change', async (ev) => {
      const el = ev.target;
      if (el.matches('[data-lib]') && el.value) {
        const src = libraryOptions(t).find((x) => x.id === el.value);
        if (src) t.exercises.push({ id: src.id, name: src.name, sets: src.sets || 3, min: src.min ?? 8, max: src.max ?? 12, unit: src.unit || 'reps', side: !!src.side, ...(src.desc ? { desc: src.desc } : {}), ...(src.rest ? { rest: src.rest } : {}), ...(src.photoId != null ? { photoId: src.photoId } : {}) });
        drawTemplates();
        return;
      }
      if (el.matches('[data-img]') && el.files?.[0]) {
        const e = t.exercises[Number(el.closest('.exrow').dataset.e)];
        try {
          const id = await addPhoto({ kind: 'exercise', date: isoDate(), blob: await imageBlob(el.files[0]), added: new Date().toISOString() });
          e.photoId = id;
          toast('Bild hinzugefügt – Speichern nicht vergessen');
        } catch (err) {
          toast(`Bild konnte nicht gelesen werden (${err.message})`, 'error');
        }
        drawTemplates();
      }
    });
    card.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      const row = b.closest('.exrow');
      const ei = row ? Number(row.dataset.e) : -1;
      if (b.dataset.day) {
        const d = Number(b.dataset.day);
        t.days = (t.days || []).includes(d) ? t.days.filter((x) => x !== d) : [...(t.days || []), d].sort();
        b.classList.toggle('on');
        return;
      }
      if (b.hasAttribute('data-tdel')) {
        if (!await ask({ title: `Training „${t.name}“ löschen?`, text: 'Gespeicherte Einheiten bleiben erhalten. Die Änderung gilt erst nach „Speichern“.', ok: 'Löschen', danger: true })) return;
        tdraft.splice(Number(card.dataset.t), 1);
      } else if (b.hasAttribute('data-edel')) {
        t.exercises.splice(ei, 1);
      } else if (b.hasAttribute('data-up') && ei > 0) {
        [t.exercises[ei - 1], t.exercises[ei]] = [t.exercises[ei], t.exercises[ei - 1]];
      } else if (b.hasAttribute('data-eadd')) {
        t.exercises.push({ id: slug('neue-uebung'), name: 'Neue Übung', sets: 3, min: 8, max: 12, unit: 'reps', side: false });
      } else if (b.hasAttribute('data-imgdel')) {
        delete t.exercises[ei].photoId; // Bild wird beim Speichern bzw. nächsten Öffnen entfernt, wenn nicht mehr benutzt
      } else return;
      drawTemplates();
    });
  });
  // Checkbox/Select feuern "change" statt "input"
  $$('select[data-ef], select[data-tf], input[type=checkbox][data-ef]', root).forEach((el) => el.addEventListener('change', () => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }));
  $$('[data-addcat]', root).forEach((b) => b.addEventListener('click', () => {
    const c = b.dataset.addcat;
    const k = CATS[c].kind;
    tdraft.push({ id: slug(c), name: `Neues Training (${CATS[c].label})`, kind: k, cat: c, ...(k === 'strength' ? { exercises: [] } : { intervals: '' }) });
    drawTemplates();
    root.querySelector('.tpl:last-of-type input')?.focus();
  }));
  $('#ncAdd', root).addEventListener('click', () => {
    const label = $('#ncName', root).value.trim();
    if (!label) { toast('Bitte einen Namen eingeben', 'warn'); $('#ncName', root).focus(); return; }
    if (Object.values(CATS).some((c) => c.label.toLowerCase() === label.toLowerCase())) { toast('Diese Kategorie gibt es schon'); return; }
    tcats.push({ id: `c-${Date.now().toString(36)}`, label, base: $('#ncBase', root).value });
    applyCustomCats(tcats);
    drawTemplates();
    toast(`„${label}“ angelegt – jetzt unten ein Training dafür hinzufügen`);
  });
  $$('[data-catdel]', root).forEach((b) => b.addEventListener('click', async () => {
    const c = tcats[Number(b.dataset.catdel)];
    const used = tdraft.filter((t) => t.cat === c.id).length;
    if (!await ask({ title: `Kategorie „${c.label}“ löschen?`, text: `${used ? `${used} Training(s) werden zu „${CATS[c.base].label}“.\n` : ''}Gespeicherte Einheiten bleiben erhalten.`, ok: 'Löschen', danger: true })) return;
    tdraft.forEach((t) => { if (t.cat === c.id) t.cat = c.base; });
    tcats.splice(Number(b.dataset.catdel), 1);
    applyCustomCats(tcats);
    drawTemplates();
  }));
  $('#tsave', root).addEventListener('click', async () => {
    for (const t of tdraft) {
      for (const e of t.exercises || []) {
        if (!e.sets || e.sets < 1) e.sets = 1;
        if (e.min == null) e.min = e.max ?? 1;
        if (e.max == null || e.max < e.min) e.max = e.min;
        if (!e.desc?.trim()) delete e.desc;
        if (!e.rest) delete e.rest;
      }
      if (!t.days?.length) delete t.days;
    }
    await setMeta('customCats', tcats);
    applyCustomCats(tcats);
    await saveTemplates(tdraft);
    toast('Gespeichert');
    location.hash = '#/training';
  });
}
