// Trainings-Auswertung: letzte Werte, Zusammenfassungen, Steigerungsvorschläge.

import { S } from './store.js';
import { ampel, PROGRESSION_TEXT } from './logic.js';
import { fmtNum, isoDate, weekStart } from './utils.js';

/** Einheiten, neueste zuerst */
export function sessionsDesc() {
  return [...S.sessions].sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
}

export function lastEntry(exId, excludeId) {
  for (const s of sessionsDesc()) {
    if (s.id === excludeId) continue;
    const e = s.exercises?.find((x) => x.exId === exId);
    if (e?.sets?.length) return { session: s, entry: e };
  }
  return null;
}

export const valueKey = (target) => (target?.unit === 's' ? 'secs' : 'reps');

export function targetText(t) {
  if (!t) return '';
  const range = t.min === t.max ? `${t.max}` : `${t.min}–${t.max}`;
  return `${t.sets} × ${range}${t.unit === 's' ? ' s' : ''}${t.side ? '/Seite' : ''}`;
}

export function entrySummary(e) {
  const key = valueKey(e.target);
  const vals = e.sets.map((s) => s[key] ?? '?').join('/');
  const weights = [...new Set(e.sets.map((s) => s.weight).filter((w) => w != null))];
  const w = weights.length ? ` @ ${weights.map((x) => fmtNum(x)).join('/')} kg` : '';
  const pains = e.sets.map((s) => s.pain).filter((p) => p != null);
  const p = pains.length ? ` · Knie max ${Math.max(...pains)}` : '';
  return `${e.sets.length}× ${vals}${e.target?.unit === 's' ? ' s' : ''}${e.target?.side ? '/Seite' : ''}${w}${p}`;
}

export function cardioSummary(s) {
  const c = s.cardio || {};
  const parts = [];
  if (c.minutes != null) parts.push(`${c.minutes} min`);
  if (c.mode) parts.push(c.mode === 'intervalle' ? `Intervalle${c.intervals ? ` (${c.intervals})` : ''}` : 'locker');
  if (c.avgHr != null) parts.push(`Ø Puls ${c.avgHr}`);
  if (c.pain != null) parts.push(`Knie ${c.pain}`);
  return parts.join(' · ');
}

/** Alle Sätze am oberen Ende der Wiederholungen/Sekunden und Knie-Schmerz in der Übung höchstens 2 */
export function hitTop(entry) {
  const t = entry.target;
  if (!t || t.max == null) return false;
  const key = valueKey(t);
  const sets = entry.sets.filter((s) => s[key] != null);
  if (sets.length < (t.sets || 1)) return false;
  return sets.every((s) => s[key] >= t.max && (s.pain == null || s.pain <= 2));
}

/**
 * Steigerungsvorschlag: 2 Einheiten hintereinander oben angekommen, Ampel an beiden Tagen grün,
 * höchstens ein Vorschlag pro Übung und Woche, nur Einheiten nach der letzten Steigerung zählen.
 */
export function suggestionFor(exId, today = isoDate()) {
  const progs = S.progressions.filter((p) => p.exId === exId);
  const wk = weekStart(today);
  if (progs.some((p) => weekStart(p.date) === wk)) return null;
  const lastProg = progs.reduce((m, p) => (!m || p.date > m ? p.date : m), null);

  const hist = [];
  for (const s of sessionsDesc()) {
    if (lastProg && s.date <= lastProg) break;
    const e = s.exercises?.find((x) => x.exId === exId);
    if (e?.sets?.length) {
      hist.push({ s, e });
      if (hist.length === 2) break;
    }
  }
  if (hist.length < 2) return null;
  const ok = hist.every(({ s, e }) => hitTop(e) && ampel(S.days[s.date]).color === 'green');
  if (!ok) return null;
  return { exId, name: hist[0].e.name, text: PROGRESSION_TEXT, dates: hist.map((h) => h.s.date).reverse() };
}

export function allSuggestions(today = isoDate()) {
  const seen = new Set();
  const out = [];
  for (const t of S.templates) {
    for (const ex of t.exercises || []) {
      if (seen.has(ex.id)) continue;
      seen.add(ex.id);
      const sg = suggestionFor(ex.id, today);
      if (sg) out.push(sg);
    }
  }
  return out;
}
