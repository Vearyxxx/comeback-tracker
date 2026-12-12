// Gesundheitsdaten importieren: Apple Health (Export aus der Health-App), Garmin Connect
// (Datenexport des Kontos, Aktivitäten-CSV, Berichts-CSV) und CSV-Text (z. B. aus einem Kurzbefehl).
//
// Ehrlich zu den Grenzen: Eine Web-App kann HealthKit nicht lesen, und die Garmin-Schnittstellen
// (Health/Activity API) sind nur für zugelassene Firmen mit eigenem Server freigegeben. Deshalb gibt es
// hier keinen automatischen Hintergrund-Abgleich, sondern Import von Dateien, die du selbst exportierst.
// Alles wird lokal auf dem Gerät gelesen – nichts wird hochgeladen.
// Halbautomatisch geht es über Claude mit Garmin-Konnektor: Frage kopieren, Antwort einfügen (garminlink.js).
//
// Regeln: Leere Felder werden gefüllt. Von dir eingetragene Werte werden nie überschrieben.
// Früher importierte Werte dürfen (abschaltbar) aktualisiert werden. Jeder importierte Wert merkt
// sich seine Herkunft in day.src[feld]. Aktivitäten landen als „Aufgezeichnet“ in day.ext (mit ID,
// damit ein zweiter Import nichts doppelt anlegt) – nicht automatisch im Trainingsplan.

import { S, saveDay, setMeta } from './store.js';
import {
  $, $$, esc, isoDate, addDays, fmtDate, fmtNum, avg, toast, busy, copyText,
} from './utils.js';
import { isZip, listZip, entryStream, entryText, forEachLine } from './zip.js';
import { garminPreview } from './reports.js';
import { ask } from './common.js';
import {
  SYNC_DAYS, lastSync, suggestDays, garminPrompt, parseGarminReply,
} from './garminlink.js';

export const FIELDS = [
  { k: 'rhr', label: 'Ruhepuls', unit: 'bpm' },
  { k: 'hrv', label: 'HRV (Garmin, Nacht-Ø)', unit: 'ms' },
  { k: 'hrvSdnn', label: 'HRV SDNN (Apple)', unit: 'ms' },
  { k: 'vo2max', label: 'VO₂max', unit: '' },
  { k: 'sleepMin', label: 'Schlafdauer', unit: 'min' },
  { k: 'sleepScore', label: 'Schlafqualität (Sleep Score)', unit: '' },
  { k: 'stress', label: 'Stress', unit: '' },
  { k: 'bodyBattery', label: 'Body Battery (Höchstwert)', unit: '' },
  { k: 'steps', label: 'Schritte', unit: '' },
  { k: 'activeMin', label: 'Aktive Minuten', unit: 'min' },
];
const FK = FIELDS.map((f) => f.k);
export const SRC_LABEL = { apple: 'Apple Health', garmin: 'Garmin', csv: 'CSV' };
const r1 = (v) => Math.round(v * 10) / 10;
const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

// =====================================================================
// Apple Health: export.xml zeilenweise lesen (reine Funktionen, getestet)
// =====================================================================
const APPLE_Q = {
  HKQuantityTypeIdentifierStepCount: 'steps',
  HKQuantityTypeIdentifierAppleExerciseTime: 'act',
  HKQuantityTypeIdentifierRestingHeartRate: 'rhr',
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'hrv',
  HKQuantityTypeIdentifierVO2Max: 'vo2',
  HKCategoryTypeIdentifierSleepAnalysis: 'sleep',
};
const APPLE_WORKOUT = {
  Running: 'Laufen', Walking: 'Gehen', Cycling: 'Radfahren', Swimming: 'Schwimmen', Hiking: 'Wandern',
  TraditionalStrengthTraining: 'Krafttraining', FunctionalStrengthTraining: 'Krafttraining', CoreTraining: 'Core-Training',
  HighIntensityIntervalTraining: 'HIIT', Yoga: 'Yoga', Pilates: 'Pilates', Elliptical: 'Crosstrainer', Rowing: 'Rudern',
  Soccer: 'Fußball', Flexibility: 'Dehnen', MixedCardio: 'Cardio', StairClimbing: 'Treppensteigen', Other: 'Sonstiges',
};

function attrs(s) {
  const o = {};
  for (const m of s.matchAll(/(\w+)="([^"]*)"/g)) o[m[1]] = m[2];
  return o;
}
/** „2026-12-01 07:50:00 +0100“ → Millisekunden */
export function appleTime(s) {
  if (!s || s.length < 19) return NaN;
  const tz = s.length >= 25 ? `${s.slice(20, 23)}:${s.slice(23, 25)}` : '';
  return Date.parse(`${s.slice(0, 10)}T${s.slice(11, 19)}${tz}`);
}
const toKm = (v, u) => (v == null || Number.isNaN(v) ? null : u === 'km' ? v : u === 'm' ? v / 1000 : u === 'mi' ? v * 1.609344 : null);
const toMin = (v, u) => (v == null || Number.isNaN(v) ? null : u === 's' ? v / 60 : u === 'h' ? v * 60 : v);

