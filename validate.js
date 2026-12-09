// Zentrale Datenprüfung für Backups, Importe und jeden Speichervorgang.
// Reine Funktionen ohne DOM und ohne Datenbank – vollständig testbar.
//
// Grundsätze:
//  - Verbotene Feldnamen (__proto__, constructor, prototype) werden nie übernommen (Schutz vor Prototype Pollution).
//  - Jeder Wert wird geprüft: nur Text, endliche Zahlen, true/false, null, Listen und einfache Objekte;
//    Grenzen für Verschachtelung, Textlänge, Listenlänge und Feldanzahl.
//  - Bekannte Felder haben feste Typen (Datum, Kennung, Zahl, Liste). Unbekannte Felder werden nicht verworfen,
//    damit Daten älterer und neuerer App-Versionen nicht verloren gehen – sie durchlaufen aber dieselbe Prüfung.
//  - Fotos: nur echte Bilddateien (JPEG, PNG, WebP, GIF, HEIC), geprüft an der Datei-Signatur.

export const LIMITS = {
  depth: 8,             // Verschachtelungstiefe innerhalb eines Datensatzes
  str: 20000,           // Zeichen pro Text (Notizen sind deutlich kürzer)
  arr: 5000,            // Einträge pro Liste innerhalb eines Datensatzes
  keys: 300,            // Felder pro Objekt
  records: 200000,      // Datensätze pro Bereich im Backup
  photoChars: 30e6,     // data-URL eines Fotos (≈ 22 MB Bild)
  fileBytes: 300e6,     // Backup-Datei
};

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; }
}

const isPlain = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

export function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d));
  return y >= 1970 && y <= 2200 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}

/**
 * Sichere Kopie eines beliebigen JSON-Werts. Verbotene Schlüssel werden entfernt (gezählt),
 * Grenzverletzungen als Fehler gesammelt. Ergebnis-Objekte sind normale Objekte ohne geerbte Überraschungen.
 */
export function cleanValue(v, problems, path = '', depth = 0, opts = {}) {
  if (v === undefined) return undefined; // wie JSON: Feld fällt weg
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) { problems.push(`${path}: keine gültige Zahl`); return null; }
    return v;
  }
  if (typeof v === 'string') {
    const max = opts.maxStr || LIMITS.str;
    if (v.length > max) { problems.push(`${path}: Text zu lang (${v.length} Zeichen)`); return v.slice(0, max); }
    return v;
  }
  if (depth >= LIMITS.depth) { problems.push(`${path}: zu tief verschachtelt`); return null; }
  if (Array.isArray(v)) {
    if (v.length > (opts.maxArr || LIMITS.arr)) { problems.push(`${path}: Liste zu lang (${v.length})`); return []; }
    return v.map((x, i) => cleanValue(x, problems, `${path}[${i}]`, depth + 1));
  }
  if (typeof v === 'object') {
    if (!isPlain(v)) { problems.push(`${path}: unerwarteter Datentyp`); return null; }
    const keys = Object.keys(v);
    if (keys.length > LIMITS.keys) { problems.push(`${path}: zu viele Felder`); return {}; }
    const out = {};
    for (const k of keys) {
      if (FORBIDDEN.has(k)) { problems.forbidden = (problems.forbidden || 0) + 1; continue; }
      const val = cleanValue(v[k], problems, path ? `${path}.${k}` : k, depth + 1, k === 'dataUrl' ? { maxStr: LIMITS.photoChars } : {});
      if (val !== undefined) out[k] = val;
    }
    return out;
  }
  problems.push(`${path}: unerwarteter Datentyp`); // undefined, Funktionen, Symbole
  return undefined;
}

// ---------- Feste Regeln für bekannte Felder ----------
// Harte Grenzen = physikalisch unmöglich (Fehler). Weiche Hinweise bleiben in backup.js (RANGE).
export const DAY_NUM = {
  pain: [0, 10], mood: [1, 5], rhr: [15, 250], hrv: [0, 1000], hrvSdnn: [0, 1000], sleepMin: [0, 1440],
  sleepScore: [0, 100], stress: [0, 100], bodyBattery: [0, 100], steps: [0, 500000], vo2max: [0, 120],
  activeMin: [0, 1440], water: [0, 20000],
};
const MEAL_NUM = ['protein', 'carbs', 'fat', 'fiber', 'kcal', 'grams'];
const optNum = (x) => x == null || (typeof x === 'number' && Number.isFinite(x));
const optStr = (x) => x == null || typeof x === 'string';
const optArr = (x) => x == null || Array.isArray(x);
const idOk = (x) => x == null || (Number.isInteger(x) && x > 0);

