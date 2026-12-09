// Verlauf / Performance-Dashboard: Favoriten, Tagesform, persönliche Referenzwerte, Einflussfaktoren,
// Performance Insights, Wochenübersicht, Vergleich 7/30/90 Tage, Monate & Quartale, Ampel-Kalender
// und Diagramme (4–52 Wochen). Karten sind sortier- und ausblendbar (S.meta.dashLayout).
// Warnhinweise (z. B. „Physio kontaktieren“) stehen immer oben und lassen sich nicht ausblenden.

import { S, setMeta } from './store.js';
import {
  $$, esc, isoDate, addDays, weekStart, dateRange, fmtDate, fmtNum, fmtShort, fmtMin, daysBetween, avg,
} from './utils.js';
import {
  ampel, redStreak, loadHints, BASELINE, THRESH, AMPEL_LABEL, GOALS,
} from './logic.js';
import { lineChart, barChart, sparkline } from './charts.js';
import { allSuggestions } from './progress.js';
import { currentPhase, phaseReady } from './phases.js';
import { alertBox, hintBox } from './common.js';
import { backupDue, backupNote, hasUserData } from './backup.js';
import { dayTotals } from './nutrition.js';
import {
  formScore, scoreBand, insights, anomalies, dataCoverage, compareWindow, periodStats,
  monthPeriods, quarterPeriods, sessMinutes, SCORE_PARTS, MIN_PARTS,
  personalRef, refPosition, trend, dataQuality, scoreDrivers, seriesOf, mean, REF_MIN,
} from './insights.js';
import { ring, animateGlance, openOrderEditor } from './glance.js';
import { catOf, CATS, baseOf } from './workouts.js';

let weeks = 4;
let cmpN = 7;
let periodMode = 'month';

