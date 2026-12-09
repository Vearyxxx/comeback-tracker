// Tagesform-Score, Zeitraum-Statistiken und „Performance Insights“.
// Reine Funktionen (Daten rein, Ergebnis raus) – dadurch testbar (tests.html).
// Grundsätze: Fehlende Werte zählen nie als 0. Jede Aussage nennt ihre Datengrundlage (n).
// Alles ist Orientierung, keine medizinische Bewertung.

import {
  addDays, dateRange, fmtNum, fmtMin, weekStart,
} from './utils.js';
import { BASELINE, GOALS, ampel } from './logic.js';

// ---------- Befinden (subjektiv, im Tages-Check) ----------
export const MOODS = [
  { v: 1, em: '😫', label: 'Sehr schlecht' },
  { v: 2, em: '😕', label: 'Mäßig' },
  { v: 3, em: '😐', label: 'Okay' },
  { v: 4, em: '🙂', label: 'Gut' },
  { v: 5, em: '💪', label: 'Top' },
];
export const moodLabel = (v) => MOODS.find((m) => m.v === v);

// ---------- Hilfen ----------
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** Mittelwert mit Anzahl – leere Liste ergibt { avg: null, n: 0 } */
export function mean(a) {
  const v = a.filter((x) => x != null && Number.isFinite(x));
  return { avg: v.length ? v.reduce((x, y) => x + y, 0) / v.length : null, n: v.length };
}
const valuesIn = (days, from, to, key) => dateRange(from, to).map((d) => days[d]?.[key]).filter((v) => v != null);

export const sessMinutes = (s) => (s.kind === 'cardio' ? s.cardio?.minutes : s.duration) ?? null;

/**
 * Persönliche Basis eines Werts: Median der 28 Tage vor `date` (mind. 7 Werte).
 * Sonst der feste Ausgangswert aus logic.js (BASELINE) – das wird angezeigt.
 */
export function personalBase(days, date, key, win = 28, minN = 7) {
  const vals = valuesIn(days, addDays(date, -win), addDays(date, -1), key);
  if (vals.length >= minN) return { value: median(vals), n: vals.length, source: 'personal' };
  if (BASELINE[key] != null) return { value: BASELINE[key], n: 0, source: 'fixed' };
  return null;
}
const baseText = (b, unit = '') => (b.source === 'personal'
  ? `deine Basis ${fmtNum(b.value, 0)}${unit} (Median, ${b.n} Tage)`
  : `Ausgangswert ${fmtNum(b.value, 0)}${unit} (noch zu wenig eigene Daten)`);

// ---------- Persönliche Referenz, Trend, Datenlage ----------
/** Werte eines Schlüssels im Zeitraum; 'score' = Tagesform aus formScore (keine eigene Berechnung) */
export function seriesOf(days, key, from, to) {
  return dateRange(from, to).map((date) => ({ date, v: key === 'score' ? formScore(days, date).score : days[date]?.[key] ?? null }));
}
const valsOf = (days, key, from, to) => seriesOf(days, key, from, to).map((p) => p.v).filter((v) => v != null && Number.isFinite(v));

/** Quantil (0–1) mit linearer Interpolation; leere Liste → null */
export function quantile(a, p) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
}

export const REF_MIN = 14;
/**
 * Persönlicher Normalbereich: Median und mittlere 50 % (25.–75. Perzentil) der `win` Tage VOR `today`.
 * Erst ab REF_MIN Werten. Sonst Rückfall auf personalBase (28-Tage-Median bzw. fester Ausgangswert) –
 * dann ohne Bereich und klar gekennzeichnet (source).
 */