export function appleAcc(from = '0000-00-00') {
  return { from, steps: {}, act: {}, rhr: {}, hrv: {}, vo2: {}, sleep: {}, workouts: [], cur: null, lines: 0 };
}

export function appleLine(acc, line) {
  acc.lines++;
  if (line.includes('<Record ')) {
    const t = line.match(/ type="([^"]+)"/)?.[1];
    const kind = APPLE_Q[t];
    if (!kind) return;
    const a = attrs(line);
    const src = a.sourceName || '?';
    if (kind === 'sleep') {
      if (!/Asleep/.test(a.value || '')) return; // „InBed“/„Awake“ zählen nicht als Schlaf
      const min = (appleTime(a.endDate) - appleTime(a.startDate)) / 60000;
      if (!(min > 0)) return;
      // Nacht dem Aufwach-Tag zuordnen: Abschnitte, die ab 15 Uhr enden, gehören zur folgenden Nacht
      let d = a.endDate.slice(0, 10);
      if (Number(a.endDate.slice(11, 13)) >= 15) d = addDays(d, 1);
      if (d < acc.from) return;
      const m = (acc.sleep[d] ||= {});
      m[src] = (m[src] || 0) + min;
      return;
    }
    const d = (a.startDate || '').slice(0, 10);
    if (!d || d < acc.from) return;
    const v = Number(a.value);
    if (!Number.isFinite(v)) return;
    if (kind === 'steps' || kind === 'act') {
      const m = (acc[kind][d] ||= {});
      m[src] = (m[src] || 0) + v; // je Quelle summieren (iPhone + Uhr zählen sonst doppelt)
    } else if (kind === 'vo2') {
      acc.vo2[d] = v;
    } else {
      (acc[kind][d] ||= []).push(v);
    }
    return;
  }
  if (line.includes('<Workout ')) {
    const a = attrs(line);
    const d = (a.startDate || '').slice(0, 10);
    const type = (a.workoutActivityType || '').replace('HKWorkoutActivityType', '');
    const w = d && d >= acc.from ? {
      id: `apple:${a.startDate}:${type}`,
      src: 'apple',
      date: d,
      time: (a.startDate || '').slice(11, 16),
      type: APPLE_WORKOUT[type] || type.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Aktivität',
      name: a.sourceName || '',
      min: toMin(Number(a.duration), a.durationUnit),
      km: a.totalDistance ? toKm(Number(a.totalDistance), a.totalDistanceUnit) : null,
      avgHr: null,
      kcal: a.totalEnergyBurned ? (a.totalEnergyBurnedUnit === 'kJ' ? Number(a.totalEnergyBurned) / 4.184 : Number(a.totalEnergyBurned)) : null,
    } : null;
    if (/\/>\s*$/.test(line)) { if (w) acc.workouts.push(w); acc.cur = null; } else acc.cur = w || 'skip';
    return;
  }
  if (acc.cur && acc.cur !== 'skip' && line.includes('<WorkoutStatistics ')) {
    const a = attrs(line);
    if (/HeartRate$/.test(a.type) && a.average) acc.cur.avgHr = Number(a.average);
    else if (/Distance/.test(a.type) && a.sum && acc.cur.km == null) acc.cur.km = toKm(Number(a.sum), a.unit);
    else if (/ActiveEnergyBurned/.test(a.type) && a.sum && acc.cur.kcal == null) acc.cur.kcal = a.unit === 'kJ' ? Number(a.sum) / 4.184 : Number(a.sum);
    return;
  }
  if (acc.cur && line.includes('</Workout>')) {
    if (acc.cur !== 'skip') acc.workouts.push(acc.cur);
    acc.cur = null;
  }
}

const maxOf = (m) => (m ? Math.max(...Object.values(m)) : null);

export function appleFinish(acc) {
  const days = {};
  const set = (d, k, v) => { if (v != null && Number.isFinite(v) && v > 0) (days[d] ||= {})[k] = v; };
  for (const [d, m] of Object.entries(acc.steps)) set(d, 'steps', Math.round(maxOf(m)));
  for (const [d, m] of Object.entries(acc.act)) set(d, 'activeMin', Math.round(maxOf(m)));
  for (const [d, l] of Object.entries(acc.rhr)) set(d, 'rhr', Math.round(avg(l)));
  for (const [d, l] of Object.entries(acc.hrv)) set(d, 'hrvSdnn', Math.round(avg(l)));
  for (const [d, v] of Object.entries(acc.vo2)) set(d, 'vo2max', r1(v));
  for (const [d, m] of Object.entries(acc.sleep)) set(d, 'sleepMin', Math.round(maxOf(m)));
  const activities = acc.workouts.map((w) => ({
    ...w,
    min: w.min != null ? Math.round(w.min) : null,
    km: w.km != null ? r1(w.km) : null,
    avgHr: w.avgHr != null ? Math.round(w.avgHr) : null,
    kcal: w.kcal != null ? Math.round(w.kcal) : null,
  }));
  return { src: 'apple', days, activities };
}

