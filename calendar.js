// Trainingskalender: führt Krafttraining, Cardio, Reha (Knie-Einträge), Physiotherapie, Ruhetage
// und dokumentierte Aktivitäten (Tages-Check + importierte Aufzeichnungen) zusammen.
// Monats- und Wochenansicht, jeder Tag ist antippbar und zeigt alle Informationen des Tages.
//
// Ruhetage: ausdrücklich markiert (day.rest) – oder abgeleitet, wenn an einem vergangenen Tag etwas
// eingetragen ist, aber kein Training und keine Aktivität („kein Training eingetragen“).
// Tage ganz ohne Eintrag bleiben leer: Die App rät nicht, was an diesen Tagen war.

import { S, saveDay } from './store.js';
import {
  $, $$, esc, isoDate, addDays, weekStart, dateRange, fmtDate, fmtNum, fmtMin, toast,
} from './utils.js';
import { ampel, AMPEL_LABEL } from './logic.js';
import {
  CATS, catOf, baseOf, isoDow, plannedItems, actCard, DOW,
} from './workouts.js';
import { openSheet } from './common.js';
import {
  currentPlan, planCovers, entryHtml, bindMove,
} from './plan.js';
import { openPhysio } from './knee.js';
import { rehaParts, locText, extText } from './reports.js';
import { dayTotals } from './nutrition.js';

export const MARKERS = [
  { k: 'kraft', label: 'Kraft' },
  { k: 'cardio', label: 'Cardio' },
  { k: 'hiit', label: 'HIIT' },
  { k: 'stretching', label: 'Mobility' },
  { k: 'reha', label: 'Reha / Knie' },
  { k: 'physio', label: 'Physio' },
  { k: 'act', label: 'Aktivitäten' },
  { k: 'rest', label: 'Ruhetag' },
  { k: 'plan', label: 'Geplant' },
];

const hasKneeEntry = (d) => !!d && (d.pain != null || d.swelling != null || d.limp != null || d.painLoc?.length
  || d.painWhen?.length || d.mobility || d.loadCap != null || d.romFlex != null || d.romExt != null || d.girth != null || d.kneeNote
  || Object.values(d.alarms || {}).some(Boolean));

/**
 * Alles zu einem Tag (rein, getestet).
 * @param data { days, sessions, physio, templates, plan, today }
 */
export function dayInfo(date, data) {
  const { days = {}, sessions = [], physio = [], templates = [], plan = null, today = isoDate() } = data;
  const d = days[date] || null;
  const sess = sessions.filter((s) => s.date === date);
  const items = plannedItems(date, templates, plan);
  const planned = items.filter((t) => !sess.some((s) => s.tplId === t.id));
  const planRest = planCovers(plan, date) && !items.length && date >= today && !sess.length; // Pause laut Plan
  const phys = physio.filter((p) => p.date === date).sort((a, b) => ((a.time || '') < (b.time || '') ? -1 : 1));
  // „Nächster Termin“ aus einem früheren Eintrag – nur zeigen, solange für den Tag kein eigener Eintrag existiert
  const physNext = phys.length ? [] : physio.filter((p) => p.nextDate === date);
  const knee = hasKneeEntry(d) ? { a: ampel(d), d } : null;
  const acts = d?.activities || [];
  const ext = d?.ext || [];
  let rest = null;
  if (d?.rest) rest = 'marked';
  else if (d && date < today && !sess.length && !acts.length && !ext.length) rest = 'implicit';
  const markers = [];
  for (const s of sess) { const b = baseOf(catOf(s)); if (!markers.includes(b)) markers.push(b); }
  if (knee) markers.push('reha');
  if (phys.length || physNext.length) markers.push('physio');
  if (acts.length || ext.length) markers.push('act');
  if (rest) markers.push('rest');
  if (planned.length && date >= today) markers.push('plan');
  return { date, future: date > today, today: date === today, day: d, sessions: sess, planned, planRest, physio: phys, physioNext: physNext, knee, acts, ext, rest, markers };
}

