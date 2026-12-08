// Verlauf / Performance-Dashboard: Tagesform, Performance Insights, Wochenübersicht,
// Vergleich 7/30/90 Tage, Monate & Quartale, Ampel-Kalender und Diagramme (4–52 Wochen).

import { S } from './store.js';
import {
  $$, esc, isoDate, addDays, weekStart, dateRange, fmtDate, fmtNum, fmtShort, fmtMin, daysBetween, avg,
} from './utils.js';
import {
  ampel, redStreak, loadHints, BASELINE, THRESH, AMPEL_LABEL, GOALS,
} from './logic.js';
import { lineChart, barChart } from './charts.js';
import { allSuggestions } from './progress.js';
import { currentPhase, phaseReady } from './phases.js';
import { alertBox, hintBox } from './common.js';
import { dayTotals } from './nutrition.js';
import {
  formScore, scoreBand, insights, anomalies, dataCoverage, compareWindow, periodStats,
  monthPeriods, quarterPeriods, sessMinutes, SCORE_PARTS, MIN_PARTS,
} from './insights.js';
import { ring, animateGlance } from './glance.js';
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
  const lb = S.meta.lastBackup;
  if (Object.keys(S.days).length > 7 && (!lb || daysBetween(lb, today) > 14)) {
    notes.push(`<a class="card linkcard" href="#/mehr">💾 ${lb ? `Letztes Backup vor ${daysBetween(lb, today)} Tagen` : 'Noch kein Backup gemacht'} – jetzt sichern ›</a>`);
  }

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

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Verlauf</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${[4, 12, 26, 52].map((w) => `<button class="chip ${weeks === w ? 'on' : ''}" data-w="${w}">${w < 52 ? `${w} Wo.` : '1 Jahr'}</button>`).join('')}</div>
    </div>
    <a class="small muted" href="#/phasen">Phase ${phase.id}: ${esc(phase.name)}${phaseReady(phase) ? ' – bereit für die nächste Phase ✅' : ''} ›</a>
  </section>

  ${notes.join('')}

  ${formCard(today)}
  ${insightsCard(today)}
  ${weekCard(today)}
  ${compareCard(today)}
  ${periodCard(today)}

  <section class="card">
    <h3>Ampel-Kalender${weeks > 12 ? ' <span class="muted small">(letzte 12 Wochen)</span>' : ''}</h3>
    <div class="cal-head">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal">${calDates.map((d) => {
      const a = ampel(S.days[d]);
      return `<a href="#/heute/${d}" class="${a.color || 'none'} ${a.provisional ? 'prov' : ''} ${d === today ? 'today' : ''}" title="${esc(fmtDate(d))}">${Number(d.slice(8))}</a>`;
    }).join('')}</div>
    <div class="muted small">${Object.entries(counts).map(([k, v]) => `${AMPEL_LABEL[k]} ${v}`).join(' · ')} · ohne Eintrag ${calDates.length - counts.green - counts.yellow - counts.red} · blass = vorläufig</div>
  </section>

  <h2 class="section-title">Diagramme</h2>
  ${chartCard(weeks > 12 ? 'Tagesform (Ø pro Woche)' : 'Tagesform (0–100)', weeks > 12
    ? lineChart({ labels: weekKeys, values: weekScores, color: 'var(--accent)', yMin: 0, yMax: 100 })
    : lineChart({ labels: dates, values: scores, color: 'var(--accent)', yMin: 0, yMax: 100 }), stat(scores, ''))}
  ${chartCard('Befinden (1–5)', lineChart({ labels: dates, values: pick('mood'), color: 'var(--blue)', yMin: 1, yMax: 5 }), stat(pick('mood'), ''))}
  ${chartCard('Knie-Schmerz (0–10)', lineChart({ labels: dates, values: pick('pain'), color: 'var(--red)', yMin: 0, yMax: 10 }), stat(pick('pain'), ''))}
  ${chartCard('Ruhepuls', lineChart({ labels: dates, values: pick('rhr'), color: 'var(--pink)', refs: [{ y: BASELINE.rhr, label: `Basis ${BASELINE.rhr}` }] }), stat(pick('rhr'), ' bpm'))}
  ${chartCard('HRV', lineChart({ labels: dates, values: pick('hrv'), color: 'var(--green)', refs: [{ y: BASELINE.hrv, label: `Basis ${BASELINE.hrv}` }, { y: THRESH.hrvLow, label: `${THRESH.hrvLow}` }] }), stat(pick('hrv'), ' ms'))}
  ${chartCard('Schlafdauer (h)', lineChart({ labels: dates, values: pick('sleepMin').map((v) => (v == null ? null : v / 60)), color: 'var(--indigo)', refs: [{ y: BASELINE.sleepMin / 60, label: 'Basis 6:50' }, { y: 6, label: '6 h' }], fmt: (v) => fmtNum(v, 1) }), stat(pick('sleepMin').map((v) => (v == null ? null : v / 60)), ' h'))}
  ${chartCard('Eiweiß pro Tag (g, geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).protein ?? null), color: 'var(--protein)' }), stat(dates.map((d) => dayTotals(d).protein ?? null), ' g'))}
  ${chartCard('Kalorien pro Tag (geschätzt)', lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).kcal ?? null), color: 'var(--orange)' }), '<div class="muted small">Nur Tage mit eingetragenen Mahlzeiten. Fehlende Mahlzeiten senken die Summe.</div>')}
  ${chartCard('Gewicht (kg, wöchentlich)', lineChart({ labels: weekKeys, values: weekKeys.map((w) => S.weeks[w]?.weight ?? null), color: 'var(--purple)', refs: [{ y: 64, label: '64' }, { y: 66, label: '66' }], fmt: (v) => fmtNum(v, 1) }), '')}
  ${chartCard('Trainingseinheiten pro Woche', barChart({ labels: weekKeys, values: sessionCounts }),
    weeks <= 12 ? `<div class="muted small">${weekKeys.map((w, i) => (weekSub[i] ? `${fmtShort(w)}: ${weekSub[i]}` : '')).filter(Boolean).join('<br>')}</div>` : '')}
  ${chartCard('Trainingsminuten pro Woche', barChart({ labels: weekKeys, values: minutesByWeek, color: 'var(--blue)' }), '<div class="muted small">Nur Einheiten mit eingetragener Dauer.</div>')}
  `;

  animateGlance(root);
  $$('[data-w]', root).forEach((b) => b.addEventListener('click', () => { weeks = Number(b.dataset.w); render(root); }));
  $$('[data-cmp]', root).forEach((b) => b.addEventListener('click', () => { cmpN = Number(b.dataset.cmp); render(root); }));
  $$('[data-pm]', root).forEach((b) => b.addEventListener('click', () => { periodMode = b.dataset.pm; render(root); }));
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
      <div><b>${esc(x.title)}</b><div class="small">${esc(x.text)}</div><div class="muted tiny">Grundlage: ${esc(x.basis)}</div></div>
    </li>`).join('')}</ul>`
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