// =====================================================================
// Garmin: Datenexport des Kontos (JSON-Dateien im ZIP) – tolerant gelesen
// =====================================================================
const GARMIN_TYPE = {
  running: 'Laufen', treadmill_running: 'Laufband', trail_running: 'Trailrun', cycling: 'Radfahren', road_biking: 'Radfahren',
  indoor_cycling: 'Indoor-Rad', mountain_biking: 'Mountainbike', walking: 'Gehen', hiking: 'Wandern', strength_training: 'Krafttraining',
  lap_swimming: 'Schwimmen', open_water_swimming: 'Schwimmen', soccer: 'Fußball', yoga: 'Yoga', pilates: 'Pilates', hiit: 'HIIT',
  cardio: 'Cardio', elliptical: 'Crosstrainer', indoor_rowing: 'Rudern', rowing: 'Rudern', stair_climbing: 'Treppensteigen',
  breathwork: 'Atemübung', other: 'Sonstiges', fitness_equipment: 'Fitnessgerät', indoor_cardio: 'Cardio', stop_watch: 'Aktivität (ohne Sportart)',
};
export const garminTypeLabel = (t) => GARMIN_TYPE[t] || (t ? t.replace(/_/g, ' ') : 'Aktivität');

function calDate(v) {
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  if (v && typeof v === 'object' && typeof v.date === 'string') return v.date.slice(0, 10);
  return null;
}
const numOr = (...vals) => vals.map((v) => (v && typeof v === 'object' ? v.value : v)).find((v) => typeof v === 'number' && Number.isFinite(v));

function garminDayValues(o) {
  const out = {};
  const steps = pos(o.totalSteps);
  if (steps) out.steps = Math.round(steps);
  const rhr = pos(numOr(o.restingHeartRate, o.currentDayRestingHeartRate));
  if (rhr) out.rhr = Math.round(rhr);
  if (typeof o.moderateIntensityMinutes === 'number' || typeof o.vigorousIntensityMinutes === 'number') {
    const m = (o.moderateIntensityMinutes || 0) + (o.vigorousIntensityMinutes || 0);
    if (m > 0) out.activeMin = Math.round(m);
  }
  const stressAgg = o.allDayStress?.aggregatorList?.find?.((x) => x.type === 'TOTAL');
  const stress = numOr(stressAgg?.averageStressLevel, o.averageStressLevel);
  if (stress != null && stress >= 0) out.stress = Math.round(stress);
  const bbHigh = o.bodyBattery?.bodyBatteryStatList?.find?.((x) => x.bodyBatteryStatType === 'HIGHEST');
  const bb = pos(numOr(bbHigh?.statsValue, o.bodyBatteryHighestValue));
  if (bb) out.bodyBattery = Math.round(bb);
  const sl = ['deepSleepSeconds', 'lightSleepSeconds', 'remSleepSeconds'].map((k) => o[k]).filter((x) => typeof x === 'number');
  const sleepSec = sl.length ? sl.reduce((a, b) => a + b, 0) : pos(o.sleepTimeSeconds);
  if (sleepSec > 0) out.sleepMin = Math.round(sleepSec / 60);
  const score = pos(numOr(o.sleepScores?.overallScore, o.sleepScores?.overall, o.overallSleepScore, o.sleepScore));
  if (score && score <= 100) out.sleepScore = Math.round(score);
  const hrvMetric = Array.isArray(o.metrics) ? o.metrics.find((m) => /hrv/i.test(m?.type || '')) : null;
  const hrv = pos(numOr(o.lastNightAvg, o.hrvSummary?.lastNightAvg, hrvMetric?.value));
  if (hrv) out.hrv = Math.round(hrv);
  const vo2 = pos(numOr(o.vo2MaxPreciseValue, o.vo2MaxValue));
  if (vo2) out.vo2max = r1(vo2);
  return out;
}

function garminActivity(o) {
  let date = null;
  let time = '';
  const st = o.startTimeLocal ?? o.beginTimestamp;
  if (typeof st === 'number') { const iso = new Date(st).toISOString(); date = iso.slice(0, 10); time = iso.slice(11, 16); } // Ortszeit als UTC kodiert
  else if (typeof st === 'string') { date = st.slice(0, 10); time = st.slice(11, 16); }
  if (!date) return null;
  const dur = pos(o.duration ?? o.elapsedDuration);
  const min = dur ? (dur > 86400 ? dur / 60000 : dur / 60) : null; // Export: Millisekunden, sonst Sekunden
  let km = null;
  const dist = pos(o.distance);
  if (dist) {
    km = dist / 100000; // Export: Zentimeter
    if (min && km / (min / 60) < 0.5) km = dist / 1000; // unplausibel langsam → war in Metern
  }
  const type = typeof o.activityType === 'string' ? o.activityType : o.activityType?.typeKey || o.activityTypeDTO?.typeKey;
  return {
    id: `garmin:${o.activityId}`,
    src: 'garmin',
    date,
    time,
    type: garminTypeLabel(type),
    name: typeof o.name === 'string' ? o.name : (typeof o.activityName === 'string' ? o.activityName : ''),
    min: min ? Math.round(min) : null,
    km: km ? r1(km) : null,
    avgHr: pos(numOr(o.avgHr, o.averageHR)) ? Math.round(numOr(o.avgHr, o.averageHR)) : null,
    kcal: null, // Einheit im Export nicht eindeutig dokumentiert → lieber leer lassen
  };
}

