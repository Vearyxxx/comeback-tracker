// Multi-Workout: Kategorien (Kraft, Cardio, HIIT, Stretching), Trainings-Liste mit Status,
// Ein-Tipp-Start, neues Training anlegen, Bottom-Sheet für „Training starten“ und Workout-Karten.

import { S, saveTemplates } from './store.js';
import { esc, isoDate, addDays, weekStart, fmtDate, toast } from './utils.js';
import { GOALS } from './logic.js';
import { sessionsDesc } from './progress.js';
import { openSheet } from './common.js';
import {
  currentPlan, planCovers, planOn, planEntry,
} from './plan.js';

// ---------- Icons ----------
const P = {
  dumbbell: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9 7.5 6H5.5M15 9l-3 8h-6.5"/>',
  run: '<circle cx="14.5" cy="4.5" r="2"/><path d="M7 21l3.5-6 3 2.5V22M5 12.5l3.5-3.5 4.5 1 2.5 3.5 3.5 1M10.5 15 9.5 9.5"/>',
  bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  stretch: '<circle cx="12" cy="4" r="2"/><path d="M3.5 8.5 12 11l8.5-2.5M12 11v4.5L8 21.5M12 15.5l4 6"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5 10 17.5 19 7.5"/>',
};
export const svg = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
export const ICON_PATHS = P;

// ---------- Kategorien ----------
// kind = wie die Einheit erfasst wird: 'strength' (Sätze) oder 'cardio' (Dauer, Knie, …)
export const CATS = {
  kraft: { label: 'Kraft', icon: 'dumbbell', kind: 'strength', defName: 'Kraft' },
  cardio: { label: 'Cardio', icon: 'bike', kind: 'cardio', defName: 'Cardio' },
  hiit: { label: 'HIIT', icon: 'bolt', kind: 'cardio', defName: 'HIIT' },
  stretching: { label: 'Stretching & Mobility', icon: 'stretch', kind: 'cardio', defName: 'Stretching & Mobility' },
};
export const CAT_ORDER = ['kraft', 'cardio', 'hiit', 'stretching'];
export const BUILTIN_CATS = [...CAT_ORDER];

/** Basis-Kategorie (bestimmt Icon, Farbe und Eingabefelder); eigene Kategorien erben von einer eingebauten */
export const baseOf = (cat) => CATS[cat]?.base || cat;

/** Eigene Kategorien aus S.meta.customCats in CATS / CAT_ORDER übernehmen (nach dem Laden und nach Änderungen) */
export function applyCustomCats(list = S.meta.customCats || []) {
  for (const k of Object.keys(CATS)) if (CATS[k].custom) delete CATS[k];
  CAT_ORDER.length = 0;
  CAT_ORDER.push(...BUILTIN_CATS);
  for (const c of list) {
    const b = CATS[c.base] ? c.base : 'kraft';
    CATS[c.id] = { label: c.label, icon: CATS[b].icon, kind: CATS[b].kind, defName: c.label, base: b, custom: true };
    CAT_ORDER.push(c.id);
  }
}

export function catOf(x) {
  if (x?.cat && CATS[x.cat]) return x.cat;
  const tpl = x?.tplId ? S.templates.find((t) => t.id === x.tplId) : null;
  if (tpl?.cat && CATS[tpl.cat]) return tpl.cat;
  return (x?.kind || tpl?.kind) === 'strength' ? 'kraft' : 'cardio';
}

function iconFor(x) {
  const cat = catOf(x);
  if (baseOf(cat) === 'cardio' && /lauf|run|jog/i.test(x?.name || '')) return 'run';
  return CATS[cat].icon;
}

// ---------- Workout-Karte (Verlauf, Heute) ----------
const sessMinutes = (s) => (s.kind === 'cardio' ? s.cardio?.minutes : s.duration) ?? null;

export function relDate(d) {
  const t = isoDate();
  if (d === t) return 'Heute';
  if (d === addDays(t, -1)) return 'Gestern';
  return fmtDate(d);
}

export function actCard(s) {
  const cat = catOf(s);
  const meta = [];
  const mins = sessMinutes(s);
  if (mins != null) meta.push(`${mins} min`);
  if (s.kind === 'cardio') {
    const c = s.cardio || {};
    if (baseOf(cat) === 'cardio' && c.mode) meta.push(c.mode === 'intervalle' ? 'Intervalle' : 'locker');
    if (c.avgHr != null) meta.push(`Ø ${c.avgHr} bpm`);
    if (c.pain != null) meta.push(`Knie ${c.pain}`);
  } else {
    const n = s.exercises?.length || 0;
    meta.push(`${n} ${n === 1 ? 'Übung' : 'Übungen'}`);
    const pains = (s.exercises || []).flatMap((e) => e.sets || []).map((x) => x.pain).filter((x) => x != null);
    if (pains.length) meta.push(`Knie max ${Math.max(...pains)}`);
  }
  return `<a class="act" href="#/training/${s.id}" aria-label="${esc(s.name)}, ${esc(relDate(s.date))}, ${esc(meta.join(', '))} – bearbeiten">
    <span class="act-i ${baseOf(cat)}">${svg(iconFor(s))}</span>
    <span class="act-b">
      <span class="act-t">${esc(s.name)}<span>${esc(relDate(s.date))}</span></span>
      <span class="act-m">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</span>
    </span>
    <span class="act-chev" aria-hidden="true">›</span>
  </a>`;
}

