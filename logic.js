// Fachlogik: Knie-Ampel, Warnzeichen, Erholungs-Hinweise, Vorlagen und Phasen.
// Alles hier sind Vorschläge, keine medizinischen Freigaben.

import { addDays, daysBetween } from './utils.js';

// ---------- Ausgangswerte & Schwellen ----------
export const BASELINE = { rhr: 53, hrv: 70, sleepScore: 75, stress: 38, sleepMin: 410 }; // 4-Wochen-Schnitt Nov. 2026
// Tagesziele für die Fortschrittsringe auf „Heute“ (anpassbar). Eiweiß: eigenes Ziel unter „Essen“ hat Vorrang.
export const GOALS = { trainingsPerWeek: 3, sleepH: 8, proteinPerKg: 1.6 };
export const THRESH = {
  sleepMin: 360,   // < 6 h
  hrvLow: 57,      // ms
  rhrHigh: 67,     // bpm
  lookback: 3,     // Tage, die für "mehrere Nächte/Tage" angeschaut werden
  minHits: 2,      // davon mindestens so viele auffällig
  redDays: 7,      // Rot länger als 7 Tage → Physio
};

export const PROGRESSION_TEXT = '+2,5–5 kg oder schwierigere Variante';

// ---------- Tages-Check ----------
// Bestehende Werte (vorne/aussen/innen) bleiben gültig – neue sind nur ergänzt
export const LOCATIONS = [
  { v: 'vorne', label: 'Vorne' },
  { v: 'aussen', label: 'Außen' },
  { v: 'innen', label: 'Innen' },
  { v: 'oben', label: 'Über der Kniescheibe' },
  { v: 'unten', label: 'Unter der Kniescheibe (Sehne)' },
  { v: 'hinten', label: 'Kniekehle' },
  { v: 'tief', label: 'Im Gelenk / diffus' },
];

// ---------- Reha-Tagebuch (alles optional) ----------
export const PAIN_WHEN = ['Treppe runter', 'Treppe hoch', 'Hocke / Kniebeuge', 'Langes Sitzen', 'Gehen', 'Laufen', 'Springen', 'Drehen / Richtungswechsel', 'In Ruhe / nachts'];
export const MOBILITY = [
  { v: 'free', label: 'Frei' },
  { v: 'slight', label: 'Leicht eingeschränkt' },
  { v: 'limited', label: 'Deutlich eingeschränkt' },
];
export const mobilityLabel = (v) => MOBILITY.find((m) => m.v === v)?.label ?? '';
export const CAPACITY = ['Sehr gering', 'Gering', 'Mittel', 'Gut', 'Voll']; // Belastbarkeit 1–5 (subjektiv)
export const PHYSIO_TYPES = ['Termin', 'Telefonat / Nachricht', 'Test / Messung'];

export const ACTIVITIES = ['Kraft A', 'Kraft B', 'Indoorbike', 'Gehen', 'Klettern', 'Fußball', 'Schule lang', 'Viel gestanden'];

/** Morgen-Check: bezieht sich auf den Vortag (Knie heute Morgen vs. gestern Abend) */
export const MORNING = [
  { v: 'free', label: 'Schmerzfrei' },
  { v: 'better', label: 'Besser' },
  { v: 'same', label: 'Gleich' },
  { v: 'worse', label: 'Etwas schlechter' },
  { v: 'muchWorse', label: 'Deutlich schlechter' },
];
export const morningLabel = (v) => MORNING.find((m) => m.v === v)?.label ?? '';

export const ALARMS = [
  { k: 'patellaOut', label: 'Kniescheibe ist rausgesprungen' },
  { k: 'givingWay', label: 'Knie ist weggeknickt' },
  { k: 'bigSwelling', label: 'Starke Schwellung' },
  { k: 'locking', label: 'Blockade (Knie lässt sich nicht ganz strecken/beugen)' },
];
export const alarmsOf = (day) => ALARMS.filter((a) => day?.alarms?.[a.k]);

// ---------- Knie-Ampel ----------
export const AMPEL_LABEL = { green: 'Grün', yellow: 'Gelb', red: 'Rot' };
export const ADVICE = {
  green: 'Wie geplant trainieren, Steigerung nach Plan möglich',
  yellow: 'Stufe halten, Übung leichter',
  red: 'Eine Stufe zurück, 1–2 Tage nur Rad und Gehen',
};