export function garminAcc(from = '0000-00-00') {
  return { from, days: {}, activities: new Map(), files: 0 };
}

/** Eine JSON-Datei aus dem Garmin-Export auswerten (rekursiv, erkennt Tageswerte und Aktivitäten) */
export function garminJson(acc, json) {
  acc.files++;
  const walk = (x, depth) => {
    if (depth > 6 || x == null || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
    if (x.activityId != null && (x.startTimeLocal != null || x.beginTimestamp != null)) {
      const a = garminActivity(x);
      if (a && a.date >= acc.from) acc.activities.set(a.id, a);
      return;
    }
    const d = calDate(x.calendarDate);
    if (d) {
      if (d >= acc.from) Object.assign((acc.days[d] ||= {}), garminDayValues(x));
      return;
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  walk(json, 0);
}

export function garminFinish(acc) {
  return { src: 'garmin', days: acc.days, activities: [...acc.activities.values()] };
}

// =====================================================================
// Garmin Connect: Aktivitäten-CSV („Aktivitäten → CSV exportieren“)
// =====================================================================
function splitCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0];
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const isActivityCsv = (text) => /aktivitätstyp|activity type/i.test(text.split(/\r?\n/)[0] || '');

/** Zahl aus „5,02“ / „1.234“ / „1,234“ (Tausender) / „--“ */
function csvNum(s) {
  s = String(s ?? '').trim();
  if (!s || s === '--') return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  const n = Number(s.replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}
/** „00:45:12“, „45:12“ → Minuten */
function hmsMin(s) {
  const p = String(s || '').trim().split(':').map(Number);
  if (!p.length || p.some(Number.isNaN)) return null;
  if (p.length === 3) return p[0] * 60 + p[1] + p[2] / 60;
  if (p.length === 2) return p[0] + p[1] / 60;
  return null;
}

export function garminActivitiesCsv(text, from = '0000-00-00') {
  const rows = splitCsv(text);
  if (rows.length < 2) throw new Error('Keine Aktivitäten in der Datei.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const c = {
    type: col(/aktivitätstyp|activity type/),
    date: col(/^datum$|^date$/),
    title: col(/^titel$|^title$/),
    dist: col(/^distanz$|^distance$/),
    kcal: col(/^kalorien$|^calories$/),
    time: col(/^zeit$|^time$/),
    hr: col(/ø herzfrequenz|avg hr|durchschnittliche herzfrequenz|^ø hf$/),
  };
  if (c.date < 0) throw new Error('Keine Datumsspalte gefunden.');
  const out = [];
  for (const r of rows.slice(1)) {
    const dt = (r[c.date] || '').trim();
    const date = dt.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from) continue;
    const type = c.type >= 0 ? r[c.type].trim() : '';
    let km = c.dist >= 0 ? csvNum(r[c.dist]) : null;
    if (km != null && /schwimm|swim/i.test(type) && km > 50) km /= 1000; // Schwimmen in Metern
    const min = c.time >= 0 ? hmsMin(r[c.time]) : null;
    out.push({
      id: `garmin:${dt}:${type}`,
      src: 'garmin',
      date,
      time: dt.slice(11, 16),
      type: type || 'Aktivität',
      name: c.title >= 0 ? r[c.title].trim() : '',
      min: min != null ? Math.round(min) : null,
      km: km ? r1(km) : null,
      avgHr: c.hr >= 0 && csvNum(r[c.hr]) ? Math.round(csvNum(r[c.hr])) : null,
      kcal: c.kcal >= 0 && csvNum(r[c.kcal]) ? Math.round(csvNum(r[c.kcal])) : null,
    });
  }
  return { src: 'garmin', days: {}, activities: out };
}

/** Tageswerte-CSV (Garmin-Berichte, eigener Kurzbefehl …) über den bestehenden Spalten-Erkenner */
export function dailyCsv(text, from = '0000-00-00', src = 'csv') {
  const p = garminPreview(text);
  const days = {};
  for (const rec of p.records) {
    if (rec.date < from) continue;
    const { date, ...vals } = rec;
    days[date] = { ...(days[date] || {}), ...vals };
  }
  return { src, days, activities: [], columns: p.columns };
}

// =====================================================================
// Abgleich mit vorhandenen Daten (rein, getestet)
// =====================================================================
/**
 * Plant den Import: was wird gefüllt, aktualisiert (nur Werte derselben Quelle), ist gleich, oder bleibt
 * (weil du es eingetragen hast oder er aus einer anderen Quelle stammt).
 * @param days S.days  @param sessions S.sessions  @param result Import-Ergebnis  @param update importierte Werte aktualisieren?
 */
export function planImport(days, sessions, result, { update = true } = {}) {
  const per = Object.fromEntries(FK.map((k) => [k, { fill: 0, update: 0, same: 0, manual: 0, other: 0 }]));
  const changes = [];
  for (const [date, vals] of Object.entries(result.days || {})) {
    const d = days[date] || {};
    for (const k of FK) {
      const v = vals[k];
      if (v == null) continue;
      const cur = d[k];
      if (cur == null) { per[k].fill++; changes.push({ date, k, v }); } else if (cur === v) per[k].same++;
      else if (d.src?.[k] && d.src[k] !== result.src) per[k].other++; // Wert aus anderer Quelle bleibt
      else if (d.src?.[k]) { if (update) { per[k].update++; changes.push({ date, k, v }); } else per[k].same++; } else per[k].manual++;
    }
  }
  const known = new Set(Object.values(days).flatMap((d) => (d.ext || []).map((a) => a.id)));
  // Dieselbe Garmin-Aktivität hat je nach Weg (CSV, Export, Claude) andere Kennungen → auch am Startzeitpunkt erkennen
  const start = (a) => (a.src && a.time ? `${a.src}|${a.date}|${a.time}` : null);
  const starts = new Set(Object.values(days).flatMap((d) => (d.ext || []).map(start)).filter(Boolean));
  const acts = { add: [], known: 0, maybeDup: 0 };
  for (const a of result.activities || []) {
    if (known.has(a.id) || starts.has(start(a))) { acts.known++; continue; }
    if (possibleDuplicate(a, sessions)) acts.maybeDup++;
    acts.add.push(a);
  }
  const dates = Object.keys(result.days || {}).concat((result.activities || []).map((a) => a.date)).sort();
  return { per, changes, acts, from: dates[0] || null, to: dates.at(-1) || null, src: result.src };
}

/** Gibt es am selben Tag schon eine selbst eingetragene Einheit mit ähnlicher Dauer? */
export function possibleDuplicate(a, sessions) {
  return (sessions || []).some((s) => s.date === a.date && !s.extId && (() => {
    const m = s.kind === 'cardio' ? s.cardio?.minutes : s.duration;
    return m == null || a.min == null || Math.abs(m - a.min) <= 15;
  })());
}

/** Import übernehmen. Gibt { values, acts } zurück. */
export async function applyImport(plan) {
  const byDate = {};
  for (const c of plan.changes) (byDate[c.date] ||= []).push(c);
  for (const a of plan.acts.add) (byDate[a.date] ||= []);
  for (const [date, list] of Object.entries(byDate)) {
    const day = structuredClone(S.days[date] || { date });
    day.src = { ...(day.src || {}) };
    for (const c of list) { day[c.k] = c.v; day.src[c.k] = plan.src; }
    const add = plan.acts.add.filter((a) => a.date === date);
    if (add.length) day.ext = [...(day.ext || []).filter((x) => !add.some((a) => a.id === x.id)), ...add].sort((x, y) => (x.time < y.time ? -1 : 1));
    if (!Object.keys(day.src).length) delete day.src;
    await saveDay(day);
  }
  const log = [{ at: new Date().toISOString(), src: plan.src, from: plan.from, to: plan.to, values: plan.changes.length, acts: plan.acts.add.length }, ...(S.meta.imports || [])].slice(0, 20);
  await setMeta('imports', log);
  return { values: plan.changes.length, acts: plan.acts.add.length };
}

/** Alle importierten Werte und Aktivitäten entfernen (eigene Einträge bleiben) */
export async function removeImported() {
  let n = 0;
  for (const d of Object.values(S.days)) {
    if (!d.src && !d.ext) continue;
    const day = structuredClone(d);
    for (const k of Object.keys(day.src || {})) { delete day[k]; n++; }
    n += (day.ext || []).length;
    delete day.src;
    delete day.ext;
    await saveDay(day);
  }
  return n;
}

// =====================================================================
// Datei erkennen und lesen
// =====================================================================
async function readFile(file, from, progress) {
  const name = file.name.toLowerCase();
  if (await isZip(file)) {
    const entries = await listZip(file);
    const apple = entries.find((e) => /(^|[\\/])export\.xml$/i.test(e.name) && !/cda/i.test(e.name));
    if (apple) return readAppleStream(await entryStream(file, apple), apple.size, from, progress);
    const gj = entries.filter((e) => /\.json$/i.test(e.name) && /DI[_-]CONNECT/i.test(e.name) && e.size < 60e6);
    if (gj.length) {
      const acc = garminAcc(from);
      let i = 0;
      for (const e of gj) {
        progress(`Garmin-Export: Datei ${++i} von ${gj.length} …`);
        try { garminJson(acc, JSON.parse(await entryText(file, e))); } catch { /* einzelne unlesbare Datei überspringen */ }
      }
      return garminFinish(acc);
    }
    throw new Error('Im ZIP wurde weder ein Apple-Health-Export (export.xml) noch ein Garmin-Datenexport (DI_CONNECT) gefunden.');
  }
  if (name.endsWith('.xml')) return readAppleStream(file.stream(), file.size, from, progress);
  // JSON/CSV werden komplett gelesen → Größe begrenzen (Apple-XML läuft zeilenweise und braucht das nicht)
  if (file.size > 200e6) throw new Error('Die Datei ist zu groß (über 200 MB). Bitte den ZIP-Export verwenden.');
  if (name.endsWith('.json')) {
    const acc = garminAcc(from);
    garminJson(acc, JSON.parse(await file.text()));
    return garminFinish(acc);
  }
  const text = await file.text();
  return isActivityCsv(text) ? garminActivitiesCsv(text, from) : dailyCsv(text, from);
}

async function readAppleStream(stream, size, from, progress) {
  const acc = appleAcc(from);
  await forEachLine(stream, (l) => appleLine(acc, l), (b) => progress(`Apple Health wird gelesen … ${Math.round(b / 1048576)} MB${size ? ` von ${Math.round(size / 1048576)} MB` : ''}`));
  return appleFinish(acc);
}

// =====================================================================
// Seite #/import
// =====================================================================
let root;
let range = 90;
let pending = null;
let gDays = null; // Zeitraum für den Garmin-Abgleich, 0 = alles, null = Vorschlag seit dem letzten Abgleich

export function render(el) {
  root = el;
  gDays = null;
  draw();
}

function draw() {
  const log = S.meta.imports || [];
  const last = lastSync(log);
  gDays ??= suggestDays(last, isoDate());
  const nImp = Object.values(S.days).reduce((n, d) => n + Object.keys(d.src || {}).length + (d.ext || []).length, 0);
  root.innerHTML = `
  <section class="card" id="garminLink">
    <h3>Garmin über Claude abgleichen</h3>
    <p class="small">Claude holt deine Werte über den Garmin-Konnektor, du fügst die Antwort hier ein.${last ? ` Letzter Stand: <b>${esc(fmtDate(last))}</b>` : ''}</p>
    <label class="lbl">Zeitraum</label>
    <div class="seg" id="gRange">${SYNC_DAYS.map((v) => `<button class="chip ${gDays === v ? 'on' : ''}" data-r="${v}">${v} Tage</button>`).join('')}<button class="chip ${gDays === 0 ? 'on' : ''}" data-r="0">Alles</button></div>
    <p class="muted small" id="gAll" ${gDays === 0 ? '' : 'hidden'}>Einmalig für alle Garmin-Daten seit Beginn. Claude braucht dafür einige Minuten. Fehlen danach Werte, wiederhole es: Leere Felder werden ergänzt. Bei mehreren Codeblöcken jeden einzeln einfügen und übernehmen.</p>
    <p class="small gap-top"><b>1.</b> Frage kopieren und in einem neuen Claude-Chat einfügen.</p>
    <div class="row wrap"><button class="btn sm" id="gCopy">Frage kopieren</button><a class="btn ghost sm" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude öffnen</a></div>
    <p class="small gap-top"><b>2.</b> Den Codeblock aus der Antwort kopieren und hier einfügen.</p>
    <button class="btn sm" id="gPaste">Antwort einfügen</button>
    <details class="gap-top"><summary>Einfügen klappt nicht?</summary>
      <textarea id="gText" rows="4" aria-label="Antwort von Claude einfügen" placeholder="GARMIN-TAGE …"></textarea>
      <button class="btn ghost sm" id="gGo">Prüfen</button>
    </details>
    <div id="gPrev" aria-live="polite"></div>
    <p class="muted small gap-top">Von dir eingetragene Werte werden nie überschrieben. Deine Garmin-Werte laufen dabei über dein Claude-Konto; die App selbst sendet nichts.</p>
  </section>

  <section class="card">
    <h3>Gesundheitsdaten importieren</h3>    <p class="small">Datei aus <b>Apple Health</b> oder <b>Garmin Connect</b> wählen. Sie wird nur auf diesem Gerät gelesen – nichts wird hochgeladen.</p>
    <label class="lbl">Zeitraum</label>
    <div class="seg" id="range">${[[30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr'], [0, 'Alles']].map(([v, l]) => `<button class="chip ${range === v ? 'on' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
    <label class="check gap-top"><input type="checkbox" id="upd" checked> Früher importierte Werte aktualisieren</label>
    <p class="muted small">Von dir eingetragene Werte werden nie überschrieben. Leere Felder werden gefüllt.</p>
    <input type="file" id="impFile" aria-label="Export-Datei auswählen" accept=".zip,.xml,.csv,.json,application/zip,text/xml,text/csv,application/json">
    <div id="prog" class="small muted gap-top" aria-live="polite"></div>
    <div id="prev"></div>
  </section>

  <section class="card">
    <h3>CSV-Text einfügen <span class="muted small">z. B. aus einem Kurzbefehl</span></h3>
    <p class="muted small">Erste Zeile = Spaltennamen, z. B. <code>Datum;Ruhepuls;HRV;Schritte;Schlafdauer;VO2max;Aktive Minuten</code>, darunter eine Zeile pro Tag.</p>
    <textarea id="csvText" rows="4" aria-label="CSV-Text einfügen" placeholder="Datum;Ruhepuls;Schritte&#10;2026-12-08;52;8400"></textarea>
    <button class="btn ghost sm" id="csvGo">Prüfen</button>
  </section>

  <section class="card">
    <h3>So exportierst du die Daten</h3>
    <details><summary>Apple Health (iPhone)</summary>
      <ol class="small">
        <li>Health-App öffnen → oben rechts auf dein Profilbild tippen.</li>
        <li>Ganz unten <b>„Alle Gesundheitsdaten exportieren“</b> → Exportieren. Das kann einige Minuten dauern.</li>
        <li>Im Teilen-Menü <b>„In Dateien sichern“</b> wählen.</li>
        <li>Hier oben die Datei <b>export.zip</b> auswählen.</li>
      </ol>
      <p class="muted small">Gelesen werden Ruhepuls, HRV (SDNN), VO₂max, Schlafdauer, Schritte, Trainingsminuten und Workouts. Kommen Daten von iPhone und Uhr gleichzeitig, wird pro Tag die Quelle mit dem höheren Wert genommen statt doppelt gezählt. Apple misst HRV als SDNN – das ist nicht mit dem Garmin-HRV-Wert vergleichbar und wird deshalb getrennt gespeichert.</p>
    </details>
    <details><summary>Garmin Connect</summary>
      <p class="small"><b>Aktivitäten:</b> connect.garmin.com im Browser → Aktivitäten → Alle Aktivitäten → oben rechts <b>„CSV exportieren“</b>.</p>
      <p class="small"><b>Tageswerte (Schlaf, HRV, Ruhepuls, Stress …):</b> In den Berichten von Garmin Connect (Web) lassen sich einzelne Werte als CSV exportieren.</p>
      <p class="small"><b>Alles auf einmal:</b> Garmin-Konto → Datenverwaltung → <b>„Daten exportieren“</b>. Garmin schickt einen Link per E-Mail (kann Tage dauern). Die ZIP-Datei hier auswählen.</p>
      <p class="muted small">Das Format des Garmin-Datenexports ist nicht offiziell dokumentiert und kann sich ändern. Die Vorschau zeigt vor dem Übernehmen genau, welche Werte erkannt wurden.</p>
    </details>
    <details><summary>Garmin-Werte über Apple Health</summary>
      <p class="small">Garmin Connect kann (in der Garmin-App unter Einstellungen → Health-App) u. a. Schritte, Ruhepuls, Schlaf und Aktivitäten an Apple Health übertragen. Dann reicht der Apple-Health-Export. HRV, Body Battery und Stress überträgt Garmin dabei nicht.</p>
    </details>
  </section>

  <section class="card">
    <h3>Letzte Importe</h3>
    ${log.length ? `<ul class="small plain">${log.slice(0, 8).map((l) => `<li>${esc(fmtDate(l.at.slice(0, 10)))} · ${esc(SRC_LABEL[l.src] || l.src)} · ${l.values} Werte, ${l.acts} Aktivitäten${l.from ? ` <span class="muted">(${esc(fmtDate(l.from))} – ${esc(fmtDate(l.to))})</span>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">Noch nichts importiert.</p>'}
    ${nImp ? `<p class="muted small">${nImp} importierte Werte/Aktivitäten gespeichert.</p><button class="btn ghost sm danger" id="rmImp">Alle importierten Daten entfernen</button>` : ''}
  </section>

  <section class="card">
    <h3>Grenzen</h3>
    <p class="small muted">Kein automatischer Hintergrund-Abgleich: Eine Web-App darf Apple Health (HealthKit) nicht direkt lesen, und Garmin gibt seine Schnittstellen nur an zugelassene Firmen mit eigenem Server frei. Deshalb funktioniert der Import über Claude (oben) oder über Dateien, die du selbst exportierst. Importierte Werte sind in der App mit ihrer Quelle markiert.</p>
  </section>`;
  bind();
}

function previewHtml(plan) {
  const rows = FIELDS.map((f) => [f, plan.per[f.k]]).filter(([, p]) => p.fill + p.update + p.same + p.manual + p.other);
  const anyOther = rows.some(([, p]) => p.other);
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const a = plan.acts;
  if (!rows.length && !a.add.length && !a.known) return '<p class="small">In diesem Zeitraum wurden keine passenden Werte gefunden.</p>';
  return `<div class="gap-top">
    <p class="small"><b>${esc(SRC_LABEL[plan.src] || plan.src)}</b>${plan.from ? ` · ${esc(fmtDate(plan.from))} – ${esc(fmtDate(plan.to))}` : ''}</p>
    ${rows.length ? `<table class="simple small"><thead><tr><th>Wert</th><th>neu</th><th>aktual.</th><th>gleich</th><th>deine bleiben</th>${anyOther ? '<th>andere Quelle</th>' : ''}</tr></thead><tbody>
      ${rows.map(([f, p]) => `<tr><td>${esc(f.label)}</td><td>${p.fill}</td><td>${p.update}</td><td>${p.same}</td><td>${p.manual}</td>${anyOther ? `<td>${p.other}</td>` : ''}</tr>`).join('')}
    </tbody></table>${anyOther ? '<p class="muted small">„andere Quelle“: Der Wert stammt schon aus einem anderen Import und bleibt. Zum Wechseln der Quelle unten „Alle importierten Daten entfernen“ und neu importieren.</p>' : ''}` : ''}
    ${a.add.length || a.known ? `<p class="small">Aktivitäten: <b>${a.add.length} neu</b>${a.known ? `, ${a.known} schon importiert (werden übersprungen)` : ''}${a.maybeDup ? `. ${a.maybeDup} davon ${a.maybeDup === 1 ? 'liegt' : 'liegen'} an einem Tag, an dem du schon ein Training eingetragen hast – sie werden nur als „aufgezeichnet“ gespeichert, nicht als zweites Training.` : ''}</p>` : ''}
    ${plan.changes.length || a.add.length ? `<button class="btn" id="impGo">${pl(plan.changes.length, 'Wert', 'Werte')} und ${pl(a.add.length, 'Aktivität', 'Aktivitäten')} übernehmen</button>` : '<p class="small muted">Nichts Neues zu übernehmen.</p>'}
  </div>`;
}

function showPlan(result, { box = '#prev', update = $('#upd', root).checked, note = '' } = {}) {
  pending = planImport(S.days, S.sessions, result, { update });
  for (const x of ['#prev', '#gPrev']) $(x, root).innerHTML = ''; // nur eine Vorschau gleichzeitig
  const cols = result.columns ? `<p class="muted small">Erkannte Spalten: ${Object.entries(result.columns).filter(([k]) => k !== 'date').map(([k, h]) => `${esc(FIELDS.find((f) => f.k === k)?.label || k)} ← „${esc(h)}“`).join(', ') || 'keine'}</p>` : '';
  $(box, root).innerHTML = cols + previewHtml(pending) + note;
  $('#impGo', root)?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const r = await applyImport(pending);
    pending = null;
    toast(`${r.values} Werte, ${r.acts} Aktivitäten übernommen`);
    draw();
    $(box === '#gPrev' ? box : '#prog', root).textContent = `Fertig: ${r.values} Werte und ${r.acts} Aktivitäten übernommen.`;
  }));
}

function bindGarmin() {
  const start = () => (gDays ? addDays(isoDate(), -gDays + 1) : null); // null = alles
  const read = (text) => {
    try {
      // Kein Startdatum prüfen: Nach einem Neuladen (iOS, Datentresor) wäre die Auswahl zurückgesetzt und Tage gingen verloren
      const r = parseGarminReply(text, { today: isoDate(), typeLabel: garminTypeLabel });
      const notes = [
        r.skipped ? `${r.skipped} unlesbare oder unpassende Angabe(n) wurden weggelassen.` : '',
        r.partial ? 'Schritte, Stress, Body Battery und aktive Minuten von heute fehlen noch: Sie kommen beim nächsten Abgleich, wenn der Tag vorbei ist.' : '',
      ].filter(Boolean);
      showPlan(r, { box: '#gPrev', update: true, note: notes.map((n) => `<p class="muted small">${esc(n)}</p>`).join('') });
    } catch (err) {
      pending = null;
      $('#prev', root).innerHTML = '';
      $('#gPrev', root).innerHTML = `<p class="small">${esc(err.message)}</p>`;
    }
  };
  $('#gRange', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    gDays = Number(b.dataset.r);
    $$('#gRange .chip', root).forEach((x) => x.classList.toggle('on', x === b));
    $('#gAll', root).hidden = gDays !== 0;
  });
  $('#gCopy', root).addEventListener('click', () => copyText(garminPrompt(start(), isoDate())));
  $('#gPaste', root).addEventListener('click', async () => {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch { // nicht erlaubt oder nicht unterstützt → von Hand einfügen
      $('#garminLink details', root).open = true;
      $('#gText', root).focus();
      toast('Bitte hier von Hand einfügen');
      return;
    }
    read(text);
  });
  $('#gGo', root).addEventListener('click', () => read($('#gText', root).value));
}