// ---------- Trainings-Liste mit Status ----------
function tplStatus(t, today, ws) {
  const list = sessionsDesc().filter((s) => s.tplId === t.id);
  return {
    today: list.find((s) => s.date === today) || null,
    last: list[0] || null,
    week: list.filter((s) => s.date >= ws && s.date <= today).length,
  };
}

// ---------- Wochenplan: geplante Wochentage je Training (1 = Mo … 7 = So) ----------
export const DOW = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const isoDow = (date) => new Date(`${date}T12:00`).getDay() || 7;
export const plannedOn = (t, date) => (t.days || []).includes(isoDow(date));

/**
 * Geplante Trainings eines Tages. Im Zeitraum des eingefügten Plans zählen nur dessen Termine,
 * sonst die festen Wochentage der Trainings.
 */
export function plannedItems(date, templates = S.templates, plan = currentPlan()) {
  if (planCovers(plan, date)) return planOn(plan, date).map((d) => ({ id: d.tplId, name: d.name, cat: d.cat, entry: d }));
  return templates.filter((t) => plannedOn(t, date)).map((t) => ({ id: t.id, name: t.name, cat: catOf(t) }));
}

/** Plan einer Woche: pro Tag geplante Trainings und ob sie erledigt sind */
export function weekPlan(ws, templates = S.templates, sessions = S.sessions, plan = currentPlan()) {
  return DOW.map((label, i) => {
    const date = addDays(ws, i);
    const items = plannedItems(date, templates, plan).map(({ id, name, cat }) => ({
      id, name, cat, done: sessions.some((s) => s.date === date && s.tplId === id),
    }));
    return { date, label, items };
  });
}

function planStrip(today, ws) {
  const plan = weekPlan(ws);
  const all = plan.flatMap((d) => d.items);
  if (!all.length) return '';
  const done = all.filter((x) => x.done).length;
  return `<div class="plan-strip" role="group" aria-label="Trainingsplan dieser Woche">
    <div class="row between"><b class="small">Plan dieser Woche</b><span class="muted small">${done} von ${all.length} erledigt</span></div>
    <div class="plan-days">${plan.map((d) => `<div class="pd-day ${d.date === today ? 'today' : ''} ${d.date < today ? 'past' : ''}">
      <span>${d.label}</span>${d.items.map((x) => `<i class="pd-i ${baseOf(x.cat)} ${x.done ? 'done' : d.date < today ? 'missed' : ''}" title="${esc(x.name)}${x.done ? ' – erledigt' : ''}">${x.done ? '✓' : esc(x.name.slice(0, 1))}</i>`).join('')}
    </div>`).join('')}</div>
  </div>`;
}

/** „Heute laut Plan“ oben in der Trainings-Liste, inklusive Einheiten ohne eigene Vorlage */
function planTodayHtml(today, ws) {
  const plan = currentPlan();
  const link = `<a class="link small" href="#/plan">${plan ? 'Trainingsplan ansehen' : 'Trainingsplan einfügen'} ›</a>`;
  if (!planCovers(plan, today)) return link;
  const list = planOn(plan, today);
  const next = plan.days.find((d) => d.date > today);
  return `<h3 class="gap-top">Heute laut Plan</h3>
    ${list.length ? `<ul class="wk-list">${list.map((d) => rowHtml({ id: d.tplId, name: d.name, cat: d.cat }, today, ws)).join('')}</ul>`
    : `<p class="small">Pause.${next ? ` Als Nächstes: ${esc(next.name)} am ${esc(fmtDate(next.date, { weekday: 'long', day: 'numeric', month: 'long' }))}.` : ''}</p>`}
    ${link}`;
}

function rowHtml(t, today, ws) {
  const st = tplStatus(t, today, ws);
  let status;
  if (st.today) status = `<span class="wk-s ok">${svg('check')}Heute erledigt</span>`;
  else if (planCovers(currentPlan(), today) ? planEntry(currentPlan(), today, t.id) : plannedOn(t, today)) status = '<span class="wk-s plan">Heute geplant</span>';
  else if (st.last) status = `<span class="wk-s">Zuletzt: ${esc(relDate(st.last.date))}</span>`;
  else status = '<span class="wk-s">Noch nie gemacht</span>';
  const weekTxt = st.week ? `<span class="wk-w" aria-label="${st.week} mal diese Woche">${st.week}×</span>` : '';
  return `<li class="wk">
    <button class="wk-main" data-start="${esc(t.id)}" aria-label="${esc(t.name)} starten. ${st.today ? 'Heute schon erledigt.' : ''}">
      <span class="act-i ${baseOf(catOf(t))}">${svg(iconFor(t))}</span>
      <span class="wk-b"><span class="wk-n">${esc(t.name)} ${weekTxt}</span>${status}</span>
      <span class="wk-go">${svg('play')}</span>
    </button>
    ${st.today ? `<a class="wk-view" href="#/training/${st.today.id}">Ansehen</a>` : ''}
  </li>`;
}

