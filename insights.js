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
// Jede Aussage: { tone: 'good'|'warn'|'info', icon, title, text, basis }
export function insights(days, sessions, today) {
  const out = [];
  const win = (key, a, b) => mean(valuesIn(days, addDays(today, -a), addDays(today, -b), key));

  // Ruhepuls: letzte 7 Tage vs. die 4 Wochen davor
  {
    const cur = win('rhr', 6, 0); const prev = win('rhr', 34, 7);
    if (cur.n >= 4 && prev.n >= 10) {
      const dlt = cur.avg - prev.avg;
      const basis = `Ø ${fmtNum(cur.avg, 1)} bpm (letzte 7 Tage, ${cur.n} Werte) vs. Ø ${fmtNum(prev.avg, 1)} bpm (4 Wochen davor, ${prev.n} Werte)`;
      if (Math.abs(dlt) >= 2) {
        out.push({
          tone: dlt > 0 ? 'warn' : 'good', icon: '❤️', title: `Ruhepuls ${dlt > 0 ? 'gestiegen' : 'gesunken'} (${dlt > 0 ? '+' : '−'}${fmtNum(Math.abs(dlt), 1)} bpm)`,
          text: dlt > 0 ? 'Ein höherer Ruhepuls kann auf Belastung, wenig Schlaf, Stress oder einen Infekt hindeuten.' : 'Ein sinkender Ruhepuls passt oft zu guter Erholung und Fitness.', basis,
        });
      } else out.push({ tone: 'info', icon: '❤️', title: 'Ruhepuls stabil', text: 'Keine nennenswerte Veränderung (weniger als 2 bpm).', basis });
    }
  }
  // HRV
  {
    const cur = win('hrv', 6, 0); const prev = win('hrv', 34, 7);
    if (cur.n >= 4 && prev.n >= 10) {
      const pct = (cur.avg / prev.avg - 1) * 100;
      const basis = `Ø ${fmtNum(cur.avg, 0)} ms (letzte 7 Tage, ${cur.n} Werte) vs. Ø ${fmtNum(prev.avg, 0)} ms (4 Wochen davor, ${prev.n} Werte)`;
      if (Math.abs(pct) >= 8) {
        out.push({
          tone: pct < 0 ? 'warn' : 'good', icon: '〰️', title: `HRV ${pct < 0 ? 'gesunken' : 'gestiegen'} (${pct > 0 ? '+' : '−'}${fmtNum(Math.abs(pct), 0)} %)`,
          text: pct < 0 ? 'Eine niedrigere HRV zeigt oft, dass der Körper gerade mehr mit Erholung beschäftigt ist.' : 'Eine höhere HRV spricht meist für gute Erholung.', basis,
        });
      } else out.push({ tone: 'info', icon: '〰️', title: 'HRV stabil', text: 'Veränderung unter 8 %.', basis });
    }
  }
  // Schlaf
  {
    const cur = win('sleepMin', 6, 0); const prev = win('sleepMin', 34, 7);
    if (cur.n >= 4 && prev.n >= 10) {
      const dlt = cur.avg - prev.avg;
      if (Math.abs(dlt) >= 20) {
        out.push({
          tone: dlt < 0 ? 'warn' : 'good', icon: '🌙', title: `Schlaf ${dlt < 0 ? 'kürzer' : 'länger'} (${dlt > 0 ? '+' : '−'}${Math.round(Math.abs(dlt))} min pro Nacht)`,
          text: dlt < 0 ? 'Weniger Schlaf bremst die Regeneration – gerade in der Reha.' : 'Mehr Schlaf unterstützt Regeneration und Gewebeheilung.',
          basis: `Ø ${fmtMin(Math.round(cur.avg))} (letzte 7 Nächte, n=${cur.n}) vs. Ø ${fmtMin(Math.round(prev.avg))} (4 Wochen davor, n=${prev.n})`,
        });
      }
    }
    const short = valuesIn(days, addDays(today, -6), today, 'sleepMin').filter((v) => v < 360).length;
    if (short >= 2) out.push({ tone: 'warn', icon: '🌙', title: `${short} Nächte unter 6 h`, text: 'In den letzten 7 Tagen.', basis: `${valuesIn(days, addDays(today, -6), today, 'sleepMin').length} erfasste Nächte` });
  }
  // Trainingskonstanz: letzte 4 abgeschlossene Wochen
  {
    const thisWeek = weekStart(today);
    const weeks = [1, 2, 3, 4].map((i) => addDays(thisWeek, -7 * i));
    const anyData = sessions.some((s) => s.date >= weeks[3] && s.date < thisWeek);
    if (anyData) {
      const counts = weeks.map((w) => sessions.filter((s) => s.date >= w && s.date <= addDays(w, 6)).length);
      const hit = counts.filter((c) => c >= GOALS.trainingsPerWeek).length;
      out.push({
        tone: hit >= 3 ? 'good' : hit >= 2 ? 'info' : 'warn', icon: '📅', title: `Trainingskonstanz: ${hit} von 4 Wochen mit ≥ ${GOALS.trainingsPerWeek} Einheiten`,
        text: hit >= 3 ? 'Sehr konstant – genau das bringt dich zurück.' : 'Regelmäßigkeit zählt mehr als einzelne harte Einheiten.',
        basis: `Einheiten pro Woche (älteste zuerst): ${[...counts].reverse().join(' · ')}`,
      });
    }
  }
  // Knie: letzte 14 Tage vs. 14 davor
  {
    const cur = win('pain', 13, 0); const prev = win('pain', 27, 14);
    if (cur.n >= 5 && prev.n >= 5) {
      const dlt = cur.avg - prev.avg;
      const basis = `Ø ${fmtNum(cur.avg, 1)} (letzte 14 Tage, n=${cur.n}) vs. Ø ${fmtNum(prev.avg, 1)} (14 Tage davor, n=${prev.n})`;
      if (Math.abs(dlt) >= 1) out.push({ tone: dlt > 0 ? 'warn' : 'good', icon: '🦵', title: `Knie-Schmerz ${dlt > 0 ? 'höher' : 'niedriger'} (${dlt > 0 ? '+' : '−'}${fmtNum(Math.abs(dlt), 1)})`, text: dlt > 0 ? 'Belastung prüfen und mit der Physiotherapeutin besprechen.' : 'Das Knie reagiert ruhiger als zuvor.', basis });
      else out.push({ tone: 'info', icon: '🦵', title: 'Knie-Schmerz unverändert', text: 'Veränderung unter 1 Punkt.', basis });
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
      out.push({
        tone: 'info', icon: '🔗', title: Math.abs(dlt) >= 0.5 ? `Nach ≥ 7 h Schlaf fühlst du dich ${dlt > 0 ? 'besser' : 'schlechter'}` : 'Schlaf und Befinden: kein deutlicher Unterschied',
        text: `Befinden Ø ${fmtNum(a, 1)} nach ≥ 7 h vs. Ø ${fmtNum(b, 1)} nach < 7 h (Skala 1–5). Ein Zusammenhang, kein Beweis für eine Ursache.`,
        basis: `${pairs.length} Tage mit Schlaf und Befinden (${long.length} × ≥ 7 h, ${shortS.length} × < 7 h)`,
      });
    }
  }
  // Tagesform-Trend
  {
    const sc = (a, b) => mean(dateRange(addDays(today, -a), addDays(today, -b)).map((d) => formScore(days, d).score));
    const cur = sc(6, 0); const prev = sc(13, 7);
    if (cur.n >= 4 && prev.n >= 4 && Math.abs(cur.avg - prev.avg) >= 8) {
      const up = cur.avg > prev.avg;
      out.push({ tone: up ? 'good' : 'warn', icon: '⚡', title: `Tagesform ${up ? 'besser' : 'schlechter'} als letzte Woche`, text: `Ø ${fmtNum(cur.avg, 0)} statt ${fmtNum(prev.avg, 0)}.`, basis: `${cur.n} bzw. ${prev.n} Tage mit Score` });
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
