// Zentrale Daten im Speicher + Schreiben nach IndexedDB.
// Die Datenmengen sind klein (ein Eintrag pro Tag), daher wird beim Start alles geladen.

import * as db from './db.js';
import { DEFAULT_TEMPLATES, DEFAULT_PHASES, DEFAULT_PROFILE } from './logic.js';
import { isoDate } from './utils.js';
import { guard, cleanValue, ValidationError } from './validate.js';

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

  // Papierkorb: Einträge älter als 30 Tage endgültig entfernen
  await purgeTrash().catch(() => {});
}

// ---------- Mahlzeiten ----------
export async function saveMeal(m) {
  m = guard('meals', m);
  const id = await db.put('meals', m);
  const saved = { ...m, id };
  S.meals = S.meals.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deleteMeal(meal) {
  const photo = meal.photoId != null ? await db.get('photos', meal.photoId) : null;
  await toTrash('meal', meal, { photo });
  await db.del('meals', meal.id);
  if (meal.photoId != null) await db.del('photos', meal.photoId);
  S.meals = S.meals.filter((x) => x.id !== meal.id);
}
export const getPhoto = (id) => db.get('photos', id);

// ---------- Physio ----------
export async function savePhysio(p) {
  p = guard('physio', p);
  const id = await db.put('physio', p);
  const saved = { ...p, id };
  S.physio = S.physio.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deletePhysio(id) {
  const entry = S.physio.find((x) => x.id === id);
  if (entry) await toTrash('physio', entry);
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
  if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)) throw new ValidationError('Ungültiger Einstellungsname.');
  const problems = [];
  value = cleanValue(value, problems, key);
  if (problems.length || problems.forbidden) throw new ValidationError(`Einstellung nicht gespeichert: ${problems[0] || 'ungültiger Feldname'}.`);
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
  const clean = guard('days', cleanDay(day));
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
  s = guard('sessions', s);
  const id = await db.put('sessions', s);
  const saved = { ...s, id };
  S.sessions = S.sessions.filter((x) => x.id !== id).concat(saved);
  return saved;
}
export async function deleteSession(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (s) await toTrash('session', s);
  await db.del('sessions', id);
  S.sessions = S.sessions.filter((x) => x.id !== id);
}

export async function saveTemplates(list) {
  // erst alles prüfen, dann löschen und schreiben – eine ungültige Vorlage darf keine anderen kosten
  list.forEach((t, i) => { t.order = i + 1; guard('templates', t); });
  await db.clear('templates');
  for (const t of list) await db.put('templates', t);
  S.templates = structuredClone(list);
}

// ---------- Woche / Fotos / Steigerungen ----------
export async function saveWeek(w) {
  if (w.weight == null) {
    if (S.weeks[w.week]) await toTrash('week', S.weeks[w.week]);
    delete S.weeks[w.week];
    await db.del('weeks', w.week);
  } else {
    w = guard('weeks', w);
    S.weeks[w.week] = w;
    await db.put('weeks', w);
  }
}

export const getPhotos = () => db.getAll('photos');
export const addPhoto = (p) => db.put('photos', p);
export const deletePhoto = (id) => db.del('photos', id);

export async function addProgression(p) {
  p = guard('progressions', p);
  const id = await db.put('progressions', p);
  S.progressions.push({ ...p, id });
}

// ---------- Papierkorb ----------
// Gelöschte Einträge bleiben TRASH_DAYS Tage wiederherstellbar (nur auf diesem Gerät, nicht im Backup).
export const TRASH_DAYS = 30;
export const TRASH_KIND = { session: 'Training', meal: 'Mahlzeit', physio: 'Physio', week: 'Wochen-Gewicht' };

async function toTrash(kind, item, extra = {}) {
  await db.put('trash', { kind, deletedAt: new Date().toISOString(), item: structuredClone(item), ...extra });
}

export const listTrash = async () => (await db.getAll('trash'))
  .filter((t) => t.kind !== 'snapshot')
  .sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));

/** Eintrag zurückholen. Ist die alte Kennung inzwischen belegt, bekommt er eine neue. */
export async function restoreFromTrash(id) {
  const t = await db.get('trash', id);
  if (!t) return null;
  const item = structuredClone(t.item);
  if (t.kind === 'session') {
    if (S.sessions.some((x) => x.id === item.id)) delete item.id;
    await saveSession(item);
  } else if (t.kind === 'meal') {
    if (t.photo) {
      const taken = await db.get('photos', t.photo.id);
      const pid = await db.put('photos', taken ? { ...t.photo, id: undefined } : t.photo);
      item.photoId = pid;
    }
    if (S.meals.some((x) => x.id === item.id)) delete item.id;
    await saveMeal(item);
  } else if (t.kind === 'physio') {
    if (S.physio.some((x) => x.id === item.id)) delete item.id;
    await savePhysio(item);
  } else if (t.kind === 'week') {
    if (S.weeks[item.week]) throw new Error('Für diese Woche ist inzwischen ein anderes Gewicht eingetragen.');
    await saveWeek(item);
  }
  await db.del('trash', id);
  return t;
}

export const deleteFromTrash = (id) => db.del('trash', id);

export async function emptyTrash() {
  for (const t of await listTrash()) await db.del('trash', t.id);
}

/** Abgelaufene Einträge (und alte Sicherheitskopien) entfernen */
export async function purgeTrash(now = Date.now()) {
  let n = 0;
  for (const t of await db.getAll('trash')) {
    if (now - new Date(t.deletedAt).getTime() > TRASH_DAYS * 864e5) { await db.del('trash', t.id); n++; }
  }
  return n;
}

// ---------- Komplett ersetzen (Import) ----------
// Alles in einer Transaktion: scheitert ein Teil, bleibt der alte Stand vollständig erhalten.
export async function replaceAll(data) {
  await db.replaceAtomic({ ...data, meta: Object.entries(data.meta || {}).map(([key, value]) => ({ key, value })) });
  await loadAll();
}
