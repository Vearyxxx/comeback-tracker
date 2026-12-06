// Trainings-Log: Einheiten eintragen, Verlauf, Steigerungsvorschläge, Vorlagen bearbeiten.

import {
  S, saveSession, deleteSession, saveTemplates, addProgression, saveDay,
} from './store.js';
import { $, $$, esc, isoDate, fmtDate, num, toast } from './utils.js';
import {
  sessionsDesc, lastEntry, entrySummary, cardioSummary, targetText, valueKey, suggestionFor, allSuggestions,
} from './progress.js';
import { DISCLAIMER } from './common.js';
import {
  workoutListHtml, bindWorkoutList, actCard, catOf, CATS, CAT_ORDER,
} from './workouts.js';

let root;
let draft = null;

// =====================================================================
// Übersicht
// =====================================================================
export function renderList(el) {
  root = el;
  const sugg = allSuggestions();
  const sessions = sessionsDesc().slice(0, 40);

  root.innerHTML = `
  <h2 class="section-title" style="margin-top:4px">Training starten</h2>
  <section class="card" id="wkList">${workoutListHtml()}</section>

  ${sugg.length ? `<section class="card accent"><h3>Steigerungsvorschläge</h3>
    ${sugg.map(suggestionHtml).join('')}
    <p class="muted small">${esc(DISCLAIMER)}</p></section>` : ''}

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
      target: { sets: e.sets, min: e.min, max: e.max, unit: e.unit, side: e.side },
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
    // beim Bearbeiten 1 leere Zeile pro fehlendem Soll-Satz ergänzen
    for (const e of draft.exercises || []) {
      while (e.sets.length < (e.target?.sets || 0)) e.sets.push(emptySet());
    }
    if (draft.kind === 'strength') addMissingExercises(draft);
  } else {
    const t = S.templates.find((x) => x.id === tplId);
    if (!t) { root.innerHTML = '<p class="card">Vorlage nicht gefunden.</p>'; return; }
    draft = newFromTemplate(t);
  }
  dirty = false;
  root.addEventListener('input', () => { dirty = true; });
  drawEditor();
}

/** Übungen der Vorlage, die beim Speichern leer waren, wieder anbieten */
function addMissingExercises(d) {
  const t = S.templates.find((x) => x.id === d.tplId);
  if (!t?.exercises) return;
  for (const e of t.exercises) {
    if (!d.exercises.some((x) => x.exId === e.id)) {
      d.exercises.push({
        exId: e.id, name: e.name, target: { sets: e.sets, min: e.min, max: e.max, unit: e.unit, side: e.side }, sets: Array.from({ length: e.sets }, emptySet),
      });
    }
  }
}

const painOptions = (v) => `<option value="">–</option>${[...Array(11).keys()].map((i) => `<option value="${i}" ${v === i ? 'selected' : ''}>${i}</option>`).join('')}`;

function exerciseCard(e, i) {
  const key = valueKey(e.target);
  const last = lastEntry(e.exId, draft.id);
  const lastSets = last?.entry.sets || [];
  const sg = suggestionFor(e.exId);
  return `<section class="card ex" data-i="${i}">
    <div class="row between"><h3>${esc(e.name)}</h3><span class="muted small nowrap">${esc(targetText(e.target))}</span></div>
    ${last ? `<div class="muted small">Letztes Mal (${esc(fmtDate(last.session.date))}): ${esc(entrySummary(last.entry))}
      <button class="link small" data-copy="${i}">übernehmen</button></div>` : '<div class="muted small">Noch keine früheren Werte.</div>'}
    ${sg ? `<div class="sugg-inline">💡 Vorschlag: ${esc(sg.text)} <span class="muted small">(siehe Trainings-Übersicht)</span></div>` : ''}
    <table class="sets">
      <thead><tr><th>#</th><th>kg</th><th>${key === 'secs' ? 'Sek.' : 'Wdh.'}</th><th>Knie</th><th></th></tr></thead>
      <tbody>
        ${e.sets.map((s, j) => `<tr>
          <td class="muted">${j + 1}</td>
          <td><input data-f="weight" data-j="${j}" inputmode="decimal" value="${s.weight ?? ''}" placeholder="${lastSets[j]?.weight ?? ''}"></td>
          <td><input data-f="${key}" data-j="${j}" inputmode="numeric" value="${s[key] ?? ''}" placeholder="${lastSets[j]?.[key] ?? ''}"></td>
          <td><select data-f="pain" data-j="${j}">${painOptions(s.pain)}</select></td>
          <td><button class="x" data-del="${j}" aria-label="Satz löschen">×</button></td>
        </tr>`).join('')}
      </tbody>
    </table>
    <button class="btn ghost sm" data-add="${i}">+ Satz</button>
  </section>`;
}

/** Felder je nach Trainingsart: Stretching nur Dauer + Knie, HIIT ohne Locker/Intervall-Wahl */
function cardioCard() {
  const c = draft.cardio;
  const cat = catOf(draft);
  const mins = `<div class="field"><label for="cmin">Dauer (min)</label><input id="cmin" data-c="minutes" inputmode="numeric" value="${c.minutes ?? ''}" placeholder="z. B. 30"></div>`;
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
  <p class="muted small">Leere Sätze werden nicht gespeichert. Platzhalter zeigen die Werte vom letzten Mal.</p>`;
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
  $('#cancel', root).addEventListener('click', () => {
    if (dirty && draft.id == null && !confirm('Training verwerfen? Eingetragene Werte gehen verloren.')) return;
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
    card.addEventListener('input', (ev) => {
      const f = ev.target.dataset.f;
      if (!f) return;
      e.sets[Number(ev.target.dataset.j)][f] = num(ev.target.value);
    });
    card.addEventListener('change', (ev) => {
      const f = ev.target.dataset.f;
      if (f) e.sets[Number(ev.target.dataset.j)][f] = num(ev.target.value);
    });
    card.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.add != null) { e.sets.push(emptySet()); drawEditor(); }
      if (b.dataset.del != null) { e.sets.splice(Number(b.dataset.del), 1); drawEditor(); }
      if (b.dataset.copy != null) {
        const last = lastEntry(e.exId, draft.id);
        if (last) e.sets = last.entry.sets.map((s) => ({ ...s, pain: null }));
        drawEditor();
      }
    });
  });

  $('#save', root).addEventListener('click', save);
  $('#del', root)?.addEventListener('click', async () => {
    if (!confirm('Diese Einheit wirklich löschen?')) return;
    await deleteSession(draft.id);
    toast('Einheit gelöscht');
    location.hash = '#/training';
  });
}