/** Fehlerliste für einen Datensatz einer Datenart (leer = in Ordnung). r ist bereits mit cleanValue bereinigt. */
export function checkRecord(kind, r) {
  const e = [];
  if (!isPlain(r)) return ['kein Datensatz'];
  const date = (f, req = true) => { if (r[f] == null ? req : !validDate(r[f])) e.push(`${f} ist kein gültiges Datum`); };
  switch (kind) {
    case 'days':
      date('date');
      for (const [k, [lo, hi]] of Object.entries(DAY_NUM)) {
        if (r[k] == null) continue;
        if (typeof r[k] !== 'number') e.push(`${k} ist keine Zahl`);
        else if (r[k] < lo || r[k] > hi) e.push(`${k} = ${r[k]} ist unmöglich (${lo}–${hi})`);
      }
      if (r.alarms != null && !isPlain(r.alarms)) e.push('alarms hat ein ungültiges Format');
      break;
    case 'sessions':
      date('date');
      if (!idOk(r.id)) e.push('ungültige Kennung');
      // Alle Ansichten und Berichte erwarten bei Nicht-Cardio-Trainings eine Übungsliste (ggf. leer)
      if (r.kind !== 'cardio' && !Array.isArray(r.exercises)) e.push('Übungsliste fehlt');
      if (r.kind === 'cardio' && !isPlain(r.cardio)) e.push('Cardio-Angaben fehlen');
      if (r.exercises != null) {
        if (!Array.isArray(r.exercises)) e.push('Übungsliste hat ein ungültiges Format');
        else if (r.exercises.some((x) => !isPlain(x) || !optArr(x.sets) || (x.sets || []).some((s) => !isPlain(s) || !optNum(s.weight) || !optNum(s.reps) || !optNum(s.secs) || !optNum(s.pain)))) e.push('Übungen oder Sätze haben ein ungültiges Format');
      }
      if (r.cardio != null && !isPlain(r.cardio)) e.push('Cardio-Angaben haben ein ungültiges Format');
      if (!optNum(r.duration)) e.push('Dauer ist keine Zahl');
      break;
    case 'meals':
      date('date');
      if (!idOk(r.id)) e.push('ungültige Kennung');
      for (const k of MEAL_NUM) if (!optNum(r[k]) || r[k] < 0) e.push(`${k} ist keine gültige Zahl`);
      if (r.photoId != null && !Number.isInteger(r.photoId)) e.push('ungültiger Foto-Verweis');
      if (!optArr(r.items) || (r.items || []).some((x) => !isPlain(x))) e.push('Posten haben ein ungültiges Format');
      if (r.time != null && r.time !== '' && !TIME_RE.test(r.time)) e.push('Uhrzeit ungültig');
      break;
    case 'physio':
      date('date');
      date('nextDate', false);
      if (!idOk(r.id)) e.push('ungültige Kennung');
      break;
    case 'weeks':
      date('week');
      if (!optNum(r.weight) || (r.weight != null && (r.weight < 20 || r.weight > 400))) e.push('Gewicht unmöglich');
      break;
    case 'templates':
      if (typeof r.id !== 'string' || !r.id) e.push('Trainingsplan ohne Kennung');
      if (!optStr(r.name)) e.push('Name ist kein Text');
      if (!optArr(r.exercises) || (r.exercises || []).some((x) => !isPlain(x))) e.push('Übungen haben ein ungültiges Format');
      break;
    case 'progressions':
      if (!idOk(r.id)) e.push('ungültige Kennung');
      break;
    case 'photos':
      if (!idOk(r.id)) e.push('ungültige Kennung');
      break;
    default:
  }
  return e;
}

