// Zentrale Daten im Speicher + Schreiben nach IndexedDB.
// Die Datenmengen sind klein (ein Eintrag pro Tag), daher wird beim Start alles geladen.

import * as db from './db.js';
import { DEFAULT_TEMPLATES, DEFAULT_PHASES, DEFAULT_PROFILE } from './logic.js';
import { isoDate } from './utils.js';

export const S = {
  days: {},          // { 'YYYY-MM-DD': day }
  sessions: [],      // Trainingseinheiten
  templates: [],     // Vorlagen
  weeks: {},         // { 'YYYY-MM-DD' (Montag): { week, weight, date } }
  progressions: [],  // Steigerungsvorschläge (angenommen / abgelehnt)
  meals: [],         // Mahlzeiten (ohne Bild-Blob; das Foto liegt im Store "photos")
  physio: [],        // Physio-Termine, Rückmeldungen und Freigaben laut Physio
  meta: {},          // phases, profile, lastBackup ...
};

export async function loadAll() {
  const [days, sessions, templates, weeks, progs, meta, meals, physio] = await Promise.all(
    ['days', 'sessions', 'templates', 'weeks', 'progressions', 'meta', 'meals', 'physio'].map(db.getAll),
  );
  S.meals = meals;
  S.physio = physio;
  S.days = Object.fromEntries(days.map((d) => [d.date, d]));
  S.sessions = sessions;
  S.weeks = Object.fromEntries(weeks.map((w) => [w.week, w]));
  S.progressions = progs;
  S.meta = Object.fromEntries(meta.map((m) => [m.key, m.value]));

  if (!templates.length) {
    S.templates = structuredClone(DEFAULT_TEMPLATES);
    for (const t of S.templates) await db.put('templates', t);
  } else {
    S.templates = templates.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }
  if (!S.meta.phases) await setMeta('phases', initialPhases());
  if (S.meta.profile == null) await setMeta('profile', DEFAULT_PROFILE);

  // Einmalig: alte Essensfotos aus dem Wochen-Check zu Mahlzeiten machen
  if (!S.meta.photosMigrated) {
    const used = new Set(S.meals.map((m) => m.photoId));
    for (const p of await db.getAll('photos')) {
      if (!used.has(p.id)) await saveMeal({ date: p.date, type: 'Mahlzeit', photoId: p.id, desc: '' });
    }
    await setMeta('photosMigrated', true);
  }

  // Einmalig: Makro-Zielbereiche (vom Nutzer festgelegt) setzen – änderbar unter Essen → Tagesziele
  if (!S.meta.nutritionRanges) {
    await setMeta('nutritionTargets', { ...(S.meta.nutritionTargets || {}), protein: 90, carbs: 325, fat: 90 });
    await setMeta('nutritionRanges', { protein: [85, 95], carbs: [300, 350], fat: [80, 100] });
  }
}

// ---------- Mahlzeiten ----------
export async function saveMeal(m) {
  const id = await db.put('meals', m);
  const saved = { ...m, id };
  S.meals = S.meals.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deleteMeal(meal) {
  await db.del('meals', meal.id);
  if (meal.photoId != null) await db.del('photos', meal.photoId);
  S.meals = S.meals.filter((x) => x.id !== meal.id);
}
export const getPhoto = (id) => db.get('photos', id);

// ---------- Physio ----------
export async function savePhysio(p) {
  const id = await db.put('physio', p);
  const saved = { ...p, id };
  S.physio = S.physio.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deletePhysio(id) {
  await db.del('physio', id);
  S.physio = S.physio.filter((x) => x.id !== id);
}
export const getMeal = (id) => db.get('meals', id);

export function initialPhases(today = isoDate()) {
  return {
    current: 1,
    phases: structuredClone(DEFAULT_PHASES).map((p) => ({ ...p, physioOk: false, startedAt: p.id === 1 ? today : null })),
  };
}

export async function setMeta(key, value) {
  S.meta[key] = value;
  await db.put('meta', { key, value });
}

// ---------- Tage ----------
function cleanDay(d) {
  const out = { date: d.date };
  for (const [k, v] of Object.entries(d)) {
    if (k === 'date' || v == null || v === '') continue;
    if (Array.isArray(v) && !v.length) continue;
    if (k === 'alarms') {
      const on = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
      if (Object.keys(on).length) out.alarms = on;
      continue;
    }
    out[k] = v;
  }
  return out;
}

export async function saveDay(day) {
  const clean = cleanDay(day);
  if (Object.keys(clean).length === 1) {
    delete S.days[day.date];
    await db.del('days', day.date);
  } else {
    S.days[day.date] = clean;
    await db.put('days', clean);
  }
  return S.days[day.date];
}

// ---------- Trainings ----------
export async function saveSession(s) {
  const id = await db.put('sessions', s);
  const saved = { ...s, id };
  S.sessions = S.sessions.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deleteSession(id) {
  await db.del('sessions', id);
  S.sessions = S.sessions.filter((x) => x.id !== id);
}

export async function saveTemplates(list) {
  await db.clear('templates');
  list.forEach((t, i) => { t.order = i + 1; });
  for (const t of list) await db.put('templates', t);
  S.templates = structuredClone(list);
}

// ---------- Woche / Fotos / Steigerungen ----------
export async function saveWeek(w) {
  if (w.weight == null) {
    delete S.weeks[w.week];
    await db.del('weeks', w.week);
  } else {
    S.weeks[w.week] = w;
    await db.put('weeks', w);
  }
}

export const getPhotos = () => db.getAll('photos');
export const addPhoto = (p) => db.put('photos', p);
export const deletePhoto = (id) => db.del('photos', id);

export async function addProgression(p) {
  const id = await db.put('progressions', p);
  S.progressions.push({ ...p, id });
}

// ---------- Komplett ersetzen (Import) ----------
export async function replaceAll(data) {
  for (const s of db.STORES) await db.clear(s);
  for (const d of data.days || []) await db.put('days', d);
  for (const s of data.sessions || []) await db.put('sessions', s);
  for (const t of data.templates || []) await db.put('templates', t);
  for (const w of data.weeks || []) await db.put('weeks', w);
  for (const p of data.progressions || []) await db.put('progressions', p);
  for (const p of data.photos || []) await db.put('photos', p);
  for (const m of data.meals || []) await db.put('meals', m);
  for (const p of data.physio || []) await db.put('physio', p);
  for (const [key, value] of Object.entries(data.meta || {})) await db.put('meta', { key, value });
  await loadAll();
}