/**
 * Ampel eines Tages. Der Morgen-Check (day.morning) wird am Folgetag eingetragen.
 * Fehlt er, ist Grün/Gelb nur vorläufig. Ohne Schmerzwert und ohne Morgen-Check: keine Ampel.
 */
export function ampel(day) {
  if (!day) return { color: null, reasons: [] };
  const p = day.pain;
  const m = day.morning;

  const red = [];
  if (p != null && p >= 5) red.push(`Schmerz ${p}`);
  if (day.swelling === true) red.push('Schwellung');
  if (day.limp === true) red.push('Hinken');
  if (m === 'muchWorse') red.push('morgens deutlich schlechter');
  if (alarmsOf(day).length) red.push('Warnzeichen');
  if (red.length) return { color: 'red', provisional: false, reasons: red };

  if (p == null && !m) return { color: null, reasons: [] };

  const yellow = [];
  if (p != null && p >= 3) yellow.push(`Schmerz ${p}`);
  if (m === 'worse') yellow.push('morgens etwas schlechter');
  if ((m === 'better' || m === 'same') && (p == null || p > 0)) yellow.push('morgens noch spürbar');
  if (yellow.length) return { color: 'yellow', provisional: !m, reasons: yellow };

  const green = [];
  if (p != null) green.push(`Schmerz ${p}`);
  if (m) green.push(m === 'free' ? 'morgens weg' : 'morgens schmerzfrei');
  return { color: 'green', provisional: !m, reasons: green };
}

/** Zusammenhängende rote Phase bis heute (Tage ohne Eintrag werden übersprungen, max. 3 am Stück). */
export function redStreak(days, today) {
  let first = null;
  let last = null;
  let gap = 0;
  for (let d = today, i = 0; i < 60; i++, d = addDays(d, -1)) {
    const a = ampel(days[d]);
    if (!a.color) {
      if (++gap > 3) break;
      continue;
    }
    gap = 0;
    if (a.color !== 'red') break;
    if (!last) last = d;
    first = d;
  }
  if (!first) return { span: 0 };
  return { span: daysBetween(first, last) + 1, from: first, to: last };
}

/** Hinweis "heute leichter trainieren" aus Schlaf, HRV und Ruhepuls der letzten Tage. */
export function loadHints(days, today) {
  const hints = [];
  const recent = [];
  for (let i = 0; i < THRESH.lookback; i++) recent.push(days[addDays(today, -i)]);
  const shortNights = recent.filter((d) => d?.sleepMin != null && d.sleepMin < THRESH.sleepMin).length;
  if (shortNights >= THRESH.minHits) {
    hints.push(`${shortNights} der letzten ${THRESH.lookback} Nächte unter 6 h Schlaf`);
  }
  const strained = recent.filter((d) => d?.hrv != null && d?.rhr != null && d.hrv < THRESH.hrvLow && d.rhr > THRESH.rhrHigh).length;
  if (strained >= THRESH.minHits) {
    hints.push(`HRV an ${strained} Tagen unter ${THRESH.hrvLow} ms bei Ruhepuls über ${THRESH.rhrHigh}`);
  }
  return hints;
}

// ---------- Vorlagen ----------
const ex = (id, name, sets, min, max, unit = 'reps', side = false) => ({ id, name, sets, min, max, unit, side });

export const DEFAULT_TEMPLATES = [
  {
    id: 'kraft-a', name: 'Kraft A', kind: 'strength', order: 1,
    exercises: [
      ex('wandsitzen', 'Wandsitzen', 4, 30, 45, 's'),
      ex('split-squat', 'Split Squat', 3, 8, 10, 'reps', true),
      ex('step-up', 'Step-up', 3, 8, 8, 'reps', true),
      ex('wadenheben', 'Wadenheben einbeinig', 3, 12, 15, 'reps', true),
      ex('rudern-trx', 'Rudern am Schlingentrainer', 3, 8, 12),
      ex('liegestuetze', 'Liegestütze', 3, 8, 15),
      ex('seitstuetz', 'Seitstütz', 3, 20, 30, 's', true),
    ],
  },
  {
    id: 'kraft-b', name: 'Kraft B', kind: 'strength', order: 2,
    exercises: [
      ex('rdl', 'Rumänisches Kreuzheben', 3, 8, 10),
      ex('hueftheben', 'Hüftheben', 3, 10, 12),
      ex('bruecke-einbeinig', 'Einbeinige Brücke', 2, 10, 10, 'reps', true),
      ex('band-gehen', 'Seitliches Gehen mit Band', 3, 10, 10, 'reps', true),
      ex('abspreizen', 'Bein abspreizen in Seitlage', 2, 15, 15),
      ex('airex', 'Einbeinstand Airex', 3, 30, 30, 's', true),
      ex('klimmzug-band', 'Klimmzüge mit Band', 3, 5, 8),
      ex('dead-bug', 'Dead Bug', 3, 8, 8, 'reps', true),
    ],
  },
  {
    id: 'indoorbike', name: 'Indoorbike', kind: 'cardio', order: 3,
    intervals: '6 × 30 s zügig / 90 s locker',
  },
];

