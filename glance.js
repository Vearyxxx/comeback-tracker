// „Auf einen Blick“ für den Heute-Bildschirm: Begrüßung, Serien-Badges, Fortschrittsringe,
// Kennzahlen-Kacheln und letzte Workouts (oder ein Empty State).
// Es werden nur echte Einträge angezeigt – fehlende Werte erscheinen als „–“.

import { S } from './store.js';
import { esc, isoDate, addDays, weekStart, fmtDate, fmtNum } from './utils.js';
import { ampel, BASELINE, GOALS, loadHints } from './logic.js';
import { sessionsDesc } from './progress.js';
import { dayTotals } from './nutrition.js';
import { currentPhase } from './phases.js';

const P = {
  dumbbell: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9 7.5 6H5.5M15 9l-3 8h-6.5"/>',
  run: '<circle cx="14.5" cy="4.5" r="2"/><path d="M7 21l3.5-6 3 2.5V22M5 12.5l3.5-3.5 4.5 1 2.5 3.5 3.5 1M10.5 15 9.5 9.5"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-9.5-9.3C1.2 8 3.3 4.5 6.8 4.5c2.1 0 3.6 1.2 5.2 3 1.6-1.8 3.1-3 5.2-3 3.5 0 5.6 3.5 4.3 6.7-2 4.7-9.5 9.3-9.5 9.3z"/>',
  wave: '<path d="M2 12h4l2.5-6 4.5 12 2.5-6H22"/>',
  moon: '<path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a6.8 6.8 0 0 0 10 10z"/>',
  steps: '<path d="M8.5 3C6.8 3 6 5 6 7.5S7 12 8.5 12 11 10 11 7.5 10.2 3 8.5 3zM6.5 14.5h4V17a2 2 0 0 1-4 0zM15.5 7c-1.7 0-2.5 2-2.5 4.5s1 4.5 2.5 4.5 2.5-2 2.5-4.5S17.2 7 15.5 7zM13.5 18.5h4V20a2 2 0 0 1-4 0z"/>',
  flame: '<path d="M12 22c3.9 0 7-2.9 7-6.8 0-3.7-2.6-5.6-3.8-8.7-1 1.8-2.2 2.8-3.7 3 .2-2.6-.4-5.2-1.8-7.5C6.8 5.1 5 8.8 5 15.2 5 19.1 8.1 22 12 22z"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

const sessMinutes = (s) => (s.kind === 'cardio' ? s.cardio?.minutes : s.duration) ?? null;
const hasCheck = (d) => S.days[d]?.pain != null;

function latestWeight() {
  return Object.values(S.weeks).filter((w) => w.weight != null).sort((a, b) => (a.week < b.week ? 1 : -1))[0]?.weight ?? null;
}

/** Tage in Folge mit eingetragenem Knie-Schmerz (heute zählt, sobald eingetragen) */
export function checkStreak(today = isoDate()) {
  let d = hasCheck(today) ? today : addDays(today, -1);
  let n = 0;
  while (hasCheck(d)) { n++; d = addDays(d, -1); }
  return n;
}

function greenStreak(today) {
  let d = hasCheck(today) ? today : addDays(today, -1);
  let n = 0;
  while (ampel(S.days[d]).color === 'green') { n++; d = addDays(d, -1); }
  return n;
}

function relDate(d) {
  const t = isoDate();
  if (d === t) return 'Heute';
  if (d === addDays(t, -1)) return 'Gestern';
  return fmtDate(d);
}

// ---------- Bausteine ----------
const R = 42;
const C = 2 * Math.PI * R;

function ring({ color, value, goal, valHtml, label, sub }) {
  const p = goal && value != null ? Math.max(0, Math.min(1, value / goal)) : 0;
  return `<div class="ring ${color} ${p >= 1 ? 'done' : ''}">
    <div class="ring-svg">
      <svg viewBox="0 0 100 100" role="img" aria-label="${esc(label)}: ${Math.round(p * 100)} %">
        <circle class="ring-t" cx="50" cy="50" r="${R}"/>
        <circle class="ring-p" cx="50" cy="50" r="${R}" stroke="currentColor" transform="rotate(-90 50 50)"
          stroke-dasharray="${C.toFixed(1)}" style="stroke-dashoffset:${C.toFixed(1)}" data-off="${(C * (1 - p)).toFixed(1)}"/>
      </svg>
      <div class="ring-val">${valHtml}</div>
    </div>
    <div class="ring-l">${esc(label)}</div>
    <div class="ring-sub">${sub}</div>
  </div>`;
}

function tile({ cls, icon, label, value, unit = '', sub = '', subCls = '', href }) {
  const empty = value == null;
  const tag = href ? `a href="${href}"` : 'div';
  return `<${tag} class="tile ${cls} ${empty ? 'empty' : ''}" ${href ? '' : 'data-goto="garmin"'}>
    <div class="tile-h"><span class="tile-i">${svg(icon)}</span>${esc(label)}</div>
    <div class="tile-v">${empty ? '–' : `${value}${unit ? `<small>${unit}</small>` : ''}`}</div>
    <div class="tile-s ${subCls}">${empty ? 'nicht erfasst' : sub}</div>
  </${href ? 'a' : 'div'}>`;
}

function delta(v, base, unit, higherIsBetter) {
  if (v == null) return { sub: '', subCls: '' };
  const diff = v - base;
  if (diff === 0) return { sub: `= Basis ${base}${unit}`, subCls: '' };
  const good = higherIsBetter ? diff > 0 : diff < 0;
  return { sub: `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff)}${unit} zur Basis`, subCls: good ? 'up' : 'down' };
}

function actType(s) {
  const n = (s.name || '').toLowerCase();
  if (/lauf|run|jog/.test(n)) return 'run';
  if (s.kind === 'cardio') return 'bike';
  return 'strength';
}

function actCard(s) {
  const type = actType(s);
  const meta = [];
  const mins = sessMinutes(s);
  if (mins != null) meta.push(`${mins} min`);
  if (s.kind === 'cardio') {
    const c = s.cardio || {};
    if (c.mode) meta.push(c.mode === 'intervalle' ? 'Intervalle' : 'locker');
    if (c.avgHr != null) meta.push(`Ø ${c.avgHr} bpm`);
    if (c.pain != null) meta.push(`Knie ${c.pain}`);
  } else {
    const n = s.exercises?.length || 0;
    meta.push(`${n} ${n === 1 ? 'Übung' : 'Übungen'}`);
    const pains = (s.exercises || []).flatMap((e) => e.sets || []).map((x) => x.pain).filter((x) => x != null);
    if (pains.length) meta.push(`Knie max ${Math.max(...pains)}`);
  }
  return `<a class="act" href="#/training/${s.id}">
    <span class="act-i ${type === 'strength' ? 'strength' : type}">${svg(type === 'strength' ? 'dumbbell' : type)}</span>
    <span class="act-b">
      <span class="act-t">${esc(s.name)}<span>${esc(relDate(s.date))}</span></span>
      <span class="act-m">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</span>
    </span>
    <span class="act-chev">›</span>
  </a>`;
}

function emptyState() {
  return `<section class="card empty-state rise d4">
    <svg class="art" viewBox="0 0 160 160" aria-hidden="true">
      <defs>
        <linearGradient id="esg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff2e88"/><stop offset="1" stop-color="#2ee6ff"/></linearGradient>
      </defs>
      <circle cx="80" cy="80" r="62" fill="none" stroke="var(--fill)" stroke-width="12"/>
      <g class="art-ring"><circle cx="80" cy="80" r="62" fill="none" stroke="url(#esg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="120 270"/></g>
      <g transform="translate(44 44) scale(3)" fill="none" stroke="var(--text)" stroke-width="2" stroke-linecap="round">${P.dumbbell}</g>
    </svg>
    <h3>Bereit für dein Comeback?</h3>
    <p>Starte dein erstes Workout – jede Einheit bringt dich deinem Ziel näher.</p>
    <a class="btn" href="#/training">Erstes Workout starten</a>
  </section>`;
}

// ---------- Gesamtansicht ----------
export function glanceHtml() {
  const today = isoDate();
  const d = S.days[today] || {};
  const ws = weekStart(today);
  const weekSess = S.sessions.filter((s) => s.date >= ws && s.date <= today);
  const minsList = weekSess.map(sessMinutes).filter((v) => v != null);
  const weekMins = minsList.length ? minsList.reduce((a, b) => a + b, 0) : null;
  const tot = dayTotals(today);
  const kg = latestWeight();
  const pGoal = S.meta.nutritionTargets?.protein ?? (kg ? Math.round(kg * GOALS.proteinPerKg) : null);
  const goalT = GOALS.trainingsPerWeek;
  const all = sessionsDesc();

  // Begrüßung + Motivation
  const h = new Date().getHours();
  const greet = h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  const a = ampel(d);
  const hints = loadHints(S.days, today);
  const rest = Math.max(0, goalT - weekSess.length);
  let msg;
  if (a.color === 'red') msg = 'Knie heute rot – Belastung runter. Erholung ist auch Training.';
  else if (hints.length) msg = 'Erholungswerte sind niedrig – heute lieber leichter trainieren.';
  else if (!all.length) msg = 'Dein Weg zurück auf den Platz startet mit der ersten Einheit.';
  else if (rest === 0) msg = 'Wochenziel geschafft – stark! Dranbleiben. 💪';
  else msg = `Noch ${rest} ${rest === 1 ? 'Einheit' : 'Einheiten'} bis zu deinem Wochenziel.`;

  // Badges
  const streak = checkStreak(today);
  const green = greenStreak(today);
  const badges = [];
  if (streak >= 2) badges.push(`<span class="badge hot"><span class="em">🔥</span>${streak} Tage in Folge</span>`);
  else if (streak === 1) badges.push('<span class="badge hot"><span class="em">🔥</span>Serie gestartet</span>');
  else badges.push('<span class="badge dim">🔥 Trag heute dein Knie ein und starte eine Serie</span>');
  if (green >= 2) badges.push(`<span class="badge good">💚 Knie ${green} Tage grün</span>`);
  if (rest === 0) badges.push('<span class="badge cool">🏆 Wochenziel erreicht</span>');
  if (all.length >= 5) badges.push(`<span class="badge">💪 ${all.length} Einheiten</span>`);

  const phase = currentPhase();
  const sleepVal = d.sleepMin != null ? `${Math.floor(d.sleepMin / 60)}:${String(d.sleepMin % 60).padStart(2, '0')}` : null;
  const rhr = delta(d.rhr, BASELINE.rhr, '', false);
  const hrv = delta(d.hrv, BASELINE.hrv, ' ms', true);

  return `
  <section class="hero rise">
    <div class="hero-top">
      <div><div class="hello">${greet}</div><h1 class="hero-title">Dein Comeback</h1></div>
      <a class="phase-chip" href="#/phasen">Phase ${phase.id}</a>
    </div>
    <p class="hero-msg">${esc(msg)}</p>
    <div class="badges">${badges.join('')}</div>
  </section>

  <h2 class="section-title rise d1">Tagesziele</h2>
  <section class="card rise d1">
    <div class="rings">
      ${ring({
    color: 'pink', value: weekSess.length, goal: goalT, label: 'Training',
    valHtml: `${weekSess.length}<small>von ${goalT}</small>`, sub: 'diese Woche',
  })}
      ${ring({
    color: 'blue', value: tot.protein ?? null, goal: pGoal, label: 'Eiweiß',
    valHtml: tot.protein != null ? `${Math.round(tot.protein)}<small>g</small>` : '–',
    sub: pGoal ? `Ziel ${pGoal} g${S.meta.nutritionTargets?.protein ? '' : ` (${fmtNum(GOALS.proteinPerKg, 1)} g/kg)`}` : '<a href="#/essen">Ziel festlegen</a>',
  })}
      ${ring({
    color: 'purple', value: d.sleepMin ?? null, goal: GOALS.sleepH * 60, label: 'Schlaf',
    valHtml: sleepVal ?? '–', sub: `Ziel ${GOALS.sleepH} h`,
  })}
    </div>
  </section>

  <h2 class="section-title rise d2">Auf einen Blick</h2>
  <div class="tiles rise d2">
    ${tile({ cls: 'heart', icon: 'heart', label: 'Ruhepuls', value: d.rhr, unit: 'bpm', ...rhr })}
    ${tile({ cls: 'hrv', icon: 'wave', label: 'HRV', value: d.hrv, unit: 'ms', ...hrv })}
    ${tile({ cls: 'sleep', icon: 'moon', label: 'Schlaf', value: sleepVal, unit: 'h', sub: d.sleepScore != null ? `Sleep Score ${d.sleepScore}` : 'letzte Nacht' })}
    ${tile({ cls: 'steps', icon: 'steps', label: 'Schritte', value: d.steps != null ? fmtNum(d.steps, 0) : null, sub: 'heute' })}
    ${tile({ cls: 'kcal', icon: 'flame', label: 'Gegessen', value: tot.kcal != null ? fmtNum(Math.round(tot.kcal), 0) : null, unit: 'kcal', sub: `${tot.counted} ${tot.counted === 1 ? 'Mahlzeit' : 'Mahlzeiten'} · geschätzt`, href: '#/essen' })}
    ${tile({ cls: 'mins', icon: 'timer', label: 'Aktive Minuten', value: weekMins, unit: 'min', sub: 'diese Woche (eingetragen)', href: '#/training' })}
  </div>

  ${all.length ? `
  <h2 class="section-title rise d3">Letzte Workouts <a href="#/training">Alle ›</a></h2>
  <div class="acts rise d3">${all.slice(0, 3).map(actCard).join('')}</div>` : emptyState()}

  <h2 class="section-title rise d4">Tages-Check</h2>`;
}

/** Ringe auf ihren Wert animieren (oder sofort setzen) */
export function animateGlance(el, instant = false) {
  const rings = [...el.querySelectorAll('.ring-p')];
  const go = () => rings.forEach((c) => { c.style.strokeDashoffset = c.dataset.off; });
  if (instant) {
    rings.forEach((c) => { c.style.transition = 'none'; });
    go();
  } else {
    requestAnimationFrame(() => requestAnimationFrame(go));
  }
}