export function personalRef(days, key, today, win = 60) {
  const v = valsOf(days, key, addDays(today, -win), addDays(today, -1));
  if (v.length >= REF_MIN) return { median: median(v), lo: quantile(v, 0.25), hi: quantile(v, 0.75), n: v.length, win, source: 'personal' };
  if (key === 'score') return v.length ? { median: median(v), lo: null, hi: null, n: v.length, win, source: 'few' } : null;
  const b = personalBase(days, today, key);
  if (!b) return v.length ? { median: median(v), lo: null, hi: null, n: v.length, win, source: 'few' } : null;
  return { median: b.value, lo: null, hi: null, n: b.n, win: 28, source: b.source === 'personal' ? 'few' : 'fixed' };
}
/** Lage eines Werts zum Normalbereich: 'below' | 'in' | 'above' | null (kein Bereich) */
export function refPosition(ref, v) {
  if (v == null || !ref || ref.lo == null) return null;
  if (v < ref.lo) return 'below';
  if (v > ref.hi) return 'above';
  return 'in';
}

/**
 * Langfristiger Trend: lineare Regression über die erfassten Tage der letzten `n` Tage.
 * perMonth = Veränderung pro 30 Tage. Verlässlich erst ab 20 Werten, die über mind. 45 Tage verteilt sind.
 */
export function trend(days, key, today, n = 90) {
  const from = addDays(today, -(n - 1));
  const pts = seriesOf(days, key, from, today).map((p, i) => [i, p.v]).filter(([, v]) => v != null);
  if (pts.length < 5) return { perMonth: null, n: pts.length, r2: null, reliable: false };
  const mx = pts.reduce((a, [x]) => a + x, 0) / pts.length;
  const my = pts.reduce((a, [, y]) => a + y, 0) / pts.length;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const slope = sxx ? sxy / sxx : 0;
  const r2 = sxx && syy ? (sxy * sxy) / (sxx * syy) : 0;
  const span = pts.at(-1)[0] - pts[0][0];
  return { perMonth: slope * 30, n: pts.length, r2, span, reliable: pts.length >= 20 && span >= 45 };
}

/** Datenlage der letzten n Tage: gut (≥ 60 %), lückenhaft (≥ 30 %), zu wenig */
export function dataQuality(days, key, today, n = 30) {
  const has = valsOf(days, key, addDays(today, -(n - 1)), today).length;
  const share = has / n;
  return { n: has, of: n, share, level: share >= 0.6 ? 'gut' : share >= 0.3 ? 'lückenhaft' : 'zu wenig' };
}

/**
 * Einflussfaktoren der Tagesform: Welche Teilwerte lagen in den letzten 7 Tagen über/unter
 * ihrem eigenen Schnitt der 28 Tage davor – und wie viele Score-Punkte macht das ungefähr aus?
 * impact ≈ Abweichung des Teilwerts × Gewicht / Summe aller Gewichte. Nur Teile mit ≥ 3 bzw. ≥ 7 Werten.
 */
export function scoreDrivers(days, today) {
  const collect = (from, to) => {
    const acc = {};
    for (const d of dateRange(from, to)) {
      for (const p of formScore(days, d).parts) (acc[p.k] ||= []).push(p.score);
    }
    return acc;
  };
  const cur = collect(addDays(today, -6), today);
  const prev = collect(addDays(today, -34), addDays(today, -7));
  const wsum = SCORE_PARTS.reduce((n, p) => n + p.w, 0);
  const out = []; const missing = [];
  for (const p of SCORE_PARTS) {
    const a = mean(cur[p.k] || []); const b = mean(prev[p.k] || []);
    if (a.n < 3 || b.n < 7) { missing.push({ k: p.k, label: p.label, n7: a.n, n28: b.n }); continue; }
    const delta = a.avg - b.avg;
    out.push({ k: p.k, label: p.label, cur: a.avg, prev: b.avg, delta, impact: (delta * p.w) / wsum, n7: a.n, n28: b.n });
  }
  out.sort((x, y) => Math.abs(y.impact) - Math.abs(x.impact));
  return { factors: out, missing };
}