/** Zusammenfassung über mehrere Tage (rein, getestet) */
export function periodSummary(infos) {
  const out = { kraft: 0, cardio: 0, hiit: 0, stretching: 0, trainingDays: 0, rehaDays: 0, physio: 0, actDays: 0, restMarked: 0, restImplicit: 0, minutes: 0 };
  for (const i of infos) {
    for (const s of i.sessions) {
      const b = baseOf(catOf(s));
      if (out[b] != null) out[b]++;
      const m = s.kind === 'cardio' ? s.cardio?.minutes : s.duration;
      if (m != null) out.minutes += m;
    }
    if (i.sessions.length) out.trainingDays++;
    if (i.knee) out.rehaDays++;
    out.physio += i.physio.length;
    if (i.acts.length || i.ext.length) out.actDays++;
    if (i.rest === 'marked') out.restMarked++;
    if (i.rest === 'implicit') out.restImplicit++;
  }
  return out;
}

const dataNow = () => ({ days: S.days, sessions: S.sessions, physio: S.physio || [], templates: S.templates, plan: currentPlan(), today: isoDate() });

// =====================================================================
// Seite #/kalender
// =====================================================================
let root;
let view = 'month';
let month = null; // 'YYYY-MM'
let wk = null; // Montag der angezeigten Woche
// Abgesichert lesen: Ein kaputter Wert darf den Start der App nicht verhindern
let hidden = new Set((() => {
  try { const v = JSON.parse(localStorage.getItem('calHidden') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
})());

export function render(el, start) {
  root = el;
  const t = isoDate();
  if (start) { month = start.slice(0, 7); wk = weekStart(start); }
  month ||= t.slice(0, 7);
  wk ||= weekStart(t);
  draw();
}

function shown(markers) { return markers.filter((m) => !hidden.has(m)); }

function markerDots(info) {
  const ms = shown(info.markers);
  return ms.map((m) => {
    if (m === 'reha') return `<i class="mk m-reha ${info.knee.a.color || 'none'}" title="Knie: ${esc(info.knee.a.color ? AMPEL_LABEL[info.knee.a.color] : 'eingetragen')}"></i>`;
    if (m === 'rest') return `<i class="mk m-rest ${info.rest}"></i>`;
    return `<i class="mk m-${m}"></i>`;
  }).join('');
}

function draw() {
  const today = isoDate();
  root.innerHTML = `
  <section class="card cal-top">
    <div class="seg" id="cView" role="tablist" aria-label="Ansicht">
      <button class="chip ${view === 'month' ? 'on' : ''}" data-v="month" role="tab" aria-selected="${view === 'month'}">Monat</button>
      <button class="chip ${view === 'week' ? 'on' : ''}" data-v="week" role="tab" aria-selected="${view === 'week'}">Woche</button>
    </div>
    <div class="chips cal-filter" id="cFilter" aria-label="Anzeigen">
      ${MARKERS.map((m) => `<button class="chip sm ${hidden.has(m.k) ? '' : 'on'}" data-f="${m.k}" aria-pressed="${!hidden.has(m.k)}"><i class="mk m-${m.k}${m.k === 'reha' ? ' green' : ''}${m.k === 'rest' ? ' marked' : ''}"></i>${esc(m.label)}</button>`).join('')}
    </div>
  </section>
  <div id="cBody">${view === 'month' ? monthHtml(today) : weekHtml(today)}</div>
  <p class="muted small center">Tag antippen für alle Details. Tage ohne Eintrag bleiben leer – die App rät nicht, was an diesen Tagen war.</p>`;
  bind();
}

function navRow(label, prevAttr, nextAttr) {
  return `<div class="row between cal-nav">
    <button class="btn ghost sm" ${prevAttr} aria-label="zurück">‹</button>
    <h3 class="center grow">${esc(label)}</h3>
    <button class="btn ghost sm" ${nextAttr} aria-label="weiter">›</button>
  </div>
  <div class="center"><button class="link small" data-goto-today>Heute</button></div>`;
}

function summaryHtml(sum) {
  const parts = [];
  const tr = sum.kraft + sum.cardio + sum.hiit + sum.stretching;
  parts.push(`<div><b>${tr}</b><span>Einheiten${sum.minutes ? ` · ${fmtNum(sum.minutes, 0)} min` : ''}</span></div>`);
  parts.push(`<div><b>${sum.rehaDays}</b><span>Tage Knie-Eintrag</span></div>`);
  parts.push(`<div><b>${sum.physio}</b><span>Physio</span></div>`);
  parts.push(`<div><b>${sum.restMarked + sum.restImplicit}</b><span>Ruhetage${sum.restImplicit ? ` (${sum.restMarked} markiert)` : ''}</span></div>`);
  const cats = ['kraft', 'cardio', 'hiit', 'stretching'].filter((k) => sum[k]).map((k) => `${esc(CATS[k]?.label || k)} ${sum[k]}`).join(' · ');
  return `<div class="kpis cal-kpis">${parts.join('')}</div>${cats ? `<p class="muted small center">${cats}${sum.actDays ? ` · Aktivitäten an ${sum.actDays} Tagen` : ''}</p>` : ''}`;
}

function monthHtml(today) {
  const [y, m] = month.split('-').map(Number);
  const nDays = new Date(y, m, 0).getDate();
  const first = `${month}-01`;
  const dates = dateRange(first, `${month}-${String(nDays).padStart(2, '0')}`);
  const data = dataNow();
  const infos = dates.map((d) => dayInfo(d, data));
  const lead = isoDow(first) - 1;
  const name = new Date(y, m - 1, 15).toLocaleDateString('de-AT', { month: 'long', year: 'numeric' });
  return `<section class="card">
    ${navRow(name, 'data-m="-1"', 'data-m="1"')}
    <div class="cal big" role="grid" aria-label="${esc(name)}">
      ${DOW.map((d) => `<span class="cal-h" role="columnheader">${d}</span>`).join('')}
      ${'<span></span>'.repeat(lead)}
      ${infos.map((i) => `<button class="cal-d ${i.today ? 'today' : ''} ${i.future ? 'future' : ''} ${i.rest === 'marked' && !hidden.has('rest') ? 'restday' : ''}" data-day="${i.date}" aria-label="${esc(ariaDay(i))}">
        <span>${Number(i.date.slice(8))}</span>
        <span class="cal-dots">${markerDots(i)}</span>
      </button>`).join('')}
    </div>
    ${summaryHtml(periodSummary(infos.filter((i) => !i.future)))}
  </section>`;
}

function ariaDay(i) {
  const p = [fmtDate(i.date)];
  if (i.sessions.length) p.push(i.sessions.map((s) => s.name).join(', '));
  if (i.knee) p.push(`Knie ${i.knee.a.color ? AMPEL_LABEL[i.knee.a.color] : 'eingetragen'}`);
  if (i.physio.length || i.physioNext.length) p.push('Physio');
  if (i.acts.length || i.ext.length) p.push('Aktivitäten');
  if (i.rest) p.push('Ruhetag');
  if (i.planned.length && !i.future && !i.today) { /* vergangene Pläne nicht als Vorwurf vorlesen */ } else if (i.planned.length) p.push(`geplant: ${i.planned.map((x) => x.name).join(', ')}`);
  if (i.planRest) p.push('Pause laut Plan');
  if (p.length === 1) p.push('kein Eintrag');
  return p.join(', ');
}

function weekHtml(today) {
  const dates = dateRange(wk, addDays(wk, 6));
  const data = dataNow();
  const infos = dates.map((d) => dayInfo(d, data));
  const label = `${fmtDate(wk, { day: '2-digit', month: '2-digit' })} – ${fmtDate(addDays(wk, 6), { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  return `<section class="card">
    ${navRow(label, 'data-w="-7"', 'data-w="7"')}
    <ul class="cal-week">
      ${infos.map((i) => `<li><button class="cw-day ${i.today ? 'today' : ''} ${i.future ? 'future' : ''}" data-day="${i.date}" aria-label="${esc(ariaDay(i))}">
        <span class="cw-date"><b>${DOW[isoDow(i.date) - 1]}</b><span>${Number(i.date.slice(8))}.</span></span>
        <span class="cw-body">${weekLines(i) || '<span class="muted small">–</span>'}</span>
        <span class="act-chev" aria-hidden="true">›</span>
      </button></li>`).join('')}
    </ul>
    ${summaryHtml(periodSummary(infos.filter((i) => !i.future)))}
  </section>`;
}

function weekLines(i) {
  const L = [];
  const show = (k) => !hidden.has(k);
  for (const s of i.sessions) {
    const b = baseOf(catOf(s));
    if (!show(b)) continue;
    const m = s.kind === 'cardio' ? s.cardio?.minutes : s.duration;
    L.push(`<span class="cw-l"><i class="mk m-${b}"></i>${esc(s.name)}${m != null ? ` <span class="muted">${m} min</span>` : ''}</span>`);
  }
  if (i.knee && show('reha')) {
    const a = i.knee.a;
    L.push(`<span class="cw-l"><i class="mk m-reha ${a.color || 'none'}"></i>Knie${a.color ? ` ${AMPEL_LABEL[a.color]}${a.provisional ? ' (vorläufig)' : ''}` : ''}${i.day.pain != null ? ` · Schmerz ${i.day.pain}/10` : ''}</span>`);
  }
  if (show('physio')) {
    for (const p of i.physio) L.push(`<span class="cw-l"><i class="mk m-physio"></i>Physio: ${esc(p.type || 'Termin')}${p.time ? ` ${esc(p.time)}` : ''}</span>`);
    if (i.physioNext.length && !i.physio.length) L.push('<span class="cw-l"><i class="mk m-physio"></i>Physio-Termin (vorgemerkt)</span>');
  }
  if (show('act')) {
    if (i.acts.length) L.push(`<span class="cw-l"><i class="mk m-act"></i>${esc(i.acts.join(', '))}</span>`);
    for (const a of i.ext) L.push(`<span class="cw-l"><i class="mk m-act"></i>${esc(extText(a))}</span>`);
  }
  if (i.rest && show('rest')) L.push(`<span class="cw-l"><i class="mk m-rest ${i.rest}"></i>${i.rest === 'marked' ? 'Ruhetag' : '<span class="muted">kein Training eingetragen</span>'}</span>`);
  if (i.planned.length && (!i.sessions.length || i.planned.some((p) => p.entry)) && (i.future || i.today) && show('plan')) L.push(`<span class="cw-l"><i class="mk m-plan"></i><span class="muted">geplant: ${esc(i.planned.map((x) => x.name).join(', '))}</span></span>`);
  if (i.planRest && show('plan')) L.push('<span class="cw-l"><span class="muted">Pause laut Plan</span></span>');
  return L.join('');
}

function bind() {
  $('#cView', root).addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v && v !== view) { view = v; draw(); }
  });
  $('#cFilter', root).addEventListener('click', (e) => {
    const k = e.target.closest('[data-f]')?.dataset.f;
    if (!k) return;
    if (hidden.has(k)) hidden.delete(k); else hidden.add(k);
    localStorage.setItem('calHidden', JSON.stringify([...hidden]));
    draw();
  });
  root.querySelector('[data-m]')?.parentElement.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const [y, m] = month.split('-').map(Number);
    const dt = new Date(y, m - 1 + Number(b.dataset.m), 15);
    month = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    draw();
  });
  root.querySelector('[data-w]')?.parentElement.addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    if (b) { wk = addDays(wk, Number(b.dataset.w)); draw(); }
  });
  $('[data-goto-today]', root).addEventListener('click', () => { const t = isoDate(); month = t.slice(0, 7); wk = weekStart(t); draw(); });
  $('#cBody', root).addEventListener('click', (e) => {
    const d = e.target.closest('[data-day]')?.dataset.day;
    if (d) openDay(d);
  });
  // Wischen links/rechts blättert (Touch)
  let x0 = null;
  const body = $('#cBody', root);
  body.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  body.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) < 60) return;
    const dir = dx < 0 ? 1 : -1;
    if (view === 'month') { const [y, m] = month.split('-').map(Number); const dt = new Date(y, m - 1 + dir, 15); month = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; } else wk = addDays(wk, 7 * dir);
    draw();
  }, { passive: true });
}

// =====================================================================
// Tages-Detail (Bottom-Sheet)
// =====================================================================
function dayDetailHtml(i) {
  const d = i.day || {};
  const S_ = [];
  const sec = (title, body) => S_.push(`<section class="cd-sec"><h4>${title}</h4>${body}</section>`);

  // Training
  const tr = [];
  if (i.sessions.length) tr.push(`<div class="acts">${i.sessions.map(actCard).join('')}</div>`);
  if (i.planned.some((p) => !p.entry) && (i.future || i.today)) tr.push(`<p class="small">Geplant: ${i.planned.filter((p) => !p.entry).map((p) => `<span class="band">${esc(p.name)}</span>`).join(' ')}</p>`);
  if (i.today && i.planned.length) tr.push(`<div class="row wrap">${i.planned.map((p) => `<a class="btn sm" href="#/training/neu/${encodeURIComponent(p.id)}">${esc(p.name)} starten</a>`).join('')}</div>`);
  // Einheiten aus dem eingefügten Plan: Inhalt ansehen, verschieben (auch verpasste nachholen)
  for (const p of i.planned.filter((x) => x.entry)) {
    tr.push(`<details class="plan-day" ${i.today || i.future ? 'open' : ''}><summary><b>${esc(p.name)}</b> ${i.today || i.future ? '' : '<span class="wk-s">offen aus dem Plan</span>'}</summary>${entryHtml(p.entry)}
      <div class="row wrap"><input type="date" class="plan-date" value="${i.date < isoDate() ? isoDate() : i.date}" min="${isoDate()}" aria-label="${esc(p.name)} verschieben auf"><button class="btn ghost sm" data-move="${esc(p.id)}" data-from="${i.date}">Verschieben</button></div></details>`);
  }
  if (i.planRest) tr.push('<p class="small">Pause laut Plan.</p>');
  if (!tr.length) tr.push('<p class="muted small">Kein Training eingetragen.</p>');
  sec('🏋️ Training', tr.join(''));

  // Reha / Knie
  if (i.knee) {
    const a = i.knee.a;
    const lines = [];
    if (a.color) lines.push(`<p class="small"><span class="dot ${a.color} ${a.provisional ? 'prov' : ''}"></span> Ampel <b>${AMPEL_LABEL[a.color]}</b>${a.provisional ? ' (vorläufig)' : ''}${a.reasons?.length ? ` – ${esc(a.reasons.join(' · '))}` : ''}</p>`);
    if (d.pain != null) lines.push(`<p class="small">Schmerz abends <b>${d.pain}/10</b>${d.painLoc?.length ? ` (${esc(locText(d))})` : ''}</p>`);
    const parts = rehaParts(d);
    if (d.swelling) parts.push('Schwellung');
    if (d.limp) parts.push('Hinken');
    if (parts.length) lines.push(`<p class="small">${esc(parts.join(' · '))}</p>`);
    if (d.kneeNote) lines.push(`<p class="small">„${esc(d.kneeNote)}“</p>`);
    sec('🦵 Reha / Knie', lines.join('') || '<p class="muted small">Eingetragen.</p>');
  }

  // Physio
  const ph = [];
  for (const p of i.physio) {
    ph.push(`<button class="cd-row" data-physio="${p.id}"><b>${esc(p.type || 'Termin')}${p.time ? ` · ${esc(p.time)}` : ''}</b>
      ${p.content ? `<span class="small">${esc(p.content)}</span>` : ''}${p.feedback ? `<span class="small muted">Rückmeldung: ${esc(p.feedback)}</span>` : ''}
      ${p.clearance ? `<span class="small">Freigabe laut Physio: ${esc(p.clearance)}</span>` : ''}${p.restrictions ? `<span class="small">Vorsicht: ${esc(p.restrictions)}</span>` : ''}</button>`);
  }
  for (const p of i.physioNext) if (!i.physio.length) ph.push(`<p class="small">Termin vorgemerkt${p.nextTime ? ` um ${esc(p.nextTime)}` : ''} (aus dem Eintrag vom ${esc(fmtDate(p.date))}).</p>`);
  ph.push(`<button class="btn ghost sm" data-physio-new>+ Physio-Eintrag für diesen Tag</button>`);
  sec('🩺 Physiotherapie', ph.join(''));

  // Aktivitäten
  if (i.acts.length || i.ext.length) {
    sec('🚶 Aktivitäten', `${i.acts.length ? `<p class="small">${i.acts.map((a) => `<span class="band">${esc(a)}</span>`).join(' ')}</p>` : ''}
      ${i.ext.map((a) => `<p class="small">⌚ ${a.time ? `${esc(a.time)} ` : ''}${esc(extText(a))}</p>`).join('')}`);
  }

  // Ruhetag
  sec('😴 Ruhetag', `${i.rest === 'implicit' ? '<p class="muted small">An diesem Tag ist kein Training und keine Aktivität eingetragen.</p>' : ''}
    <button class="btn ghost sm" data-rest>${d.rest ? 'Markierung „Ruhetag“ entfernen' : 'Als Ruhetag markieren'}</button>`);

  // Erholung & Ernährung (nur vorhandene Werte)
  const g = [];
  if (d.rhr != null) g.push(`Ruhepuls ${d.rhr}`);
  if (d.hrv != null) g.push(`HRV ${d.hrv} ms`);
  if (d.sleepMin != null) g.push(`Schlaf ${fmtMin(d.sleepMin)}`);
  if (d.sleepScore != null) g.push(`Sleep Score ${d.sleepScore}`);
  if (d.steps != null) g.push(`${fmtNum(d.steps, 0)} Schritte`);
  if (d.activeMin != null) g.push(`${d.activeMin} aktive Min.`);
  if (d.mood != null) g.push(`Befinden ${d.mood}/5`);
  const t = dayTotals(i.date);
  const food = t && (t.count || t.fromDay) && (t.protein != null || t.kcal != null)
    ? `Essen: ${t.protein != null ? `Eiweiß ${fmtNum(t.protein, 0)} g` : ''}${t.kcal != null ? ` · ${fmtNum(t.kcal, 0)} kcal` : ''}` : '';
  if (g.length || food || d.note) sec('📋 Sonst eingetragen', `${g.length ? `<p class="small">${esc(g.join(' · '))}</p>` : ''}${food ? `<p class="small">${esc(food)}</p>` : ''}${d.note ? `<p class="small">Notiz: ${esc(d.note)}</p>` : ''}`);

  const links = [];
  if (!i.future) links.push(`<a class="btn sm" href="#/heute/${i.date}">Tages-Check öffnen</a>`);
  if (!i.future) links.push(`<a class="btn ghost sm" href="#/essen/${i.date}">Essen</a>`);
  return `${S_.join('')}<div class="row wrap gap-top">${links.join('')}</div>`;
}

export function openDay(date) {
  const i = dayInfo(date, dataNow());
  openSheet({
    title: fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    html: dayDetailHtml(i),
    bind(body, close) {
      const reopen = () => setTimeout(() => { if (root?.isConnected) draw(); openDay(date); }, 230);
      bindMove(body, (to) => { close(); setTimeout(() => { if (root?.isConnected) draw(); openDay(to); }, 230); });
      $('[data-rest]', body).addEventListener('click', async () => {
        const day = structuredClone(S.days[date] || { date });
        day.rest = day.rest ? null : true;
        await saveDay(day);
        toast(day.rest ? 'Als Ruhetag markiert' : 'Markierung entfernt');
        close();
        reopen();
      });
      $$('[data-physio]', body).forEach((b) => b.addEventListener('click', () => {
        const p = (S.physio || []).find((x) => String(x.id) === b.dataset.physio);
        close();
        setTimeout(() => openPhysio(p, { onSave: reopen }), 230);
      }));
      $('[data-physio-new]', body).addEventListener('click', () => {
        close();
        setTimeout(() => openPhysio(null, { date, onSave: reopen }), 230);
      });
    },
  });
}