function bind() {
  const from = () => (range ? addDays(isoDate(), -range + 1) : '0000-00-00');
  $('#range', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    range = Number(b.dataset.r);
    $$('#range .chip', root).forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#impFile', root).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const prog = $('#prog', root);
    $('#prev', root).innerHTML = '';
    prog.textContent = 'Datei wird gelesen …';
    try {
      const t0 = Date.now();
      const result = await readFile(f, from(), (msg) => { prog.textContent = msg; });
      prog.textContent = `Gelesen in ${fmtNum((Date.now() - t0) / 1000, 1)} s.`;
      showPlan(result);
    } catch (err) {
      prog.textContent = '';
      $('#prev', root).innerHTML = `<p class="small">Konnte die Datei nicht lesen: ${esc(err.message)}</p>`;
    }
    e.target.value = '';
  });
  bindGarmin();
  $('#csvGo', root).addEventListener('click', () => {
    const text = $('#csvText', root).value.trim();
    if (!text) return;
    try {
      showPlan(isActivityCsv(text) ? garminActivitiesCsv(text, from()) : dailyCsv(text, from()));
    } catch (err) {
      $('#prev', root).innerHTML = `<p class="small">Konnte den Text nicht lesen: ${esc(err.message)}</p>`;
    }
  });
  $('#rmImp', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Importierte Daten entfernen?', text: 'Alle importierten Werte und aufgezeichneten Aktivitäten werden entfernt.\nDeine eigenen Einträge bleiben erhalten.', ok: 'Entfernen', danger: true })) return;
    const n = await removeImported();
    toast(`${n} importierte Einträge entfernt`);
    draw();
  });
}
