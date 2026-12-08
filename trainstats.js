// Trainings-Auswertung: Volumen, Bestleistungen, Übungshistorie, Wochenvergleiche, Cardio, Kalender.
// Volumen = Gewicht × Wiederholungen, nur für Sätze mit beiden Angaben. Fehlende Werte zählen nicht als 0.

import { S, getPhoto } from './store.js';
import {
  $, $$, esc, isoDate, addDays, weekStart, dateRange, fmtDate, fmtNum, avg,
} from './utils.js';
import { lineChart, barChart } from './charts.js';
import { entrySummary, suggestionFor } from './progress.js';
import {
  CATS, catOf, baseOf, weekPlan, DOW, isoDow,
} from './workouts.js';
import { DISCLAIMER } from './common.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);
const nn = (v) => v != null;

// =====================================================================
// Reine Berechnungen (getestet in tests.js)
// =====================================================================
export const setVolume = (s) => (s?.weight > 0 && s?.reps > 0 ? s.weight * s.reps : null);

export function entryVolume(e) {
  const v = (e?.sets || []).map(setVolume).filter(nn);
  return v.length ? sum(v) : null;
}

export function sessionVolume(s) {
  if (s?.kind !== 'strength') return null;
  const v = (s.exercises || []).map(entryVolume).filter(nn);
  return v.length ? sum(v) : null;
}

export const sessionSets = (s) => (s?.exercises || []).reduce((n, e) => n + (e.sets?.length || 0), 0);
export const sessMin = (s) => (s?.kind === 'cardio' ? s.cardio?.minutes : s?.duration) ?? null;

const maxOf = (sets, k) => { const v = sets.map((x) => x[k]).filter(nn); return v.length ? Math.max(...v) : null; };

/** Verlauf einer Übung, älteste zuerst */
export function exerciseHistory(exId, sessions = S.sessions) {
  return sessions
    .filter((s) => s.exercises?.some((e) => e.exId === exId && e.sets?.length))
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    .map((s) => {
      const entry = s.exercises.find((e) => e.exId === exId);
      return {
        date: s.date, sessionId: s.id, entry, volume: entryVolume(entry),
        topWeight: maxOf(entry.sets, 'weight'), bestReps: maxOf(entry.sets, 'reps'), bestSecs: maxOf(entry.sets, 'secs'),
      };
    });
}

/** Persönliche Bestleistungen aus einem Verlauf */
export function personalBests(hist) {
  let maxWeight = null; let maxReps = null; let maxSecs = null; let maxVolume = null;
  for (const h of hist) {
    for (const s of h.entry.sets) {
      if (s.weight != null && (!maxWeight || s.weight > maxWeight.v || (s.weight === maxWeight.v && (s.reps ?? 0) > (maxWeight.reps ?? 0)))) {
        maxWeight = { v: s.weight, reps: s.reps ?? null, date: h.date };
      }
      if (s.reps != null && (!maxReps || s.reps > maxReps.v)) maxReps = { v: s.reps, weight: s.weight ?? null, date: h.date };
      if (s.secs != null && (!maxSecs || s.secs > maxSecs.v)) maxSecs = { v: s.secs, date: h.date };
    }
    if (h.volume != null && (!maxVolume || h.volume > maxVolume.v)) maxVolume = { v: h.volume, date: h.date };
  }
  return { n: hist.length, maxWeight, maxReps, maxSecs, maxVolume };
}

/**
 * Neue Bestleistungen einer Einheit gegenüber allen anderen Einheiten.
 * Nur wenn es schon frühere Werte gibt (die erste Einheit ist keine „Bestleistung“).
 */