// ---------- Tagesform-Score ----------
export const SCORE_PARTS = [
  { k: 'hrv', label: 'HRV', w: 20 },
  { k: 'rhr', label: 'Ruhepuls', w: 15 },
  { k: 'sleepMin', label: 'Schlafdauer', w: 15 },
  { k: 'sleepScore', label: 'Schlafqualität', w: 10 },
  { k: 'mood', label: 'Befinden', w: 15 },
  { k: 'bodyBattery', label: 'Erholung', w: 10 },
  { k: 'knee', label: 'Knie', w: 15 },
];
export const MIN_PARTS = 3;

/**
 * Tagesform 0–100 aus den vorhandenen Werten eines Tages.
 * Jeder Teil wird einzeln auf 0–100 umgerechnet; der Score ist der gewichtete Mittelwert
 * NUR der vorhandenen Teile. Unter MIN_PARTS Teilen gibt es keinen Score.
 */
export function formScore(days, date) {
  const d = days[date];
  const parts = [];
  const add = (p, value, score, basis) => parts.push({ ...p, value, score: clamp(score), basis });
  if (d) {
    for (const p of SCORE_PARTS) {
      if (p.k === 'hrv' && d.hrv != null) {
        const b = personalBase(days, date, 'hrv');
        add(p, `${d.hrv} ms`, 50 + (d.hrv / b.value - 1) * 250, `${baseText(b, ' ms')} · +20 % = 100`);
      } else if (p.k === 'rhr' && d.rhr != null) {
        const b = personalBase(days, date, 'rhr');
        add(p, `${d.rhr} bpm`, 50 - (d.rhr - b.value) * 8, `${baseText(b, ' bpm')} · je bpm darüber −8`);
      } else if (p.k === 'sleepMin' && d.sleepMin != null) {
        add(p, `${fmtMin(d.sleepMin)}`, ((d.sleepMin - 300) / (GOALS.sleepH * 60 - 300)) * 100, `5 h = 0 · ${GOALS.sleepH} h = 100`);
      } else if (p.k === 'sleepScore' && d.sleepScore != null) {
        add(p, `${d.sleepScore}`, d.sleepScore, 'Sleep Score direkt');
      } else if (p.k === 'mood' && d.mood != null) {
        const m = moodLabel(d.mood);
        add(p, `${m?.em || ''} ${m?.label || d.mood}`, (d.mood - 1) * 25, 'deine Angabe 1–5');
      } else if (p.k === 'bodyBattery' && d.bodyBattery != null) {
        add(p, `${d.bodyBattery}`, d.bodyBattery, 'Body Battery direkt');
      } else if (p.k === 'knee' && d.pain != null) {
        let s = 100 - d.pain * 10;
        const notes = [`Schmerz ${d.pain}/10`];
        if (d.swelling === true || d.limp === true) { s = Math.min(s, 30); notes.push(d.swelling ? 'Schwellung' : 'Hinken'); }
        if (d.alarms && Object.values(d.alarms).some(Boolean)) { s = 0; notes.push('Warnzeichen'); }
        add(p, notes.join(', '), s, 'Schmerz 0 = 100, je Punkt −10');
      }
    }
  }
  const missing = SCORE_PARTS.filter((p) => !parts.some((x) => x.k === p.k)).map((p) => p.label);
  if (parts.length < MIN_PARTS) return { score: null, parts, missing };
  const wsum = parts.reduce((n, p) => n + p.w, 0);
  return { score: clamp(parts.reduce((n, p) => n + p.score * p.w, 0) / wsum), parts, missing, weight: wsum };
}

export function scoreBand(s) {
  if (s == null) return { label: 'Zu wenig Daten', cls: 'none' };
  if (s >= 75) return { label: 'Gut erholt', cls: 'good' };
  if (s >= 55) return { label: 'Normal', cls: 'ok' };
  if (s >= 35) return { label: 'Etwas angeschlagen', cls: 'meh' };
  return { label: 'Erholung wichtig', cls: 'low' };
}