// ---------- Fotos ----------
const IMG = /^data:(image\/(?:jpeg|png|webp|gif|heic|heif));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Datei-Signatur prüfen (die ersten Bytes) – der angegebene Typ allein ist nicht vertrauenswürdig */
export function sniffImage(bytes) {
  const b = (i) => bytes[i];
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return 'image/gif';
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
  const box = String.fromCharCode(b(4), b(5), b(6), b(7));
  const brand = String.fromCharCode(b(8), b(9), b(10), b(11));
  if (box === 'ftyp' && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return 'image/heic';
  return null;
}

/** data-URL → { bytes, type } nur für echte Bilder; sonst null. Kein fetch(), keine Netzwerk-Berechtigung nötig. */
export function decodeImageDataUrl(url) {
  if (typeof url !== 'string' || url.length > LIMITS.photoChars) return null;
  const m = IMG.exec(url);
  if (!m) return null;
  let bin;
  try { bin = atob(m[2]); } catch { return null; }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const real = sniffImage(bytes);
  if (!real) return null;
  return { bytes, type: real };
}

// ---------- Backup als Ganzes ----------
export const BACKUP_TOP = ['app', 'version', 'exportedAt', 'withPhotos', 'counts', 'checksum', 'encrypted', 'note', 'kdf', 'cipher', 'data',
  'days', 'sessions', 'templates', 'weeks', 'progressions', 'meals', 'physio', 'meta', 'photos'];
export const LISTS = ['days', 'sessions', 'templates', 'weeks', 'progressions', 'meals', 'physio', 'photos'];

/**
 * Backup-Objekt bereinigen und prüfen. Gibt { data, errors, notes } zurück.
 *  - unbekannte Felder auf oberster Ebene werden verworfen
 *  - jeder Datensatz wird mit cleanValue kopiert und mit checkRecord geprüft
 *  - Fotos müssen echte Bilder sein
 */
export function sanitizeBackup(obj) {
  const errors = [];
  const notes = [];
  if (!isPlain(obj)) return { data: null, errors: ['Kein gültiges Backup-Objekt.'], notes };
  const problems = [];
  const data = {};
  let droppedTop = 0;
  for (const k of Object.keys(obj)) {
    if (!BACKUP_TOP.includes(k)) { droppedTop++; continue; }
    if (LISTS.includes(k)) continue;
    data[k] = cleanValue(obj[k], problems, k);
  }
  if (droppedTop) notes.push(`${droppedTop} unbekannte(s) Feld(er) auf oberster Ebene wurden ignoriert.`);

  for (const k of LISTS) {
    if (obj[k] == null) continue;
    if (!Array.isArray(obj[k])) { data[k] = obj[k]; continue; } // validateBackup meldet das Format
    if (obj[k].length > LIMITS.records) { errors.push(`Bereich „${k}“ enthält zu viele Einträge.`); data[k] = []; continue; }
    const bad = [];
    data[k] = obj[k].map((r, i) => {
      const local = [];
      const c = cleanValue(r, local, `${k}[${i}]`, 0, { maxArr: LIMITS.records });
      problems.push(...local);
      if (local.forbidden) problems.forbidden = (problems.forbidden || 0) + local.forbidden;
      const err = checkRecord(k, c);
      if (k === 'photos' && isPlain(c) && !decodeImageDataUrl(c.dataUrl)) err.push('kein gültiges Bild (erlaubt: JPEG, PNG, WebP, GIF, HEIC)');
      if (err.length) bad.push(`${k}[${i}]: ${err[0]}`);
      return c;
    });
    if (bad.length) errors.push(`${bad.length} ungültige(r) Eintrag/Einträge in „${k}“ – z. B. ${bad[0]}.`);
  }
  if (problems.length) errors.push(`${problems.length} Wert(e) verletzen Grenzen – z. B. ${problems[0]}.`);
  if (problems.forbidden) errors.push(`${problems.forbidden} verbotene(r) Feldname(n) (__proto__/constructor/prototype) – die Datei wurde manipuliert.`);
  return { data, errors, notes };
}

/** Vor jedem Speichern (store.js): bereinigen + harte Regeln. Wirft ValidationError mit verständlicher Meldung. */
export function guard(kind, record) {
  const problems = [];
  const c = cleanValue(record, problems, kind);
  if (problems.forbidden) throw new ValidationError('Ungültiger Feldname – nicht gespeichert.');
  if (problems.length) throw new ValidationError(`Nicht gespeichert: ${problems[0]}.`);
  const err = checkRecord(kind, c);
  if (err.length) throw new ValidationError(`Nicht gespeichert: ${err[0]}.`);
  return c;
}
