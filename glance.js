// „Auf einen Blick“ für den Heute-Bildschirm: Begrüßung, Serien-Badges, Fortschrittsringe,
// Kennzahlen-Kacheln und letzte Workouts (oder ein Empty State).
// Es werden nur echte Einträge angezeigt – fehlende Werte erscheinen als „–“.

import { S, setMeta } from './store.js';
import { openSheet } from './common.js';
import { formScore, scoreBand, MOODS } from './insights.js';
import { esc, isoDate, addDays, weekStart, fmtNum } from './utils.js';
import { ampel, BASELINE, GOALS, loadHints } from './logic.js';
import { sessionsDesc } from './progress.js';
import { dayTotals } from './nutrition.js';
import { currentPhase } from './phases.js';
import { actCard, svg as wsvg } from './workouts.js';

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
  bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M22 11v2M7 10v4M11 10v4"/>',
  knee: '<path d="M9 2v7c0 2 1 3 3 3.5S15 14 15 16v6M9 12c-1.5 1-2 2.5-2 4v6"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.3 2.1 2 3.5 2s2.5-.7 3.5-2M9 9.5h.01M15 9.5h.01"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8.5 9a5 5 0 0 1 7 0L12 12z"/>',
};

// ---------- Kacheln „Auf einen Blick“ (anpassbar) ----------
export const TILE_DEFS = [
  ['form', 'Tagesform'], ['rhr', 'Ruhepuls'], ['hrv', 'HRV'], ['sleep', 'Schlaf'], ['sleepScore', 'Sleep Score'],
  ['steps', 'Schritte'], ['bodyBattery', 'Body Battery'], ['stress', 'Stress'], ['knee', 'Knie-Schmerz'], ['mood', 'Befinden'],
  ['kcal', 'Gegessen (kcal)'], ['protein', 'Eiweiß'], ['mins', 'Aktive Minuten'], ['weight', 'Gewicht'],
];
const DEFAULT_TILES = ['form', 'rhr', 'hrv', 'sleep', 'steps', 'kcal', 'mins'];
export function tileOrder() {
  const t = S.meta.glanceTiles;
  return Array.isArray(t) ? t.filter((id) => TILE_DEFS.some(([k]) => k === id)) : DEFAULT_TILES;
}

/** Dialog: Kacheln an/aus und Reihenfolge. onSave wird nach dem Speichern aufgerufen. */
export function openTileEditor(onSave) {
  openOrderEditor({
    title: 'Kacheln anpassen', defs: TILE_DEFS, order: tileOrder(), defaults: DEFAULT_TILES,
    onSave: async (order) => { await setMeta('glanceTiles', order); onSave?.(); },
  });
}

/**
 * Allgemeiner Dialog „an/aus + Reihenfolge“ (Kacheln auf Heute, Karten im Verlauf, Favoriten).
 * defs = [[id, label]], order = sichtbare ids in Reihenfolge, max = höchstens so viele sichtbar.
 */
export function openOrderEditor({ title, defs, order: start, defaults, max, hint, onSave }) {
  let order = [...start];
  const label = (id) => defs.find(([k]) => k === id)?.[1] || id;
  const full = () => max != null && order.length >= max;
  const html = () => `
    <p class="muted small">${hint ? esc(hint) : 'Häkchen = sichtbar. Mit ↑ ↓ sortieren.'}${max != null ? ` Höchstens ${max}.` : ''}</p>
    <ul class="tile-ed">${[...order, ...defs.map(([k]) => k).filter((k) => !order.includes(k))].map((id) => {
    const on = order.includes(id);
    const i = order.indexOf(id);
    return `<li class="${on ? '' : 'off'}">
        <label class="check"><input type="checkbox" data-t="${id}" ${on ? 'checked' : ''} ${!on && full() ? 'disabled' : ''}> ${esc(label(id))}</label>
        ${on ? `<button class="x" data-up="${id}" ${i === 0 ? 'disabled' : ''} aria-label="${esc(label(id))} nach oben">↑</button>
        <button class="x" data-down="${id}" ${i === order.length - 1 ? 'disabled' : ''} aria-label="${esc(label(id))} nach unten">↓</button>` : ''}
      </li>`;
  }).join('')}</ul>
    <div class="row wrap gap-top"><button class="btn" data-save>Speichern</button><button class="btn ghost" data-reset>Standard</button></div>`;
  openSheet({
    title,
    html: html(),
    bind: (body, close) => {
      body.addEventListener('click', async (e) => {
        const t = e.target;
        const move = (id, dir) => { const i = order.indexOf(id); const j = i + dir; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; };
        if (t.dataset.up) move(t.dataset.up, -1);
        else if (t.dataset.down) move(t.dataset.down, 1);
        else if (t.dataset.reset != null) order = [...defaults];
        else if (t.dataset.save != null) {
          await onSave(order);
          close();
          return;
        } else return;
        body.innerHTML = html();
      });
      body.addEventListener('change', (e) => {
        const id = e.target.dataset.t;
        if (!id) return;
        order = e.target.checked ? [...order, id] : order.filter((x) => x !== id);
        body.innerHTML = html();
      });
    },
  });
}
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

// ---------- Bausteine ----------
const R = 42;
const C = 2 * Math.PI * R;

export function ring({ color, value, goal, valHtml, label, sub, sheet = false }) {
  const p = goal && value != null ? Math.max(0, Math.min(1, value / goal)) : 0;
  const tag = sheet ? 'button type="button" data-sheet aria-haspopup="dialog"' : 'div';
  return `<${tag} class="ring ${color} ${p >= 1 ? 'done' : ''} ${sheet ? 'ring-btn' : ''}">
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
  </${sheet ? 'button' : 'div'}>`;
}