// ---------- Zeiträume ----------
export function periodStats(days, sessions, from, to) {
  const dates = dateRange(from, to);
  const col = (k) => mean(dates.map((d) => days[d]?.[k]));
  const sess = sessions.filter((s) => s.date >= from && s.date <= to);
  const mins = sess.map(sessMinutes).filter((v) => v != null);
  const amp = { green: 0, yellow: 0, red: 0 };
  dates.forEach((d) => { const c = ampel(days[d]).color; if (c) amp[c]++; });
  const ampN = amp.green + amp.yellow + amp.red;
  return {
    from, to,
    days: dates.length,
    entries: dates.filter((d) => days[d]).length,
    trainings: sess.length,
    minutes: mins.length ? mins.reduce((a, b) => a + b, 0) : null,
    minutesN: mins.length,
    rhr: col('rhr'),
    hrv: col('hrv'),
    sleepMin: col('sleepMin'),
    sleepScore: col('sleepScore'),
    pain: col('pain'),
    mood: col('mood'),
    score: mean(dates.map((d) => formScore(days, d).score)),
    green: ampN ? { share: amp.green / ampN, n: ampN } : { share: null, n: 0 },
  };
}

/** Letzte n Tage (bis einschließlich today) gegen die n Tage davor */
export function compareWindow(days, sessions, today, n) {
  return {
    n,
    cur: periodStats(days, sessions, addDays(today, -(n - 1)), today),
    prev: periodStats(days, sessions, addDays(today, -(2 * n - 1)), addDays(today, -n)),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Letzte `count` Kalendermonate (aktueller zuerst), Monatsende höchstens `today` */
export function monthPeriods(today, count = 6) {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - 1;
  const out = [];
  for (let i = 0; i < count; i++) {
    const end = lastDay(y, m);
    out.push({ label: `${MONTHS[m]} ${y}`, from: iso(y, m, 1), to: end < today ? end : today, partial: end > today });
    m--; if (m < 0) { m = 11; y--; }
  }
  return out;
}
export function quarterPeriods(today, count = 4) {
  let y = Number(today.slice(0, 4));
  let q = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const out = [];
  for (let i = 0; i < count; i++) {
    const end = lastDay(y, q * 3 + 2);
    out.push({ label: `Q${q + 1} ${y}`, from: iso(y, q * 3, 1), to: end < today ? end : today, partial: end > today });
    q--; if (q < 0) { q = 3; y--; }
  }
  return out;
}

/** Wochen (Montag) von `fromWeek` bis zur aktuellen Woche */
export function weekPeriods(today, count) {
  const out = [];
  let w = weekStart(today);
  for (let i = 0; i < count; i++) { out.unshift({ from: w, to: addDays(w, 6) < today ? addDays(w, 6) : today }); w = addDays(w, -7); }
  return out;
}

// ---------- Performance Insights ----------
// Jede Erkenntnis enthält:
//   title (Überschrift), change (beobachtete Veränderung), period (Vergleichszeitraum),
//   n (Anzahl Messwerte), reference (persönliche Referenz), text (Interpretation),
//   uncertainty (Hinweis auf Datenunsicherheit) – dazu tone, icon und basis (Kurzform, wie bisher).
// Formulierungen: beschreibend, „kann“/„passt oft zu“ – keine Diagnosen.

const UNITS = { rhr: ' bpm', hrv: ' ms' };
function refText(ref, key, fmt = (v) => fmtNum(v, 0)) {
  if (!ref) return 'noch keine Referenz';
  const u = UNITS[key] || '';
  if (ref.source === 'personal') return `dein Normalbereich ${fmt(ref.lo)}–${fmt(ref.hi)}${u} (mittlere 50 % deiner letzten ${ref.win} Tage, ${ref.n} Werte; Median ${fmt(ref.median)}${u})`;
  if (ref.source === 'few') return `dein Median ${fmt(ref.median)}${u} (erst ${ref.n} Werte – Normalbereich ab ${REF_MIN} Werten)`;
  return `fester Ausgangswert ${fmt(ref.median)}${u} (noch zu wenig eigene Daten)`;
}

/** Hinweise auf Datenunsicherheit – mindestens einer wird immer genannt */
function uncertaintyOf({ cur, curDays, prev, prevDays, ref, avg, extra = [] }) {
  const u = [];
  if (cur && curDays && cur.n < Math.ceil(curDays * 0.7)) u.push(`nur ${cur.n} von ${curDays} Tagen erfasst`);
  if (prev && prevDays && prev.n < Math.ceil(prevDays * 0.5)) u.push(`Vergleichszeitraum lückenhaft (${prev.n} von ${prevDays} Tagen)`);
  if (ref && ref.source !== 'personal') u.push('noch kein persönlicher Normalbereich');
  if (ref && refPosition(ref, avg) === 'in') u.push('der Durchschnitt liegt noch in deinem üblichen Schwankungsbereich');
  u.push(...extra);
  if (!u.length) u.push('ausreichend Werte; einzelne Messungen (z. B. von der Uhr) können trotzdem abweichen');
  return u.join(' · ');
}

const insight = (o) => ({ ...o, basis: o.basis || `${o.period}; ${o.n}` });

export function insights(days, sessions, today) {
  const out = [];
  const win = (key, a, b) => mean(valuesIn(days, addDays(today, -a), addDays(today, -b), key));
  const PERIOD_7_28 = 'letzte 7 Tage vs. die 4 Wochen davor';

  // Ruhepuls: letzte 7 Tage vs. die 4 Wochen davor
  {
    const cur = win('rhr', 6, 0); const prev = win('rhr', 34, 7);
    if (cur.n >= 4 && prev.n >= 10) {
      const dlt = cur.avg - prev.avg;
      const ref = personalRef(days, 'rhr', today);
      const basis = `Ø ${fmtNum(cur.avg, 1)} bpm (letzte 7 Tage, ${cur.n} Werte) vs. Ø ${fmtNum(prev.avg, 1)} bpm (4 Wochen davor, ${prev.n} Werte)`;
      const common = {
        icon: '❤️', change: `Ø ${fmtNum(cur.avg, 1)} statt ${fmtNum(prev.avg, 1)} bpm (${dlt >= 0 ? '+' : '−'}${fmtNum(Math.abs(dlt), 1)})`,
        period: PERIOD_7_28, n: `${cur.n} + ${prev.n} Werte`, reference: refText(ref, 'rhr'),
        uncertainty: uncertaintyOf({ cur, curDays: 7, prev, prevDays: 28, ref, avg: cur.avg }), basis,
      };
      if (Math.abs(dlt) >= 2) {
        out.push(insight({
          ...common, tone: dlt > 0 ? 'warn' : 'good', title: `Ruhepuls ${dlt > 0 ? 'gestiegen' : 'gesunken'} (${dlt > 0 ? '+' : '−'}${fmtNum(Math.abs(dlt), 1)} bpm)`,
          text: dlt > 0 ? 'Ein höherer Ruhepuls kann mit Belastung, wenig Schlaf, Stress oder einem Infekt zusammenhängen.' : 'Ein sinkender Ruhepuls passt oft zu guter Erholung und Fitness.',
        }));
      } else out.push(insight({ ...common, tone: 'info', title: 'Ruhepuls stabil', text: 'Keine nennenswerte Veränderung (weniger als 2 bpm).' }));
    }
  }
  // HRV
  {
    const cur = win('hrv', 6, 0); const prev = win('hrv', 34, 7);
    if (cur.n >= 4 && prev.n >= 10) {
      const pct = (cur.avg / prev.avg - 1) * 100;
      const ref = personalRef(days, 'hrv', today);
      const basis = `Ø ${fmtNum(cur.avg, 0)} ms (letzte 7 Tage, ${cur.n} Werte) vs. Ø ${fmtNum(prev.avg, 0)} ms (4 Wochen davor, ${prev.n} Werte)`;
      const common = {
        icon: '〰️', change: `Ø ${fmtNum(cur.avg, 0)} statt ${fmtNum(prev.avg, 0)} ms (${pct >= 0 ? '+' : '−'}${fmtNum(Math.abs(pct), 0)} %)`,
        period: PERIOD_7_28, n: `${cur.n} + ${prev.n} Werte`, reference: refText(ref, 'hrv'),
        uncertainty: uncertaintyOf({ cur, curDays: 7, prev, prevDays: 28, ref, avg: cur.avg, extra: ['HRV schwankt von Natur aus stark von Tag zu Tag'] }), basis,
      };
      if (Math.abs(pct) >= 8) {
        out.push(insight({
          ...common, tone: pct < 0 ? 'warn' : 'good', title: `HRV ${pct < 0 ? 'gesunken' : 'gestiegen'} (${pct > 0 ? '+' : '−'}${fmtNum(Math.abs(pct), 0)} %)`,
          text: pct < 0 ? 'Eine niedrigere HRV zeigt oft, dass der Körper gerade mehr mit Erholung beschäftigt ist.' : 'Eine höhere HRV spricht meist für gute Erholung.',
        }));
      } else out.push(insight({ ...common, tone: 'info', title: 'HRV stabil', text: 'Veränderung unter 8 %.' }));
    }
  }
  // Schlaf
  {
    const cur = win('sleepMin', 6, 0); const prev = win('sleepMin', 34, 7);
    const ref = personalRef(days, 'sleepMin', today);
    const refS = refText(ref, 'sleepMin', (v) => fmtMin(Math.round(v)));
    if (cur.n >= 4 && prev.n >= 10) {
      const dlt = cur.avg - prev.avg;
      if (Math.abs(dlt) >= 20) {
        out.push(insight({
          tone: dlt < 0 ? 'warn' : 'good', icon: '🌙', title: `Schlaf ${dlt < 0 ? 'kürzer' : 'länger'} (${dlt > 0 ? '+' : '−'}${Math.round(Math.abs(dlt))} min pro Nacht)`,
          change: `Ø ${fmtMin(Math.round(cur.avg))} statt ${fmtMin(Math.round(prev.avg))} pro Nacht`,
          period: 'letzte 7 Nächte vs. die 4 Wochen davor', n: `${cur.n} + ${prev.n} Nächte`, reference: refS,
          text: dlt < 0 ? 'Weniger Schlaf kann die Regeneration bremsen – gerade in der Reha.' : 'Mehr Schlaf unterstützt Regeneration und Gewebeheilung.',
          uncertainty: uncertaintyOf({ cur, curDays: 7, prev, prevDays: 28, ref, avg: cur.avg, extra: ['Schlafdauer von Uhren ist eine Schätzung'] }),
          basis: `Ø ${fmtMin(Math.round(cur.avg))} (letzte 7 Nächte, n=${cur.n}) vs. Ø ${fmtMin(Math.round(prev.avg))} (4 Wochen davor, n=${prev.n})`,
        }));
      }
    }
    const nights = valuesIn(days, addDays(today, -6), today, 'sleepMin');
    const short = nights.filter((v) => v < 360).length;
    if (short >= 2) {
      out.push(insight({
        tone: 'warn', icon: '🌙', title: `${short} Nächte unter 6 h`, change: `${short} von ${nights.length} erfassten Nächten kürzer als 6 h`,
        period: 'letzte 7 Tage', n: `${nights.length} erfasste Nächte`, reference: `Schwelle 6 h · ${refS}`,
        text: 'Mehrere kurze Nächte hintereinander können sich auf Erholung und Belastbarkeit auswirken.',
        uncertainty: uncertaintyOf({ cur: { n: nights.length }, curDays: 7, extra: ['Schlafdauer von Uhren ist eine Schätzung'] }),
        basis: `${nights.length} erfasste Nächte`,
      }));
    }
  }
  // Trainingskonstanz: letzte 4 abgeschlossene Wochen
  {
    const thisWeek = weekStart(today);
    const weeks = [1, 2, 3, 4].map((i) => addDays(thisWeek, -7 * i));
    const anyData = sessions.some((s) => s.date >= weeks[3] && s.date < thisWeek);
    if (anyData) {
      const counts = weeks.map((w) => sessions.filter((s) => s.date >= w && s.date <= addDays(w, 6)).length);
      const hit = counts.filter((c) => c >= GOALS.trainingsPerWeek).length;
      const total = counts.reduce((a, b) => a + b, 0);
      out.push(insight({
        tone: hit >= 3 ? 'good' : hit >= 2 ? 'info' : 'warn', icon: '📅', title: `Trainingskonstanz: ${hit} von 4 Wochen mit ≥ ${GOALS.trainingsPerWeek} Einheiten`,
        change: `Einheiten pro Woche (älteste zuerst): ${[...counts].reverse().join(' · ')}`,
        period: 'die letzten 4 abgeschlossenen Wochen', n: `${total} Einheiten`, reference: `dein Ziel: ${GOALS.trainingsPerWeek} Einheiten pro Woche`,
        text: hit >= 3 ? 'Sehr konstant – genau das bringt dich zurück.' : 'Regelmäßigkeit zählt mehr als einzelne harte Einheiten.',
        uncertainty: 'Gezählt werden nur eingetragene Einheiten; nicht erfasstes Training fehlt hier.',
        basis: `Einheiten pro Woche (älteste zuerst): ${[...counts].reverse().join(' · ')}`,
      }));
    }
  }
  // Knie: letzte 14 Tage vs. 14 davor
  {
    const cur = win('pain', 13, 0); const prev = win('pain', 27, 14);
    if (cur.n >= 5 && prev.n >= 5) {
      const dlt = cur.avg - prev.avg;
      const basis = `Ø ${fmtNum(cur.avg, 1)} (letzte 14 Tage, n=${cur.n}) vs. Ø ${fmtNum(prev.avg, 1)} (14 Tage davor, n=${prev.n})`;
      const common = {
        icon: '🦵', change: `Ø ${fmtNum(cur.avg, 1)} statt ${fmtNum(prev.avg, 1)} (Skala 0–10)`,
        period: 'letzte 14 Tage vs. die 14 Tage davor', n: `${cur.n} + ${prev.n} Tage`, reference: `dein eigener Wert der 14 Tage davor (Ø ${fmtNum(prev.avg, 1)})`,
        uncertainty: uncertaintyOf({ cur, curDays: 14, prev, prevDays: 14, extra: ['Schmerz ist eine Selbsteinschätzung und hängt von der Tagesform ab'] }), basis,
      };
      if (Math.abs(dlt) >= 1) {
        out.push(insight({
          ...common, tone: dlt > 0 ? 'warn' : 'good', title: `Knie-Schmerz ${dlt > 0 ? 'höher' : 'niedriger'} (${dlt > 0 ? '+' : '−'}${fmtNum(Math.abs(dlt), 1)})`,
          text: dlt > 0 ? 'Belastung prüfen und mit der Physiotherapeutin besprechen.' : 'Das Knie reagiert ruhiger als zuvor.',
        }));
      } else out.push(insight({ ...common, tone: 'info', title: 'Knie-Schmerz unverändert', text: 'Veränderung unter 1 Punkt.' }));
    }
  }
  // Schlaf ↔ Befinden (letzte 90 Tage)
  {
    const pairs = dateRange(addDays(today, -89), today).map((d) => days[d]).filter((d) => d?.sleepMin != null && d?.mood != null);
    const long = pairs.filter((d) => d.sleepMin >= 420).map((d) => d.mood);
    const shortS = pairs.filter((d) => d.sleepMin < 420).map((d) => d.mood);
    if (pairs.length >= 10 && long.length >= 3 && shortS.length >= 3) {
      const a = mean(long).avg; const b = mean(shortS).avg;
      const dlt = a - b;
      out.push(insight({
        tone: 'info', icon: '🔗', title: Math.abs(dlt) >= 0.5 ? `Nach ≥ 7 h Schlaf fühlst du dich ${dlt > 0 ? 'besser' : 'schlechter'}` : 'Schlaf und Befinden: kein deutlicher Unterschied',
        change: `Befinden Ø ${fmtNum(a, 1)} nach ≥ 7 h vs. Ø ${fmtNum(b, 1)} nach < 7 h (Skala 1–5)`,
        period: 'letzte 90 Tage', n: `${pairs.length} Tage (${long.length} × ≥ 7 h, ${shortS.length} × < 7 h)`,
        reference: 'deine eigenen Tage mit kürzerem Schlaf',
        text: 'Ein Zusammenhang, kein Beweis für eine Ursache – andere Dinge (Stress, Training) können beides beeinflussen.',
        uncertainty: uncertaintyOf({ extra: [...(long.length < 8 || shortS.length < 8 ? ['eine der beiden Gruppen ist klein'] : []), 'Befinden ist eine Selbsteinschätzung'] }),
        basis: `${pairs.length} Tage mit Schlaf und Befinden (${long.length} × ≥ 7 h, ${shortS.length} × < 7 h)`,
      }));
    }
  }
  // Tagesform-Trend
  {
    const sc = (a, b) => mean(dateRange(addDays(today, -a), addDays(today, -b)).map((d) => formScore(days, d).score));
    const cur = sc(6, 0); const prev = sc(13, 7);
    if (cur.n >= 4 && prev.n >= 4 && Math.abs(cur.avg - prev.avg) >= 8) {
      const up = cur.avg > prev.avg;
      const ref = personalRef(days, 'score', today);
      out.push(insight({
        tone: up ? 'good' : 'warn', icon: '⚡', title: `Tagesform ${up ? 'besser' : 'schlechter'} als letzte Woche`,
        change: `Ø ${fmtNum(cur.avg, 0)} statt ${fmtNum(prev.avg, 0)} (von 100)`, text: up ? 'Deine erfassten Werte sprechen zusammen für eine bessere Erholung.' : 'Mehrere erfasste Werte lagen zuletzt unter deinem Schnitt – Details unter „Was deine Tagesform bewegt“.',
        period: 'letzte 7 Tage vs. die Woche davor', n: `${cur.n} + ${prev.n} Tage mit Score`, reference: refText(ref, 'score'),
        uncertainty: uncertaintyOf({ cur, curDays: 7, prev, prevDays: 7, ref, avg: cur.avg, extra: ['der Score nutzt nur die an einem Tag vorhandenen Werte – Tage sind dadurch nicht ganz gleich zusammengesetzt'] }),
        basis: `${cur.n} bzw. ${prev.n} Tage mit Score`,
      }));
    }
  }
  return out;
}

/** Auffällige Einzelwerte heute (gegen deine persönliche Basis) */
export function anomalies(days, date) {
  const d = days[date];
  const out = [];
  if (!d) return out;
  if (d.rhr != null) {
    const b = personalBase(days, date, 'rhr');
    if (b && d.rhr - b.value >= 5) out.push(`Ruhepuls ${d.rhr} bpm – ${fmtNum(d.rhr - b.value, 0)} über ${b.source === 'personal' ? 'deiner Basis' : 'dem Ausgangswert'}`);
  }
  if (d.hrv != null) {
    const b = personalBase(days, date, 'hrv');
    if (b && d.hrv <= b.value * 0.8) out.push(`HRV ${d.hrv} ms – ${fmtNum((1 - d.hrv / b.value) * 100, 0)} % unter ${b.source === 'personal' ? 'deiner Basis' : 'dem Ausgangswert'}`);
  }
  if (d.sleepMin != null && d.sleepMin < 300) out.push(`nur ${fmtMin(d.sleepMin)} Schlaf`);
  return out;
}

/** Was fehlt noch für Insights? (für die Leer-Anzeige) */
export function dataCoverage(days, today, n = 30) {
  const dates = dateRange(addDays(today, -(n - 1)), today);
  const has = (k) => dates.filter((d) => days[d]?.[k] != null).length;
  return { n, rhr: has('rhr'), hrv: has('hrv'), sleepMin: has('sleepMin'), mood: has('mood'), pain: has('pain') };
}