export function render(root) {
  const today = isoDate();
  const from = addDays(weekStart(today), -(weeks - 1) * 7);
  const dates = dateRange(from, today);
  const days = dates.map((d) => S.days[d]);
  const calFrom = addDays(weekStart(today), -(Math.min(weeks, 12) - 1) * 7);
  const calDates = dateRange(calFrom, today);

  // ---- Hinweise ----
  const notes = [];
  const streak = redStreak(S.days, today);
  if (streak.span > THRESH.redDays) notes.push(alertBox('Physio kontaktieren', `Ampel seit ${streak.span} Tagen rot.`));
  const hints = loadHints(S.days, today);
  if (hints.length) notes.push(hintBox('Heute leichter trainieren', hints));
  const sugg = allSuggestions(today);
  if (sugg.length) notes.push(`<a class="card linkcard" href="#/training">💡 ${sugg.length} Steigerungsvorschlag${sugg.length > 1 ? 'e' : ''} ›</a>`);
  const due = backupDue({ lastBackup: S.meta.lastBackup, every: S.meta.backupEvery ?? 14, hasData: hasUserData(), today });
  if (due) notes.push(backupNote(due));

  // ---- Ampel-Zählung ----
  const counts = { green: 0, yellow: 0, red: 0 };
  calDates.forEach((d) => { const c = ampel(S.days[d]).color; if (c) counts[c]++; });

  // ---- Wochen ----
  const weekKeys = [];
  for (let w = from; w <= today; w = addDays(w, 7)) weekKeys.push(w);
  const sessionsByWeek = weekKeys.map((w) => S.sessions.filter((s) => weekStart(s.date) === w));
  const sessionCounts = sessionsByWeek.map((l) => l.length);
  const minutesByWeek = sessionsByWeek.map((l) => l.map(sessMinutes).filter((v) => v != null).reduce((a, b) => a + b, 0));
  const weekSub = sessionsByWeek.map((l) => {
    const sets = l.reduce((n, s) => n + (s.exercises || []).reduce((m, e) => m + e.sets.length, 0), 0);
    const bike = l.reduce((n, s) => n + (s.cardio?.minutes || 0), 0);
    return [sets ? `${sets} Sätze` : '', bike ? `${bike} min Cardio` : ''].filter(Boolean).join(' · ');
  });

  const phase = currentPhase();
  const pick = (k) => days.map((d) => d?.[k] ?? null);
  const scores = dates.map((d) => formScore(S.days, d).score);
  // Wöchentlicher Ø-Score für den langen Verlauf
  const weekScores = weekKeys.map((w) => avg(dateRange(w, addDays(w, 6) < today ? addDays(w, 6) : today).map((d) => formScore(S.days, d).score)));

  const hrvRef = personalRef(S.days, 'hrv', today);
  const rhrRef = personalRef(S.days, 'rhr', today);
  const scoreRef = personalRef(S.days, 'score', today);
  const bandOf = (r, conv = (v) => v) => (r?.lo != null ? { lo: conv(r.lo), hi: conv(r.hi) } : undefined);
  const sleepRef = personalRef(S.days, 'sleepMin', today);

  const ampelCard = () => `<section class="card">
    <h3>Ampel-Kalender${weeks > 12 ? ' <span class="muted small">(letzte 12 Wochen)</span>' : ''}</h3>
    <div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal">${calDates.map((d) => {
      const a = ampel(S.days[d]);
      return `<a href="#/heute/${d}" class="${a.color || 'none'} ${a.provisional ? 'prov' : ''} ${d === today ? 'today' : ''}" title="${esc(fmtDate(d))}">${Number(d.slice(8))}</a>`;
    }).join('')}</div>
    <div class="muted small">${Object.entries(counts).map(([k, v]) => `${AMPEL_LABEL[k]} ${v}`).join(' · ')} · ohne Eintrag ${calDates.length - counts.green - counts.yellow - counts.red} · blass = vorläufig</div>
  </section>`;

  const chartsCard = () => `<h2 class="section-title">Diagramme</h2>
  ${chartCard(weeks > 12 ? 'Tagesform (Ø pro Woche)' : 'Tagesform (0–100)', weeks > 12
    ? lineChart({ labels: weekKeys, values: weekScores, color: 'var(--accent)', yMin: 0, yMax: 100, band: bandOf(scoreRef) })
    : lineChart({ labels: dates, values: scores, color: 'var(--accent)', yMin: 0, yMax: 100, band: bandOf(scoreRef) }), stat(scores, '') + bandNote(scoreRef))}
  ${chartCard('Befinden (1–5)', lineChart({ labels: dates, values: pick('mood'), color: 'var(--blue)', yMin: 1, yMax: 5 }), stat(pick('mood'), ''))}
  ${chartCard('Knie-Schmerz (0–10)', lineChart({ labels: dates, values: pick('pain'), color: 'var(--red)', yMin: 0, yMax: 10 }), stat(pick('pain'), ''))}
  ${chartCard('Ruhepuls', lineChart({ labels: dates, values: pick('rhr'), color: 'var(--pink)', band: bandOf(rhrRef), refs: rhrRef?.lo != null ? [] : [{ y: BASELINE.rhr, label: `Basis ${BASELINE.rhr}` }] }), stat(pick('rhr'), ' bpm') + bandNote(rhrRef))}
  ${chartCard('HRV', lineChart({ labels: dates, values: pick('hrv'), color: 'var(--green)', band: bandOf(hrvRef), refs: hrvRef?.lo != null ? [{ y: THRESH.hrvLow, label: `${THRESH.hrvLow}` }] : [{ y: BASELINE.hrv, label: `Basis ${BASELINE.hrv}` }, { y: THRESH.hrvLow, label: `${THRESH.hrvLow}` }] }), stat(pick('hrv'), ' ms') + bandNote(hrvRef))}
  ${chartCard('Schlafdauer (h)', lineChart({ labels: dates, values: pick('sleepMin').map((v) => (v == null ? null : v / 60)), color: 'var(--indigo)', band: bandOf(sleepRef, (v) => v / 60), refs: sleepRef?.lo != null ? [{ y: 6, label: '6 h' }] : [{ y: BASELINE.sleepMin / 60, label: 'Basis 6:50' }, { y: 6, label: '6 h' }], fmt: (v) => fmtNum(v, 1) }), stat(pick('sleepMin').map((v) => (v == null ? null : v / 60)), ' h'))}
  ${chartCard('Eiweiß pro Tag (g, geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).protein ?? null), color: 'var(--protein)' }), stat(dates.map((d) => dayTotals(d).protein ?? null), ' g'))}
  ${chartCard('Kalorien pro Tag (geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).kcal ?? null), color: 'var(--orange)' }), '<div class="muted small">Nur Tage mit eingetragenen Mahlzeiten. Fehlende Mahlzeiten senken die Summe.</div>')}
  ${chartCard('Gewicht (kg, wöchentlich)', lineChart({ labels: weekKeys, values: weekKeys.map((w) => S.weeks[w]?.weight ?? null), color: 'var(--purple)', refs: [{ y: 64, label: '64' }, { y: 66, label: '66' }], fmt: (v) => fmtNum(v, 1) }), '')}
  ${chartCard('Trainingseinheiten pro Woche', barChart({ labels: weekKeys, values: sessionCounts }),
    weeks <= 12 ? `<div class="muted small">${weekKeys.map((w, i) => (weekSub[i] ? `${fmtShort(w)}: ${weekSub[i]}` : '')).filter(Boolean).join('<br>')}</div>` : '')}
  ${chartCard('Trainingsminuten pro Woche', barChart({ labels: weekKeys, values: minutesByWeek, color: 'var(--blue)' }), '<div class="muted small">Nur Einheiten mit eingetragener Dauer.</div>')}
  `;

  const CARDS = {
    favs: () => favCard(today),
    form: () => formCard(today),
    refs: () => refCard(today),
    drivers: () => driversCard(today),
    insights: () => insightsCard(today),
    links: linksCard,
    week: () => weekCard(today),
    compare: () => compareCard(today),
    periods: () => periodCard(today),
    ampel: ampelCard,
    charts: chartsCard,
  };
  const { order } = dashLayout();

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Verlauf</h2>
      <div class="seg" role="group" aria-label="Zeitraum der Diagramme">${[4, 12, 26, 52].map((w) => `<button class="chip ${weeks === w ? 'on' : ''}" data-w="${w}">${w < 52 ? `${w} Wo.` : '1 Jahr'}</button>`).join('')}</div>
    </div>
    <div class="row between wrap"><a class="small muted" href="#/phasen">Phase ${phase.id}: ${esc(phase.name)}${phaseReady(phase) ? ' – bereit für die nächste Phase ✅' : ''} ›</a>
      <button type="button" class="link small" data-layout aria-haspopup="dialog">Ansicht anpassen</button></div>
  </section>

  ${notes.join('')}

  ${order.map((id) => CARDS[id]?.() || '').join('\n')}
  ${order.length ? '' : '<section class="card"><p class="muted">Alle Karten sind ausgeblendet. „Ansicht anpassen“ blendet sie wieder ein.</p></section>'}
  `;

  animateGlance(root);
  root.querySelector('[data-layout]').addEventListener('click', () => openLayoutEditor(() => render(root)));
  root.querySelector('[data-favs]')?.addEventListener('click', () => openFavEditor(() => render(root)));
  $$('[data-w]', root).forEach((b) => b.addEventListener('click', () => { weeks = Number(b.dataset.w); render(root); }));
  $$('[data-cmp]', root).forEach((b) => b.addEventListener('click', () => { cmpN = Number(b.dataset.cmp); render(root); }));
  $$('[data-pm]', root).forEach((b) => b.addEventListener('click', () => { periodMode = b.dataset.pm; render(root); }));
}

// ---------- Persönliche Ansicht ----------
export const DASH_CARDS = [
  ['favs', 'Favoriten'], ['form', 'Tagesform'], ['refs', 'Persönliche Referenzwerte'], ['drivers', 'Was deine Tagesform bewegt'],
  ['insights', 'Performance Insights'], ['links', 'Zeitachse & Zusammenhänge'], ['week', 'Diese Woche'], ['compare', 'Vergleich 7/30/90 Tage'],
  ['periods', 'Monate & Quartale'], ['ampel', 'Ampel-Kalender'], ['charts', 'Diagramme'],
];
export const FAV_DEFS = [
  ['score', 'Tagesform'], ['hrv', 'HRV'], ['rhr', 'Ruhepuls'], ['sleepMin', 'Schlaf'], ['mood', 'Befinden'], ['pain', 'Knie-Schmerz'],
  ['sleepScore', 'Sleep Score'], ['bodyBattery', 'Body Battery'], ['stress', 'Stress'], ['steps', 'Schritte'],
];
const DEFAULT_FAVS = ['score', 'hrv', 'rhr', 'sleepMin'];
const MAX_FAVS = 4;

/** Gespeicherte Ansicht; unbekannte Karten werden ignoriert, neue Karten erscheinen am Ende. */
export function dashLayout(meta = S.meta) {
  const known = DASH_CARDS.map(([k]) => k);
  const l = meta.dashLayout || {};
  let order = Array.isArray(l.order) ? l.order.filter((id) => known.includes(id)) : [...known];
  if (Array.isArray(l.order) && Array.isArray(l.seen)) order = [...order, ...known.filter((k) => !l.seen.includes(k))];
  const favs = Array.isArray(l.favs) ? l.favs.filter((id) => FAV_DEFS.some(([k]) => k === id)).slice(0, MAX_FAVS) : DEFAULT_FAVS;
  return { order, favs };
}
const saveLayout = (patch) => setMeta('dashLayout', { ...dashLayout(), ...patch, seen: DASH_CARDS.map(([k]) => k) });

function openLayoutEditor(onSave) {
  openOrderEditor({
    title: 'Ansicht anpassen', defs: DASH_CARDS, order: dashLayout().order, defaults: DASH_CARDS.map(([k]) => k),
    hint: 'Häkchen = Karte sichtbar. Mit ↑ ↓ sortieren. Warnhinweise stehen immer oben.',
    onSave: async (order) => { await saveLayout({ order }); onSave(); },
  });
}
function openFavEditor(onSave) {
  openOrderEditor({
    title: 'Favoriten wählen', defs: FAV_DEFS, order: dashLayout().favs, defaults: DEFAULT_FAVS, max: MAX_FAVS,
    hint: 'Deine wichtigsten Messwerte, oben auf dieser Seite.',
    onSave: async (favs) => { await saveLayout({ favs }); onSave(); },
  });
}

// ---------- Werte formatieren ----------
const UNIT = { hrv: ' ms', rhr: ' bpm' };
export function fmtVal(key, v) {
  if (v == null) return '–';
  if (key === 'sleepMin') return fmtMin(Math.round(v));
  if (key === 'mood' || key === 'pain') return fmtNum(v, 1);
  if (key === 'steps') return fmtNum(Math.round(v), 0);
  return `${fmtNum(v, 0)}${UNIT[key] || ''}`;
}
/** Richtung, die meist als „besser“ gilt – nur für die Farbe, keine Bewertung */
const BETTER = { score: 'high', hrv: 'high', rhr: 'low', sleepMin: 'high', mood: 'high', pain: 'low', sleepScore: 'high', bodyBattery: 'high', stress: 'low', steps: 'high' };
const POS_TEXT = { below: 'unter deinem Normalbereich', in: 'in deinem Normalbereich', above: 'über deinem Normalbereich' };

/** Letzter Wert der letzten 7 Tage */
function latest(key, today) {
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, -i);
    const v = key === 'score' ? formScore(S.days, d).score : S.days[d]?.[key];
    if (v != null) return { v, date: d };
  }
  return null;
}

// ---------- Favoriten ----------
function favCard(today) {
  const { favs } = dashLayout();
  const label = (k) => FAV_DEFS.find(([x]) => x === k)?.[1] || k;
  const tiles = favs.map((k) => {
    const ref = personalRef(S.days, k, today);
    const last = latest(k, today);
    const pos = refPosition(ref, last?.v);
    const series = seriesOf(S.days, k, addDays(today, -29), today).map((p) => p.v);
    return `<div class="fav">
      <div class="fav-h"><span>${esc(label(k))}</span>${pos ? `<span class="pos ${pos}" title="${esc(POS_TEXT[pos])}">${pos === 'in' ? '●' : pos === 'above' ? '▲' : '▼'}</span>` : ''}</div>
      <b class="fav-v">${esc(fmtVal(k, last?.v))}</b>
      <span class="muted tiny">${last ? (last.date === today ? 'heute' : esc(fmtDate(last.date))) : 'keine Werte (7 T)'}${pos ? ` · ${esc(POS_TEXT[pos])}` : ''}</span>
      ${ref?.lo != null ? `<span class="muted tiny">normal ${esc(fmtVal(k, ref.lo))}–${esc(fmtVal(k, ref.hi))}</span>` : `<span class="muted tiny">${ref ? 'Normalbereich ab ' + REF_MIN + ' Werten' : 'noch keine Referenz'}</span>`}
      ${sparkline(series)}
    </div>`;
  }).join('');
  return `<section class="card">
    <div class="row between"><h3>Favoriten</h3><button type="button" class="link small" data-favs aria-haspopup="dialog">Wählen</button></div>
    ${favs.length ? `<div class="favs">${tiles}</div><p class="muted tiny">● im, ▲ über, ▼ unter deinem Normalbereich (mittlere 50 % der letzten 60 Tage) · Linie = letzte 30 Tage.</p>` : '<p class="muted small">Keine Favoriten gewählt.</p>'}
  </section>`;
}

// ---------- Persönliche Referenzwerte ----------
const REF_KEYS = [['score', 'Tagesform'], ['hrv', 'HRV'], ['rhr', 'Ruhepuls'], ['sleepMin', 'Schlaf']];
function refCard(today) {
  const avgN = (k, n) => mean(seriesOf(S.days, k, addDays(today, -(n - 1)), today).map((p) => p.v));
  const rows = REF_KEYS.map(([k, label]) => {
    const ref = personalRef(S.days, k, today);
    const q = dataQuality(S.days, k, today);
    const tr = trend(S.days, k, today, 90);
    const last = latest(k, today);
    const pos = refPosition(ref, last?.v);
    const a7 = avgN(k, 7); const a30 = avgN(k, 30); const a90 = avgN(k, 90);
    const better = BETTER[k];
    const trCls = tr.perMonth == null || !tr.reliable ? '' : (better === 'high' ? tr.perMonth > 0 : tr.perMonth < 0) ? 'up' : 'down';
    const trAbs = k === 'sleepMin' ? Math.round(Math.abs(tr.perMonth ?? 0)) : Math.round(Math.abs(tr.perMonth ?? 0) * 10) / 10;
    const trTxt = tr.perMonth == null ? `noch kein Trend (${tr.n} Werte in 90 Tagen)`
      : `${trAbs === 0 ? '±' : tr.perMonth > 0 ? '+' : '−'}${k === 'sleepMin' ? `${trAbs} min` : fmtNum(trAbs, 1)}${UNIT[k] && k !== 'sleepMin' ? UNIT[k] : ''} pro Monat${tr.reliable ? '' : ' (noch unsicher)'}`;
    const refTxt = !ref ? 'noch keine Referenz'
      : ref.lo != null ? `${fmtVal(k, ref.lo)} – ${fmtVal(k, ref.hi)}`
        : ref.source === 'fixed' ? `Ausgangswert ${fmtVal(k, ref.median)} (fest)` : `Median ${fmtVal(k, ref.median)} (erst ${ref.n} Werte)`;
    return `<div class="ref-row">
      <div class="row between"><b>${esc(label)}</b><span class="q q-${q.level === 'gut' ? 'ok' : q.level === 'lückenhaft' ? 'gap' : 'low'}" title="${q.n} von ${q.of} Tagen erfasst">${esc(q.level === 'gut' ? 'Daten gut' : q.level === 'lückenhaft' ? 'Daten lückenhaft' : 'zu wenig Daten')}</span></div>
      <div class="ref-grid">
        <span class="muted">Normalbereich</span><span>${esc(refTxt)}</span>
        <span class="muted">Zuletzt</span><span>${last ? `${esc(fmtVal(k, last.v))}${last.date !== today ? ` <span class="muted tiny">(${esc(fmtDate(last.date))})</span>` : ''}${pos ? ` · <span class="pos ${pos}">${esc(POS_TEXT[pos])}</span>` : ''}` : '–'}</span>
        <span class="muted">Ø 7 · 30 · 90 T</span><span>${esc(fmtVal(k, a7.avg))} · ${esc(fmtVal(k, a30.avg))} · ${esc(fmtVal(k, a90.avg))} <span class="muted tiny">n=${a7.n}/${a30.n}/${a90.n}</span></span>
        <span class="muted">Trend 90 T</span><span class="dl ${trCls}">${esc(trTxt)}</span>
      </div>
    </div>`;
  }).join('');
  return `<h2 class="section-title">Persönliche Referenzwerte</h2>
  <section class="card refs">
    ${rows}
    <details class="small"><summary>Wie wird das berechnet?</summary>
      <p class="small">Normalbereich = die mittleren 50 % deiner Werte der letzten 60 Tage (25.–75. Perzentil), ab ${REF_MIN} Werten. Vorher wird ein fester Ausgangswert gezeigt und so gekennzeichnet. Trend = Gerade durch die erfassten Werte der letzten 90 Tage; „unsicher“, solange es weniger als 20 Werte über mindestens 45 Tage sind. Datenlage = Anteil erfasster Tage der letzten 30 Tage (gut ab 60 %, lückenhaft ab 30 %).</p>
    </details>
    <p class="muted tiny">Vergleich mit dir selbst, nicht mit allgemeinen Grenzwerten. Keine medizinische Bewertung.</p>
  </section>`;
}

// ---------- Einflussfaktoren ----------
function driversCard(today) {
  const { factors, missing } = scoreDrivers(S.days, today);
  const scoreSeries = seriesOf(S.days, 'score', addDays(today, -29), today);
  const ref = personalRef(S.days, 'score', today);
  const items = factors.slice(0, 5).map((f) => {
    const pts = Math.round(f.impact);
    const cls = Math.abs(f.impact) < 0.5 ? '' : f.impact > 0 ? 'up' : 'down';
    return `<li><span class="drv-l">${esc(f.label)}</span>
      <span class="dl ${cls}">${Math.abs(f.impact) < 0.5 ? '±0' : `${pts > 0 ? '+' : '−'}${Math.abs(pts) || '<1'}`} Pkt.</span>
      <span class="muted tiny">Teilwert Ø ${fmtNum(f.cur, 0)} (7 T, n=${f.n7}) statt ${fmtNum(f.prev, 0)} (28 T davor, n=${f.n28})</span></li>`;
  }).join('');
  return `<h2 class="section-title">Was deine Tagesform bewegt</h2>
  <section class="card">
    ${factors.length ? `<ul class="drivers">${items}</ul>
      <p class="muted tiny">Pkt. = ungefährer Einfluss auf den Score (Abweichung des Teilwerts × Gewicht). Vergleich: letzte 7 Tage mit den 28 Tagen davor. HRV und Ruhepuls werden jeden Tag an deiner eigenen Basis der 4 Wochen davor gemessen – steigt dein Grundniveau, sinkt der Teilwert auch bei gleichen Messwerten.</p>`
    : '<p class="muted small">Noch zu wenig Daten: Pro Teilwert braucht es mindestens 3 Werte in den letzten 7 Tagen und 7 in den 28 Tagen davor.</p>'}
    ${missing.length ? `<p class="muted tiny">Nicht bewertet (zu wenig Werte): ${esc(missing.map((m) => `${m.label} ${m.n7}/${m.n28}`).join(' · '))}</p>` : ''}
    <h3 class="gap-top">Tagesform, letzte 30 Tage</h3>
    ${lineChart({ labels: scoreSeries.map((p) => p.date), values: scoreSeries.map((p) => p.v), color: 'var(--accent)', yMin: 0, yMax: 100, band: ref?.lo != null ? { lo: ref.lo, hi: ref.hi } : undefined })}
    ${bandNote(ref)}
  </section>`;
}

// ---------- Verknüpfte Seiten ----------
function linksCard() {
  return `<div class="link-pair">
    <a class="card linkcard" href="#/zeitachse">📈 Zeitachse<span class="muted small">Alle Werte auf einer Zeitachse</span></a>
    <a class="card linkcard" href="#/zusammenhaenge">🔗 Zusammenhänge<span class="muted small">Was schwankt gemeinsam?</span></a>
  </div>`;
}

function bandNote(ref) {
  return ref?.lo != null ? '<div class="muted tiny">Getönte Fläche = dein Normalbereich (mittlere 50 % der letzten 60 Tage).</div>' : '';
}

// ---------- Tagesform ----------
function formCard(today) {
  // heute, sonst der letzte Tag der letzten 3 mit Score
  let date = today;
  let f = formScore(S.days, today);
  for (let i = 1; f.score == null && i <= 3; i++) {
    const g = formScore(S.days, addDays(today, -i));
    if (g.score != null) { f = g; date = addDays(today, -i); }
  }
  const band = scoreBand(f.score);
  const anom = anomalies(S.days, today);
  const label = date === today ? 'heute' : fmtDate(date);
  return `<section class="card form-card">
    <div class="row between"><h3>Tagesform <span class="muted small">${esc(label)}</span></h3><span class="band ${band.cls}">${band.label}</span></div>
    ${f.score != null ? `
    <div class="form-top">
      <div class="form-ring">${ring({ color: `pink ${band.cls}`, value: f.score, goal: 100, label: '', valHtml: `${f.score}<small>von 100</small>`, sub: '' })}</div>
      <div class="sp">${f.parts.map((p) => `<div class="sp-row" title="${esc(p.basis)}"><span>${esc(p.label)}</span><div class="sp-bar"><i style="width:${p.score}%"></i></div><b>${p.score}</b></div>`).join('')}</div>
    </div>
    <details class="small"><summary>Datengrundlage</summary>
      <ul class="basis">${f.parts.map((p) => `<li><b>${esc(p.label)}</b> ${esc(p.value)} → ${p.score} <span class="muted">(${esc(p.basis)}, Gewicht ${p.w} %)</span></li>`).join('')}</ul>
    </details>
    <p class="muted small">Berechnet aus ${f.parts.length} von ${SCORE_PARTS.length} Werten${f.missing.length ? ` · fehlt: ${esc(f.missing.join(', '))} (zählt nicht als 0)` : ''}.</p>`
    : `<p class="muted">Für einen Score braucht es mindestens ${MIN_PARTS} Werte an einem Tag (z. B. Knie-Schmerz, Befinden, Schlaf, HRV, Ruhepuls). ${f.parts.length ? `Heute vorhanden: ${esc(f.parts.map((p) => p.label).join(', '))}.` : ''}</p>
      <a class="btn ghost sm" href="#/heute">Tages-Check ausfüllen</a>`}
    ${anom.length ? `<div class="anom">⚠️ Auffällig heute: ${esc(anom.join(' · '))}</div>` : ''}
    <p class="muted tiny">Orientierung aus deinen eigenen Werten – keine medizinische Bewertung.</p>
  </section>`;
}

// ---------- Insights ----------
function insightsCard(today) {
  const list = insights(S.days, S.sessions, today);
  const cov = dataCoverage(S.days, today);
  return `<h2 class="section-title">Performance Insights</h2>
  <section class="card">
    ${list.length ? `<ul class="insights">${list.map((x) => `<li class="ins ${x.tone}">
      <span class="ins-i" aria-hidden="true">${x.icon}</span>
      <div><b>${esc(x.title)}</b>
        <div class="small">${esc(x.change)}</div>
        <div class="small ins-txt">${esc(x.text)}</div>
        <dl class="ins-meta">
          <dt>Zeitraum</dt><dd>${esc(x.period)}</dd>
          <dt>Messwerte</dt><dd>${esc(x.n)}</dd>
          <dt>Referenz</dt><dd>${esc(x.reference)}</dd>
          <dt>Unsicherheit</dt><dd>${esc(x.uncertainty)}</dd>
        </dl>
      </div>
    </li>`).join('')}</ul>
    <p class="muted tiny">Beschreibungen deiner eigenen Werte – keine Diagnose. Bei Beschwerden zählt die Einschätzung von Ärztin, Arzt oder Physio.</p>`
    : `<p class="muted">Noch zu wenig Daten für belastbare Aussagen. In den letzten 30 Tagen erfasst: Ruhepuls ${cov.rhr}×, HRV ${cov.hrv}×, Schlaf ${cov.sleepMin}×, Befinden ${cov.mood}×, Knie ${cov.pain}×. Für Vergleiche braucht es mindestens 4 Werte in der letzten Woche und 10 in den 4 Wochen davor.</p>`}
  </section>`;
}

// ---------- Diese Woche ----------
function weekCard(today) {
  const ws = weekStart(today);
  const dd = dateRange(ws, addDays(ws, 6));
  const cur = periodStats(S.days, S.sessions, ws, today);
  const prev = periodStats(S.days, S.sessions, addDays(ws, -7), addDays(ws, -1));
  const cells = dd.map((d, i) => {
    const sess = S.sessions.filter((s) => s.date === d);
    const mins = sess.map(sessMinutes).filter((v) => v != null).reduce((a, b) => a + b, 0);
    const a = ampel(S.days[d]);
    return `<a class="wd ${d === today ? 'today' : ''} ${d > today ? 'future' : ''}" href="#/heute/${d}" aria-label="${esc(fmtDate(d))}: ${sess.length} Einheiten">
      <span class="wd-n">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][i]}</span>
      <span class="wd-dots">${sess.map((s) => `<i class="cat-${baseOf(catOf(s))}" title="${esc(s.name)}"></i>`).join('') || '<i class="none"></i>'}</span>
      <span class="wd-m">${mins ? `${mins}′` : ''}</span>
      ${a.color ? `<span class="dot ${a.color} ${a.provisional ? 'prov' : ''}"></span>` : '<span class="dot-empty"></span>'}
    </a>`;
  }).join('');
  const dCount = cur.trainings - prev.trainings;
  return `<h2 class="section-title">Diese Woche</h2>
  <section class="card">
    <div class="week-strip">${cells}</div>
    <div class="kpis">
      <div><b>${cur.trainings}</b><span>von ${GOALS.trainingsPerWeek} Einheiten</span></div>
      <div><b>${cur.minutes != null ? cur.minutes : '–'}</b><span>Minuten${cur.minutesN < cur.trainings ? ` (${cur.minutesN} mit Dauer)` : ''}</span></div>
      <div><b>${dCount === 0 ? '±0' : dCount > 0 ? `+${dCount}` : dCount}</b><span>vs. letzte Woche (${prev.trainings})</span></div>
    </div>
    <div class="legend small">${Object.entries(CATS).filter(([, c]) => !c.custom).map(([k, c]) => `<span><i class="cat-${k}"></i>${esc(c.label)}</span>`).join('')}<span><span class="dot green"></span>Knie-Ampel</span></div>
  </section>`;
}

// ---------- Vergleich 7 / 30 / 90 ----------
function compareCard(today) {
  const c = compareWindow(S.days, S.sessions, today, cmpN);
  const row = (label, cur, prev, { fmt = (v) => fmtNum(v, 1), better = 'high', n } = {}) => {
    const has = cur != null && prev != null;
    const dlt = has ? cur - prev : null;
    const good = dlt == null || dlt === 0 ? '' : (better === 'high' ? dlt > 0 : dlt < 0) ? 'up' : 'down';
    return `<tr><th>${label}</th><td>${cur != null ? fmt(cur) : '–'}${n ? ` <span class="muted tiny">n=${n[0]}</span>` : ''}</td>
      <td class="muted">${prev != null ? fmt(prev) : '–'}${n ? ` <span class="tiny">n=${n[1]}</span>` : ''}</td>
      <td class="dl ${better === 'none' ? '' : good}">${dlt == null ? '' : dlt === 0 ? '±0' : `${dlt > 0 ? '↑' : '↓'} ${fmt(Math.abs(dlt))}`}</td></tr>`;
  };
  const a = c.cur; const b = c.prev;
  return `<h2 class="section-title">Vergleich</h2>
  <section class="card">
    <div class="row between wrap"><span class="muted small">letzte ${cmpN} Tage vs. ${cmpN} Tage davor</span>
      <div class="seg" role="group" aria-label="Vergleichszeitraum">${[7, 30, 90].map((n) => `<button class="chip ${cmpN === n ? 'on' : ''}" data-cmp="${n}">${n} T</button>`).join('')}</div></div>
    <table class="cmp"><thead><tr><th></th><th>Jetzt</th><th>Davor</th><th>Δ</th></tr></thead><tbody>
      ${row('Trainings', a.trainings, b.trainings, { fmt: (v) => fmtNum(v, 0) })}
      ${row('Trainingsminuten', a.minutes, b.minutes, { fmt: (v) => fmtNum(v, 0) })}
      ${row('Ø Tagesform', a.score.avg, b.score.avg, { fmt: (v) => fmtNum(v, 0), n: [a.score.n, b.score.n] })}
      ${row('Ø Ruhepuls', a.rhr.avg, b.rhr.avg, { better: 'low', n: [a.rhr.n, b.rhr.n] })}
      ${row('Ø HRV', a.hrv.avg, b.hrv.avg, { fmt: (v) => fmtNum(v, 0), n: [a.hrv.n, b.hrv.n] })}
      ${row('Ø Schlaf', a.sleepMin.avg, b.sleepMin.avg, { fmt: (v) => fmtMin(Math.round(v)), n: [a.sleepMin.n, b.sleepMin.n] })}
      ${row('Ø Knie-Schmerz', a.pain.avg, b.pain.avg, { better: 'low', n: [a.pain.n, b.pain.n] })}
      ${row('Ø Befinden', a.mood.avg, b.mood.avg, { n: [a.mood.n, b.mood.n] })}
      ${row('Grün-Anteil', a.green.share != null ? a.green.share * 100 : null, b.green.share != null ? b.green.share * 100 : null, { fmt: (v) => `${fmtNum(v, 0)} %`, n: [a.green.n, b.green.n] })}
    </tbody></table>
    <p class="muted tiny">n = Anzahl Tage mit Wert. Durchschnitte nur aus erfassten Tagen; leere Tage zählen nicht.</p>
  </section>`;
}

// ---------- Monate / Quartale ----------
function periodCard(today) {
  const periods = periodMode === 'month' ? monthPeriods(today, 6) : quarterPeriods(today, 4);
  const rows = periods.map((p) => {
    const s = periodStats(S.days, S.sessions, p.from, p.to);
    return `<tr><th>${p.label}${p.partial ? '<span class="muted tiny"> bis heute</span>' : ''}</th>
      <td>${s.trainings}</td><td>${s.minutes ?? '–'}</td>
      <td>${s.score.avg != null ? fmtNum(s.score.avg, 0) : '–'}</td>
      <td>${s.pain.avg != null ? fmtNum(s.pain.avg, 1) : '–'}</td>
      <td>${s.green.share != null ? `${fmtNum(s.green.share * 100, 0)} %` : '–'}</td>
      <td class="muted">${s.entries}/${s.days}</td></tr>`;
  }).join('');
  return `<h2 class="section-title">Monate &amp; Quartale</h2>
  <section class="card">
    <div class="seg" role="group" aria-label="Übersicht">${[['month', 'Monate'], ['quarter', 'Quartale']].map(([k, l]) => `<button class="chip ${periodMode === k ? 'on' : ''}" data-pm="${k}">${l}</button>`).join('')}</div>
    <div class="table-scroll"><table class="cmp period"><thead><tr><th></th><th>Einh.</th><th>Min.</th><th>Form</th><th>Knie</th><th>Grün</th><th>Tage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted tiny">Form = Ø Tagesform · Knie = Ø Schmerz 0–10 · Tage = Tage mit Tages-Check / Tage im Zeitraum.</p>
  </section>`;
}

function chartCard(title, svg, foot) {
  return `<section class="card chart"><h3>${esc(title)}</h3>${svg}${foot || ''}</section>`;
}

function stat(values, unit) {
  const v = values.filter((x) => x != null);
  if (!v.length) return '';
  return `<div class="muted small">Ø ${fmtNum(avg(v), 1)}${unit} · min ${fmtNum(Math.min(...v), 1)} · max ${fmtNum(Math.max(...v), 1)} · ${v.length} Werte</div>`;
}