function tile({ cls, icon, label, value, unit = '', sub = '', subCls = '', href, goto = 'garmin' }) {
  const empty = value == null;
  const tag = href ? `a href="${href}"` : `button type="button" data-goto="${goto}"`;
  return `<${tag} class="tile ${cls} ${empty ? 'empty' : ''}" aria-label="${esc(label)}: ${empty ? 'nicht erfasst – eintragen' : `${String(value).replace(/<[^>]+>/g, '')} ${unit}`}">
    <div class="tile-h"><span class="tile-i">${svg(icon)}</span>${esc(label)}</div>
    <div class="tile-v">${empty ? '–' : `${value}${unit ? `<small>${unit}</small>` : ''}`}</div>
    <div class="tile-s ${subCls}">${empty ? 'nicht erfasst' : sub}</div>
  </${href ? 'a' : 'button'}>`;
}

function delta(v, base, unit, higherIsBetter) {
  if (v == null) return { sub: '', subCls: '' };
  const diff = v - base;
  if (diff === 0) return { sub: `= Basis ${base}${unit}`, subCls: '' };
  const good = higherIsBetter ? diff > 0 : diff < 0;
  return { sub: `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff)}${unit} zur Basis`, subCls: good ? 'up' : 'down' };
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
    <button type="button" class="btn" data-sheet aria-haspopup="dialog">Erstes Workout starten</button>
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
    <button type="button" class="btn block cta" data-sheet aria-haspopup="dialog">${wsvg('play')}Training starten</button>
  </section>

  <h2 class="section-title rise d1">Tagesziele</h2>
  <section class="card rise d1">
    <div class="rings">
      ${ring({
    color: 'pink', value: weekSess.length, goal: goalT, label: 'Training',
    valHtml: `${weekSess.length}<small>von ${goalT}</small>`, sub: 'diese Woche · tippen', sheet: true,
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

  <h2 class="section-title rise d2">Auf einen Blick <button type="button" class="link small" data-tiles aria-haspopup="dialog">Anpassen</button></h2>
  <div class="tiles rise d2">
    ${tileOrder().map((id) => {
    const fs = id === 'form' ? formScore(S.days, today) : null;
    const T = {
      form: () => tile({ cls: 'form', icon: 'bolt', label: 'Tagesform', value: fs.score, unit: '/100', sub: fs.score != null ? `${scoreBand(fs.score).label} · ${fs.parts.length}/7 Werte` : `${fs.parts.length} von mind. 3 Werten`, href: '#/verlauf' }),
      rhr: () => tile({ cls: 'heart', icon: 'heart', label: 'Ruhepuls', value: d.rhr, unit: 'bpm', ...rhr }),
      hrv: () => tile({ cls: 'hrv', icon: 'wave', label: 'HRV', value: d.hrv, unit: 'ms', ...hrv }),
      sleep: () => tile({ cls: 'sleep', icon: 'moon', label: 'Schlaf', value: sleepVal, unit: 'h', sub: d.sleepScore != null ? `Sleep Score ${d.sleepScore}` : 'letzte Nacht' }),
      sleepScore: () => tile({ cls: 'sleep', icon: 'moon', label: 'Sleep Score', value: d.sleepScore, sub: 'Garmin' }),
      steps: () => tile({ cls: 'steps', icon: 'steps', label: 'Schritte', value: d.steps != null ? fmtNum(d.steps, 0) : null, sub: 'heute' }),
      bodyBattery: () => tile({ cls: 'hrv', icon: 'battery', label: 'Body Battery', value: d.bodyBattery, sub: 'Erholung' }),
      stress: () => tile({ cls: 'heart', icon: 'wave', label: 'Stress', value: d.stress, sub: 'Garmin' }),
      knee: () => tile({ cls: 'knee', icon: 'knee', label: 'Knie-Schmerz', value: d.pain, unit: '/10', sub: a.color ? `Ampel ${({ green: 'grün', yellow: 'gelb', red: 'rot' })[a.color]}${a.provisional ? ' (vorläufig)' : ''}` : '', goto: 'pain' }),
      mood: () => tile({ cls: 'steps', icon: 'smile', label: 'Befinden', value: d.mood != null ? `${MOODS[d.mood - 1].em}` : null, sub: d.mood != null ? MOODS[d.mood - 1].label : '', goto: 'mood' }),
      kcal: () => tile({ cls: 'kcal', icon: 'flame', label: 'Gegessen', value: tot.kcal != null ? fmtNum(Math.round(tot.kcal), 0) : null, unit: 'kcal', sub: tot.fromDay ? 'Tageswerte · geschätzt' : `${tot.counted} ${tot.counted === 1 ? 'Mahlzeit' : 'Mahlzeiten'} · geschätzt`, href: '#/essen' }),
      protein: () => tile({ cls: 'hrv', icon: 'flame', label: 'Eiweiß', value: tot.protein != null ? Math.round(tot.protein) : null, unit: 'g', sub: pGoal ? `Ziel ${pGoal} g` : 'geschätzt', href: '#/essen' }),
      mins: () => tile({ cls: 'mins', icon: 'timer', label: 'Aktive Minuten', value: weekMins, unit: 'min', sub: 'diese Woche (eingetragen)', href: '#/training' }),
      weight: () => tile({ cls: 'mins', icon: 'scale', label: 'Gewicht', value: kg != null ? fmtNum(kg, 1) : null, unit: 'kg', sub: 'letzter Wochen-Check', href: '#/woche' }),
    };
    return T[id]?.() || '';
  }).join('')}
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