// ---------- Phasen ----------
const c = (id, text, auto) => ({ id, text, done: false, ...(auto ? { auto } : {}) });

export const DEFAULT_PHASES = [
  {
    id: 1, name: 'Belastbarkeit aufbauen',
    criteria: [
      c('p1-gruen', '3 Wochen überwiegend grün (mind. 15 von 21 Tagen erfasst, davon mind. 80 % grün)', 'green3w'),
      c('p1-stuhl', 'Einbeinig 10× sauber vom Stuhl aufstehen (rechts wie links, Knie bleibt über dem Fuß)'),
      c('p1-wand', 'Wandsitzen 4 × 45 s mit Knie-Schmerz höchstens 2'),
      c('p1-alltag', 'Schule, Stiegen und langes Stehen ohne Reaktion am nächsten Morgen'),
    ],
  },
  {
    id: 2, name: 'Laufen zurück',
    criteria: [
      c('p2-lauf', 'Lauf-Geh-Intervalle gesteigert bis 20–30 min lockeres Laufen am Stück, Ampel am Folgetag grün'),
      c('p2-kb', 'Einbeinige Kniebeuge kontrolliert 3 × 10 pro Seite'),
      c('p2-hupf', 'Einbeinig 20× auf der Stelle hüpfen ohne Schmerz'),
      c('p2-konstant', '2 Wochen Laufen 2–3× pro Woche ohne gelbe oder rote Reaktion'),
    ],
  },
  {
    id: 3, name: 'Athletik',
    criteria: [
      c('p3-spruenge', 'Sprünge und Landungen ein- und beidbeinig sauber (Test mit Physio)'),
      c('p3-cod', 'Richtungswechsel und Seitwärtsbewegungen schmerzfrei'),
      c('p3-sprint', 'Sprints bis ca. 90 % ohne Reaktion am Folgetag'),
      c('p3-sym', 'Kraft- und Sprungwerte rechts mind. 90 % von links (Test mit Physio)'),
    ],
  },
  {
    id: 4, name: 'Rückkehr zur Mannschaft',
    criteria: [
      c('p4-training', '2–3 Wochen volles Mannschaftstraining ohne Reaktion'),
      c('p4-zweikampf', 'Zweikämpfe, Schüsse und Flanken ohne Beschwerden'),
      c('p4-teilspiel', 'Erster Teileinsatz (z. B. 30–45 min) ohne Reaktion am Folgetag'),
    ],
  },
  {
    id: 5, name: 'Leistung',
    criteria: [
      c('p5-spiel', 'Ganze Spiele ohne Reaktion am Folgetag'),
      c('p5-praevention', 'Kraft-/Präventionsprogramm 2× pro Woche beibehalten'),
    ],
  },
];

/** Auto-Kriterium "3 Wochen überwiegend grün" */
export function green3w(days, today) {
  let recorded = 0;
  let green = 0;
  for (let i = 0; i < 21; i++) {
    const a = ampel(days[addDays(today, -i)]);
    if (!a.color) continue;
    recorded++;
    if (a.color === 'green') green++;
  }
  const share = recorded ? green / recorded : 0;
  return { met: recorded >= 15 && share >= 0.8, text: `${green} von ${recorded} erfassten Tagen grün (${Math.round(share * 100)} %)` };
}

// Absichtlich nur eine Vorlage: Der Code liegt öffentlich auf GitHub.
// Den echten Profiltext trägst du in der App unter „Mehr → Profil-Text für Claude“ ein (bleibt nur auf dem Gerät).
export const DEFAULT_PROFILE = `Alter, Größe, Gewicht (Ziel):
Sport / Position / Trainingsumfang vor der Verletzung:
Knie-Befund (MRT) und wann Beschwerden auftreten:
Betreuung (Physio, wie oft):
Heimtraining und Ausrüstung:
Ausgangswerte (Ruhepuls, HRV, Sleep Score, Stress, Schlaf):`;
