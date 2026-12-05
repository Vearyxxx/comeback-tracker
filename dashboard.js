// Verlauf: Hinweise, Ampel-Kalender und Diagramme über 4 oder 12 Wochen.

import { S } from './store.js';
import {
  $$, esc, isoDate, addDays, weekStart, dateRange, fmtDate, fmtNum, fmtShort, daysBetween, avg,
} from './utils.js';
import {
  ampel, redStreak, loadHints, BASELINE, THRESH, AMPEL_LABEL,
} from './logic.js';
import { lineChart, barChart } from './charts.js';
import { allSuggestions } from './progress.js';
import { currentPhase, phaseReady } from './phases.js';
import { alertBox, hintBox } from './common.js';
import { dayTotals } from './nutrition.js';

let weeks = 4;

export function render(root) {
  const today = isoDate();
  const from = addDays(weekStart(today), -(weeks - 1) * 7);
  const dates = dateRange(from, today);
  const days = dates.map((d) => S.days[d]);

  // ---- Hinweise ----
  const notes = [];
  const streak = redStreak(S.days, today);
  if (streak.span > THRESH.redDays) notes.push(alertBox('Physio kontaktieren', `Ampel seit ${streak.span} Tagen rot.`));
  const hints = loadHints(S.days, today);
  if (hints.length) notes.push(hintBox('Heute leichter trainieren', hints));
  const sugg = allSuggestions(today);
  if (sugg.length) notes.push(`<a class="card linkcard" href="#/training">💡 ${sugg.length} Steigerungsvorschlag${sugg.length > 1 ? 'e' : ''} ›</a>`);
  const lb = S.meta.lastBackup;
  if (Object.keys(S.days).length > 7 && (!lb || daysBetween(lb, today) > 14)) {
    notes.push(`<a class="card linkcard" href="#/mehr">💾 ${lb ? `Letztes Backup vor ${daysBetween(lb, today)} Tagen` : 'Noch kein Backup gemacht'} – jetzt sichern ›</a>`);
  }

  // ---- Ampel-Zählung ----
  const counts = { green: 0, yellow: 0, red: 0 };
  days.forEach((d) => { const c = ampel(d).color; if (c) counts[c]++; });

  // ---- Wochen ----
  const weekKeys = [];
  for (let w = from; w <= today; w = addDays(w, 7)) weekKeys.push(w);
  const sessionsByWeek = weekKeys.map((w) => S.sessions.filter((s) => weekStart(s.date) === w));
  const sessionCounts = sessionsByWeek.map((l) => l.length);
  const weekSub = sessionsByWeek.map((l) => {
    const sets = l.reduce((n, s) => n + (s.exercises || []).reduce((m, e) => m + e.sets.length, 0), 0);
    const bike = l.reduce((n, s) => n + (s.cardio?.minutes || 0), 0);
    return [sets ? `${sets} Sätze` : '', bike ? `${bike} min Rad` : ''].filter(Boolean).join(' · ');
  });

  const phase = currentPhase();
  const pick = (k) => days.map((d) => d?.[k] ?? null);

  root.innerHTML = `
  <section class="card">
    <div class="row between"><h2>Verlauf</h2>
      <div class="seg">${[4, 12].map((w) => `<button class="chip ${weeks === w ? 'on' : ''}" data-w="${w}">${w} Wo.</button>`).join('')}</div>
    </div>
    <a class="small muted" href="#/phasen">Phase ${phase.id}: ${esc(phase.name)}${phaseReady(phase) ? ' – bereit für die nächste Phase ✅' : ''} ›</a>
  </section>

  ${notes.join('')}

  <section class="card">
    <h3>Ampel-Kalender</h3>
    <div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal">${dates.map((d) => {
      const a = ampel(S.days[d]);
      return `<a href="#/heute/${d}" class="${a.color || 'none'} ${a.provisional ? 'prov' : ''} ${d === today ? 'today' : ''}" title="${esc(fmtDate(d))}">${Number(d.slice(8))}</a>`;
    }).join('')}</div>
    <div class="muted small">${Object.entries(counts).map(([k, v]) => `${AMPEL_LABEL[k]} ${v}`).join(' · ')} · ohne Eintrag ${dates.length - counts.green - counts.yellow - counts.red} · blass = vorläufig</div>
  </section>

  ${chartCard('Knie-Schmerz (0–10)', lineChart({ labels: dates, values: pick('pain'), color: 'var(--red)', yMin: 0, yMax: 10 }), stat(pick('pain'), ''))}
  ${chartCard('Ruhepuls', lineChart({ labels: dates, values: pick('rhr'), color: 'var(--pink)', refs: [{ y: BASELINE.rhr, label: `Basis ${BASELINE.rhr}` }] }), stat(pick('rhr'), ' bpm'))}
  ${chartCard('HRV', lineChart({ labels: dates, values: pick('hrv'), color: 'var(--green)', refs: [{ y: BASELINE.hrv, label: `Basis ${BASELINE.hrv}` }, { y: THRESH.hrvLow, label: `${THRESH.hrvLow}` }] }), stat(pick('hrv'), ' ms'))}
  ${chartCard('Schlafdauer (h)', lineChart({ labels: dates, values: pick('sleepMin').map((v) => (v == null ? null : v / 60)), color: 'var(--indigo)', refs: [{ y: BASELINE.sleepMin / 60, label: 'Basis 6:50' }, { y: 6, label: '6 h' }], fmt: (v) => fmtNum(v, 1) }), stat(pick('sleepMin').map((v) => (v == null ? null : v / 60)), ' h'))}
  ${chartCard('Eiweiß pro Tag (g, geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).protein ?? null), color: 'var(--protein)' }), stat(dates.map((d) => dayTotals(d).protein ?? null), ' g'))}
  ${chartCard('Kalorien pro Tag (geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).kcal ?? null), color: 'var(--orange)' }), '<div class="muted small">Nur Tage mit eingetragenen Mahlzeiten. Fehlende Mahlzeiten senken die Summe.</div>')}
  ${chartCard('Gewicht (kg, wöchentlich)', lineChart({ labels: weekKeys, values: weekKeys.map((w) => S.weeks[w]?.weight ?? null), color: 'var(--purple)', refs: [{ y: 64, label: '64' }, { y: 66, label: '66' }], fmt: (v) => fmtNum(v, 1) }), '')}
  ${chartCard('Trainingseinheiten pro Woche', barChart({ labels: weekKeys, values: sessionCounts }),
    `<div class="muted small">${weekKeys.map((w, i) => (weekSub[i] ? `${fmtShort(w)}: ${weekSub[i]}` : '')).filter(Boolean).join('<br>')}</div>`)}
  `;

  $$('[data-w]', root).forEach((b) => b.addEventListener('click', () => { weeks = Number(b.dataset.w); render(root); }));
}

function chartCard(title, svg, foot) {
  return `<section class="card chart"><h3>${esc(title)}</h3>${svg}${foot || ''}</section>`;
}

function stat(values, unit) {
  const v = values.filter((x) => x != null);
  if (!v.length) return '';
  return `<div class="muted small">Ø ${fmtNum(avg(v), 1)}${unit} · min ${fmtNum(Math.min(...v), 1)} · max ${fmtNum(Math.max(...v), 1)} · ${v.length} Werte</div>`;
}