export function newBests(session, sessions = S.sessions) {
  const out = [];
  const others = sessions.filter((s) => s.id !== session.id);
  for (const e of session.exercises || []) {
    const prev = personalBests(exerciseHistory(e.exId, others));
    if (!prev.n) continue;
    const w = maxOf(e.sets, 'weight');
    const r = maxOf(e.sets, 'reps');
    const sec = maxOf(e.sets, 'secs');
    const vol = entryVolume(e);
    if (w != null && prev.maxWeight && w > prev.maxWeight.v) out.push({ name: e.name, what: 'Gewicht', text: `${fmtNum(w)} kg` });
    if (r != null && prev.maxReps && r > prev.maxReps.v) out.push({ name: e.name, what: 'Wiederholungen', text: `${r} Wdh.` });
    if (sec != null && prev.maxSecs && sec > prev.maxSecs.v) out.push({ name: e.name, what: 'Zeit', text: `${sec} s` });
    if (vol != null && prev.maxVolume && vol > prev.maxVolume.v) out.push({ name: e.name, what: 'Volumen', text: `${fmtNum(vol, 0)} kg` });
  }
  return out;
}

/** Alle Übungen aus Vorlagen und gespeicherten Einheiten */
export function exerciseIndex(templates = S.templates, sessions = S.sessions) {
  const map = new Map();
  for (const t of templates) {
    for (const e of t.exercises || []) {
      const x = map.get(e.id) || { exId: e.id, name: e.name, tpls: [], n: 0, last: null };
      Object.assign(x, { name: e.name, desc: e.desc || x.desc, photoId: e.photoId ?? x.photoId, rest: e.rest ?? x.rest, target: e });
      x.tpls.push(t.name);
      map.set(e.id, x);
    }
  }
  for (const s of sessions) {
    for (const e of s.exercises || []) {
      if (!e.sets?.length) continue;
      const x = map.get(e.exId) || { exId: e.exId, name: e.name, tpls: [], n: 0, last: null, archived: true };
      x.n++;
      if (!x.last || s.date > x.last) x.last = s.date;
      map.set(e.exId, x);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Kennzahlen einer Woche (ws = Montag) */
export function weekAgg(sessions, ws, until = addDays(ws, 6)) {
  const list = sessions.filter((s) => s.date >= ws && s.date <= until);
  const mins = list.map(sessMin).filter(nn);
  const vols = list.map(sessionVolume).filter(nn);
  const byCat = {};
  list.forEach((s) => { const c = catOf(s); byCat[c] = (byCat[c] || 0) + 1; });
  return {
    ws, n: list.length, minutes: sum(mins), minN: mins.length, sets: sum(list.map(sessionSets)),
    volume: vols.length ? sum(vols) : null,
    cardioMin: sum(list.filter((s) => s.kind === 'cardio').map(sessMin).filter(nn)),
    byCat,
  };
}

/**
 * Wochenvergleich: diese Woche (bis heute), letzte Woche und Ø der bis zu 4 Wochen davor.
 * Wochen vor dem ersten Training zählen nicht mit (die App gab es da noch nicht).
 */
export function weekCompare(sessions, today = isoDate()) {
  const ws = weekStart(today);
  const cur = weekAgg(sessions, ws, today);
  const prev = weekAgg(sessions, addDays(ws, -7));
  const first = sessions.reduce((m, s) => (!m || s.date < m ? s.date : m), null);
  const older = [];
  for (let i = 2; i <= 5; i++) {
    const w = addDays(ws, -7 * i);
    if (first && addDays(w, 6) >= weekStart(first)) older.push(weekAgg(sessions, w));
  }
  const av = (k) => (older.length ? avg(older.map((w) => w[k] ?? 0)) : null);
  const avgVol = older.filter((w) => w.volume != null);
  return {
    cur, prev, weeks: older.length,
    avg: older.length ? {
      n: av('n'), minutes: av('minutes'), sets: av('sets'), cardioMin: av('cardioMin'),
      volume: avgVol.length ? avg(avgVol.map((w) => w.volume)) : null,
    } : null,
  };
}

/** Cardio-Auswertung eines Zeitraums */
export function cardioStats(sessions, from, to) {
  const list = sessions.filter((s) => s.kind === 'cardio' && s.date >= from && s.date <= to);
  const hr = list.map((s) => s.cardio?.avgHr).filter(nn);
  const pain = list.map((s) => s.cardio?.pain).filter(nn);
  const mins = list.map(sessMin).filter(nn);
  return {
    n: list.length, minutes: sum(mins), minN: mins.length,
    avgHr: hr.length ? { v: avg(hr), n: hr.length } : null,
    pain: pain.length ? { v: avg(pain), n: pain.length, max: Math.max(...pain) } : null,
    intervals: list.filter((s) => s.cardio?.mode === 'intervalle').length,
    easy: list.filter((s) => s.cardio?.mode === 'locker').length,
    byCat: list.reduce((m, s) => { const c = catOf(s); m[c] = (m[c] || 0) + (sessMin(s) || 0); return m; }, {}),
  };
}

// =====================================================================
// Statistik-Seite
// =====================================================================
let range = 12;
let calMonth = null; // 'YYYY-MM'
let root;

const f0 = (v) => (v == null ? '–' : fmtNum(v, 0));
const f1 = (v) => (v == null ? '–' : fmtNum(v, 1));

export function renderStats(el) {
  root = el;
  calMonth = calMonth || isoDate().slice(0, 7);
  drawStats();
}

function drawStats() {
  const today = isoDate();
  const ws = weekStart(today);
  const from = addDays(ws, -(range - 1) * 7);
  const weeks = [];
  for (let w = from; w <= today; w = addDays(w, 7)) weeks.push(w);
  const aggs = weeks.map((w) => weekAgg(S.sessions, w, w === ws ? today : addDays(w, 6)));
  const cmp = weekCompare(S.sessions, today);
  const planCur = weekPlan(ws).flatMap((d) => d.items);
  const planPrev = weekPlan(addDays(ws, -7)).flatMap((d) => d.items);
  const cs = cardioStats(S.sessions, from, today);
  const cardioSess = S.sessions.filter((s) => s.kind === 'cardio' && s.date >= from).sort((a, b) => (a.date < b.date ? -1 : 1));
  const exs = exerciseIndex().filter((x) => x.n || !x.archived);

  const row = (label, k, fmt = f0) => `<tr><th>${label}</th><td>${fmt(cmp.cur[k])}</td><td>${fmt(cmp.prev[k])}</td><td>${cmp.avg ? fmt(cmp.avg[k]) : '–'}</td></tr>`;

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Statistik</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${[4, 12, 26].map((w) => `<button class="chip ${range === w ? 'on' : ''}" data-w="${w}">${w} Wo.</button>`).join('')}</div>
    </div>
    <a class="small muted" href="#/training">‹ Zurück zum Training</a>
  </section>

  <section class="card">
    <h3>Wochenvergleich</h3>
    <div class="table-scroll"><table class="cmp">
      <thead><tr><th></th><th>Diese Woche</th><th>Letzte</th><th>Ø ${cmp.weeks ? `${cmp.weeks} Wo. davor` : 'davor'}</th></tr></thead>
      <tbody>
        ${row('Einheiten', 'n', f1)}
        ${row('Trainingsminuten', 'minutes')}
        ${row('Sätze', 'sets', f1)}
        ${row('Volumen (kg)', 'volume')}
        ${row('Cardio-Minuten', 'cardioMin')}
      </tbody></table></div>
    ${planCur.length || planPrev.length ? `<p class="small">Plan: diese Woche ${planCur.filter((x) => x.done).length} von ${planCur.length} geplanten erledigt · letzte Woche ${planPrev.filter((x) => x.done).length} von ${planPrev.length}.</p>` : ''}
    <p class="muted tiny">Diese Woche zählt bis heute. Minuten nur aus Einheiten mit Dauer (${cmp.cur.minN} von ${cmp.cur.n} diese Woche). Volumen = Gewicht × Wiederholungen, nur Sätze mit beiden Angaben; Übungen „pro Seite“ wie eingetragen.</p>
  </section>

  ${calendarCard(today)}

  <section class="card"><h3>Einheiten pro Woche</h3><div class="chart">${barChart({ labels: weeks, values: aggs.map((a) => a.n) })}</div></section>
  <section class="card"><h3>Trainingsminuten pro Woche</h3><div class="chart">${barChart({ labels: weeks, values: aggs.map((a) => a.minutes), color: 'var(--blue)' })}</div>
    <div class="muted small">Nur Einheiten, bei denen eine Dauer eingetragen ist.</div></section>
  <section class="card"><h3>Kraft-Volumen pro Woche (kg)</h3><div class="chart">${barChart({ labels: weeks, values: aggs.map((a) => a.volume ?? 0), color: 'var(--accent)', fmt: (v) => (v >= 1000 ? `${fmtNum(v / 1000, 1)}t` : Math.round(v)) })}</div>
    <div class="muted small">Übungen ohne Gewicht (Körpergewicht, Halten) fließen nicht ins Volumen ein.</div></section>

  <h2 class="section-title">Cardio <span class="muted small">${range} Wochen</span></h2>
  <section class="card">
    <div class="kpis">
      <div><b>${cs.n}</b><span>Einheiten</span></div>
      <div><b>${f0(cs.minutes)}</b><span>Minuten (n=${cs.minN})</span></div>
      <div><b>${cs.avgHr ? f0(cs.avgHr.v) : '–'}</b><span>Ø Puls${cs.avgHr ? ` (n=${cs.avgHr.n})` : ''}</span></div>
      <div><b>${cs.pain ? f1(cs.pain.v) : '–'}</b><span>Ø Knie dabei${cs.pain ? ` (n=${cs.pain.n}, max ${cs.pain.max})` : ''}</span></div>
      <div><b>${cs.intervals}</b><span>Intervall-Einheiten</span></div>
      <div><b>${cs.easy}</b><span>lockere Einheiten</span></div>
    </div>
    ${Object.keys(cs.byCat).length ? `<p class="small">${Object.entries(cs.byCat).map(([c, m]) => `${esc(CATS[c]?.label || c)}: ${m} min`).join(' · ')}</p>` : ''}
  </section>
  <section class="card"><h3>Cardio-Minuten pro Woche</h3><div class="chart">${barChart({ labels: weeks, values: aggs.map((a) => a.cardioMin), color: 'var(--blue)' })}</div></section>
  ${cardioSess.some((s) => s.cardio?.avgHr != null) ? `<section class="card"><h3>Ø Puls je Cardio-Einheit</h3><div class="chart">${lineChart({ labels: cardioSess.map((s) => s.date), values: cardioSess.map((s) => s.cardio?.avgHr ?? null), color: 'var(--coral)' })}</div>
    <div class="muted small">Ohne Trennung nach Intensität – Intervalle haben naturgemäß einen höheren Puls.</div></section>` : ''}

  <h2 class="section-title">Übungen & Bestleistungen</h2>
  <section class="card">
    ${exs.length ? `<ul class="ex-index">${exs.map((x) => { const pb = personalBests(exerciseHistory(x.exId)); return `<li><a href="#/uebung/${encodeURIComponent(x.exId)}">
      <b>${esc(x.name)}</b>
      <span class="muted small">${x.n ? `${x.n}× gemacht${x.last ? `, zuletzt ${esc(fmtDate(x.last))}` : ''}` : 'noch nicht gemacht'}${x.archived ? ' · nicht mehr in einer Vorlage' : ''}</span>
      ${pb.maxWeight || pb.maxReps || pb.maxSecs ? `<span class="pb-line">🏅 ${[pb.maxWeight ? `${fmtNum(pb.maxWeight.v)} kg` : '', pb.maxReps ? `${pb.maxReps.v} Wdh.` : '', pb.maxSecs ? `${pb.maxSecs.v} s` : ''].filter(Boolean).join(' · ')}</span>` : ''}
    </a></li>`; }).join('')}</ul>` : '<p class="muted small">Noch keine Übungen.</p>'}
    <a class="btn ghost sm block" href="#/vorlagen">Pläne, Übungen & Kategorien bearbeiten ›</a>
  </section>
  <p class="muted small center">${esc(DISCLAIMER)}</p>`;

  $$('[data-w]', root).forEach((b) => b.addEventListener('click', () => { range = Number(b.dataset.w); drawStats(); }));
  $$('[data-cal]', root).forEach((b) => b.addEventListener('click', () => {
    const [y, m] = calMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(b.dataset.cal), 1);
    calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    drawStats();
  }));
}

/** Monatskalender: Punkte je Einheit (Farbe = Kategorie), Ring = geplant, nicht erledigt */
function calendarCard(today) {
  const first = `${calMonth}-01`;
  const [y, m] = calMonth.split('-').map(Number);
  const nDays = new Date(y, m, 0).getDate();
  const dates = dateRange(first, `${calMonth}-${String(nDays).padStart(2, '0')}`);
  const lead = isoDow(first) - 1;
  const monthName = new Date(y, m - 1, 15).toLocaleDateString('de-AT', { month: 'long', year: 'numeric' });
  const inMonth = S.sessions.filter((s) => s.date.startsWith(calMonth));
  const mins = sum(inMonth.map(sessMin).filter(nn));
  return `<section class="card">
    <div class="row between"><button class="btn ghost sm" data-cal="-1" aria-label="Vormonat">‹</button><h3 class="center grow" style="margin:0">${esc(monthName)}</h3><button class="btn ghost sm" data-cal="1" aria-label="Folgemonat" ${calMonth >= today.slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div class="cal">
      ${DOW.map((d) => `<span class="cal-h">${d}</span>`).join('')}
      ${'<span></span>'.repeat(lead)}
      ${dates.map((d) => {
        const ss = inMonth.filter((s) => s.date === d);
        const planned = S.templates.filter((t) => (t.days || []).includes(isoDow(d)) && !ss.some((s) => s.tplId === t.id));
        const label = `${fmtDate(d)}: ${ss.length ? ss.map((s) => s.name).join(', ') : 'kein Training'}${planned.length && d >= today ? ` · geplant: ${planned.map((t) => t.name).join(', ')}` : ''}`;
        return `<a class="cal-d ${d === today ? 'today' : ''} ${d > today ? 'future' : ''}" href="#/heute/${d}" aria-label="${esc(label)}" title="${esc(label)}">
          <span>${Number(d.slice(8))}</span>
          <span class="cal-dots">${ss.map((s) => `<i class="cat-${baseOf(catOf(s))}"></i>`).join('')}${d >= today ? planned.map(() => '<i class="plan"></i>').join('') : ''}</span>
        </a>`;
      }).join('')}
    </div>
    <p class="muted small">${inMonth.length} Einheiten · ${mins} min (mit Dauer) · <span class="legend">${Object.keys(CATS).filter((c) => !CATS[c].custom).map((c) => `<i class="cat-${c}"></i>${esc(CATS[c].label)}`).join(' ')} <i class="plan"></i>geplant</span></p>
  </section>`;
}

// =====================================================================
// Übungs-Detail
// =====================================================================
export function renderExercise(el, exId) {
  root = el;
  const x = exerciseIndex().find((e) => e.exId === exId);
  if (!x) { el.innerHTML = '<section class="card">Übung nicht gefunden. <a href="#/training/statistik">Zur Statistik</a></section>'; return; }
  const hist = exerciseHistory(exId);
  const pb = personalBests(hist);
  const labels = hist.map((h) => h.date);
  const has = (k) => hist.some((h) => h[k] != null);
  const sg = suggestionFor(exId);
  const t = x.target;

  el.innerHTML = `
  <section class="card">
    <a class="small muted" href="#/training/statistik">‹ Statistik</a>
    <h2>${esc(x.name)}</h2>
    <p class="muted small">${x.tpls.length ? `In: ${esc(x.tpls.join(', '))}` : 'In keiner Vorlage mehr'}${t ? ` · Ziel ${t.sets} × ${t.min === t.max ? t.max : `${t.min}–${t.max}`}${t.unit === 's' ? ' s' : ''}${t.side ? '/Seite' : ''}` : ''}${x.rest ? ` · Pause ${x.rest} s` : ''}</p>
    <div id="exImg"></div>
    ${x.desc ? `<p class="ex-desc">${esc(x.desc)}</p>` : '<p class="muted small">Noch keine Beschreibung – unter Vorlagen ergänzen.</p>'}
  </section>

  <section class="card">
    <h3>Bestleistungen</h3>
    <div class="kpis">
      <div><b>${pb.maxWeight ? `${fmtNum(pb.maxWeight.v)}` : '–'}</b><span>kg max${pb.maxWeight ? ` (${pb.maxWeight.reps ?? '?'} Wdh., ${esc(fmtDate(pb.maxWeight.date))})` : ''}</span></div>
      <div><b>${pb.maxReps ? pb.maxReps.v : pb.maxSecs ? pb.maxSecs.v : '–'}</b><span>${pb.maxReps ? `Wdh. max (${esc(fmtDate(pb.maxReps.date))})` : pb.maxSecs ? `s max (${esc(fmtDate(pb.maxSecs.date))})` : 'Wdh./s max'}</span></div>
      <div><b>${pb.maxVolume ? f0(pb.maxVolume.v) : '–'}</b><span>kg Volumen max${pb.maxVolume ? ` (${esc(fmtDate(pb.maxVolume.date))})` : ''}</span></div>
    </div>
    <p class="muted tiny">Aus ${pb.n} Einheiten. Bestleistungen sind deine eigenen Einträge – kein Hinweis, dass mehr Belastung sinnvoll ist.</p>
  </section>

  ${sg ? `<section class="card accent"><b>💡 Steigerungsvorschlag:</b> ${esc(sg.text)}<p class="muted small">Nur ein Vorschlag – er wird nicht automatisch übernommen. Annehmen oder ablehnen in der Trainings-Übersicht.</p></section>` : ''}

  ${has('topWeight') ? `<section class="card"><h3>Höchstes Gewicht je Einheit (kg)</h3><div class="chart">${lineChart({ labels, values: hist.map((h) => h.topWeight), fmt: (v) => fmtNum(v, 1) })}</div></section>` : ''}
  ${has('volume') ? `<section class="card"><h3>Volumen je Einheit (kg)</h3><div class="chart">${lineChart({ labels, values: hist.map((h) => h.volume), color: 'var(--blue)' })}</div></section>` : ''}
  ${has('bestReps') ? `<section class="card"><h3>Beste Wiederholungen je Einheit</h3><div class="chart">${lineChart({ labels, values: hist.map((h) => h.bestReps), color: 'var(--green)' })}</div></section>` : ''}
  ${has('bestSecs') ? `<section class="card"><h3>Längste Zeit je Einheit (s)</h3><div class="chart">${lineChart({ labels, values: hist.map((h) => h.bestSecs), color: 'var(--green)' })}</div></section>` : ''}

  <section class="card">
    <h3>Verlauf (${hist.length})</h3>
    ${hist.length ? `<ul class="notes">${[...hist].reverse().map((h) => `<li><a href="#/training/${h.sessionId}"><b>${esc(fmtDate(h.date))}</b> ${esc(entrySummary(h.entry))}${h.volume != null ? ` <span class="muted">· ${f0(h.volume)} kg Volumen</span>` : ''}</a></li>`).join('')}</ul>` : '<p class="muted small">Noch nicht gemacht.</p>'}
  </section>`;

  if (x.photoId != null) {
    getPhoto(x.photoId).then((p) => {
      const box = $('#exImg', el);
      if (!p?.blob || !box) return;
      const img = document.createElement('img');
      img.className = 'ex-img';
      img.alt = `Bild zu ${x.name}`;
      img.src = URL.createObjectURL(p.blob);
      box.append(img);
    });
  }
}