async function save() {
  const s = structuredClone(draft);
  delete s.startedAt;
  if (s.kind === 'strength') {
    for (const e of s.exercises) {
      e.sets = e.sets.filter((x) => Object.values(x).some((v) => v != null));
    }
    s.exercises = s.exercises.filter((e) => e.sets.length);
    if (!s.exercises.length) { toast('Noch kein Satz eingetragen'); return; }
  } else if (Object.entries(s.cardio).every(([k, v]) => k === 'mode' || k === 'intervals' || v == null)) {
    toast('Bitte mindestens die Dauer eintragen');
    return;
  }
  s.note = (s.note || '').trim();
  await saveSession(s);

  // Einheit auch beim Tages-Check als Aktivität markieren
  const day = structuredClone(S.days[s.date] || { date: s.date });
  if (!(day.activities || []).includes(s.name)) {
    day.activities = [...(day.activities || []), s.name];
    await saveDay(day);
  }
  const isNew = draft.id == null;
  dirty = false;
  toast(isNew ? '💪 Training gespeichert – stark!' : 'Änderungen gespeichert');
  location.hash = isNew ? '#/heute' : '#/training';
}

// =====================================================================
// Vorlagen bearbeiten
// =====================================================================
let tdraft;

export function renderTemplates(el) {
  root = el;
  tdraft = structuredClone(S.templates);
  drawTemplates();
}

function slug(s) {
  return `${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'uebung'}-${Math.random().toString(36).slice(2, 6)}`;
}

function drawTemplates() {
  root.innerHTML = `
  <section class="card"><div class="row between"><h2>Vorlagen</h2><a class="link" href="#/training">Zurück</a></div>
  <p class="muted small">Änderungen gelten für neue Einheiten. Bereits gespeicherte Einheiten bleiben unverändert.</p></section>
  ${tdraft.map((t, ti) => `
  <section class="card tpl" data-t="${ti}">
    <div class="row"><input data-tf="name" value="${esc(t.name)}" aria-label="Name der Vorlage"><button class="x" data-tdel aria-label="Vorlage löschen">🗑</button></div>
    <div class="field"><label>Art</label><select data-tf="cat">${CAT_ORDER.filter((c) => CATS[c].kind === t.kind).map((c) => `<option value="${c}" ${catOf(t) === c ? 'selected' : ''}>${esc(CATS[c].label)}</option>`).join('')}</select></div>
    ${t.kind === 'cardio' ? `<div class="field"><label>Standard-Intervalle</label><input data-tf="intervals" value="${esc(t.intervals || '')}"></div>` : `
      ${t.exercises.map((e, ei) => `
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
      </div>`).join('')}
      <button class="btn ghost sm" data-eadd>+ Übung</button>`}
  </section>`).join('')}
  <div class="row wrap">
    ${CAT_ORDER.map((c) => `<button class="btn ghost sm" data-addcat="${c}">+ ${esc(CATS[c].label)}</button>`).join('')}
  </div>
  <div class="sticky-actions"><button class="btn block" id="tsave">Vorlagen speichern</button></div>`;
  bindTemplates();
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
        else if (k === 'name' || k === 'unit') e[k] = el.value;
        else e[k] = num(el.value);
      }
    });
    card.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      const row = b.closest('.exrow');
      const ei = row ? Number(row.dataset.e) : -1;
      if (b.hasAttribute('data-tdel')) {
        if (!confirm(`Vorlage „${t.name}“ löschen?`)) return;
        tdraft.splice(Number(card.dataset.t), 1);
      } else if (b.hasAttribute('data-edel')) {
        t.exercises.splice(ei, 1);
      } else if (b.hasAttribute('data-up') && ei > 0) {
        [t.exercises[ei - 1], t.exercises[ei]] = [t.exercises[ei], t.exercises[ei - 1]];
      } else if (b.hasAttribute('data-eadd')) {
        t.exercises.push({ id: slug('neue-uebung'), name: 'Neue Übung', sets: 3, min: 8, max: 12, unit: 'reps', side: false });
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
  $('#tsave', root).addEventListener('click', async () => {
    for (const t of tdraft) {
      for (const e of t.exercises || []) {
        if (!e.sets || e.sets < 1) e.sets = 1;
        if (e.min == null) e.min = e.max ?? 1;
        if (e.max == null || e.max < e.min) e.max = e.min;
      }
    }
    await saveTemplates(tdraft);
    toast('Vorlagen gespeichert');
    location.hash = '#/training';
  });
}