export function workoutListHtml() {
  const today = isoDate();
  const ws = weekStart(today);
  const weekN = S.sessions.filter((s) => s.date >= ws && s.date <= today).length;
  const goal = GOALS.trainingsPerWeek;
  const pct = Math.min(100, Math.round((weekN / goal) * 100));
  const groups = CAT_ORDER.map((cat) => ({ cat, tpls: S.templates.filter((t) => catOf(t) === cat) }));
  const used = groups.filter((g) => g.tpls.length);
  const missing = groups.filter((g) => !g.tpls.length);

  return `
  <div class="wk-week" role="group" aria-label="Wochenziel">
    <div class="row between"><b>${weekN} von ${goal} Trainings diese Woche</b><span class="muted small">${weekN >= goal ? '🏆 geschafft' : `noch ${goal - weekN}`}</span></div>
    <div class="wk-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${weekN}"><span data-w="${pct}"></span></div>
  </div>
  ${planStrip(today, ws)}
  ${planTodayHtml(today, ws)}
  ${used.map(({ cat, tpls }) => {
    const n = S.sessions.filter((s) => s.date >= ws && s.date <= today && catOf(s) === cat).length;
    return `<details class="wk-cat" open>
      <summary><span class="wk-ci ${baseOf(cat)}">${svg(CATS[cat].icon)}</span>${esc(CATS[cat].label)}<span class="wk-cn">${n ? `${n}× diese Woche` : ''}</span></summary>
      <ul class="wk-list">${tpls.map((t) => rowHtml(t, today, ws)).join('')}</ul>
    </details>`;
  }).join('')}
  ${missing.length ? `<div class="wk-more"><span class="muted small">Weitere Trainingsarten:</span>
    <div class="chips">${missing.map(({ cat }) => `<button class="chip" data-new-cat="${cat}">${svg('plus', 'chip-i')}${esc(CATS[cat].label)}</button>`).join('')}</div></div>` : ''}
  <details class="wk-add">
    <summary>${svg('plus', 'chip-i')}Eigenes Training hinzufügen</summary>
    <label class="lbl" for="wkName">Name</label>
    <input id="wkName" placeholder="z. B. Mobility am Morgen" autocomplete="off" enterkeyhint="done">
    <span class="lbl" id="wkCatL">Art</span>
    <div class="chips" id="wkCat" role="radiogroup" aria-labelledby="wkCatL">
      ${CAT_ORDER.map((c, i) => `<button class="chip ${i === 0 ? 'on' : ''}" role="radio" aria-checked="${i === 0}" data-cat="${c}">${esc(CATS[c].label)}</button>`).join('')}
    </div>
    <button class="btn block" id="wkCreate">Anlegen</button>
  </details>
  <a class="link small" href="#/vorlagen">Trainings & Übungen bearbeiten ›</a>`;
}

async function createTemplate(name, cat) {
  const def = CATS[cat];
  const t = {
    id: `${cat}-${Date.now().toString(36)}`, name: name || def.defName, kind: def.kind, cat,
    ...(def.kind === 'strength' ? { exercises: [] } : { intervals: '' }),
  };
  await saveTemplates([...S.templates, t]);
  if (def.kind === 'strength') {
    toast('Angelegt – jetzt Übungen hinzufügen');
    location.hash = '#/vorlagen';
  } else {
    toast(`„${t.name}“ angelegt`);
    location.hash = `#/training/neu/${encodeURIComponent(t.id)}`;
  }
}

/** Klicks in der Trainings-Liste (im Sheet oder auf der Trainings-Seite) */
export function bindWorkoutList(el) {
  let newCat = CAT_ORDER[0];
  el.addEventListener('click', (e) => {
    const start = e.target.closest('[data-start]');
    if (start) { location.hash = `#/training/neu/${encodeURIComponent(start.dataset.start)}`; return; }
    const quick = e.target.closest('[data-new-cat]');
    if (quick) { createTemplate('', quick.dataset.newCat); return; }
    const c = e.target.closest('#wkCat [data-cat]');
    if (c) {
      newCat = c.dataset.cat;
      el.querySelectorAll('#wkCat .chip').forEach((b) => {
        const on = b === c;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on);
      });
      return;
    }
    if (e.target.closest('#wkCreate')) {
      const name = el.querySelector('#wkName').value.trim();
      if (!name) { toast('Bitte einen Namen eingeben', 'warn'); el.querySelector('#wkName').focus(); return; }
      createTemplate(name, newCat);
    }
  });
}

// ---------- Bottom-Sheet „Training starten“ ----------
export function openTrainingSheet() {
  openSheet({
    title: 'Training starten',
    html: workoutListHtml(),
    bind: (body) => bindWorkoutList(body),
    focus: '.wk-main, #wkName, [data-close]',
  });
}
