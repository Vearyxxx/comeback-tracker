// Datensicherung: JSON-Backup mit Prüfsumme, Prüfung beim Einlesen, optionale Verschlüsselung,
// Wiederherstellung in einem Schritt (alles oder nichts) mit Sicherheitskopie des bisherigen Stands.
// Alles läuft lokal im Browser (Web Crypto API) – es wird nichts hochgeladen.

import * as db from './db.js';
import { S, loadAll, setMeta, getPhotos } from './store.js';
import { isoDate, blobToDataUrl } from './utils.js';
import { sanitizeBackup, decodeImageDataUrl, LIMITS } from './validate.js';

export const FORMAT = 2;            // 1 = alte Sicherungen ohne Prüfsumme (werden weiter gelesen)
export const PBKDF2_ITER = 600000;  // Empfehlung OWASP (2023) für PBKDF2-SHA256; ältere Sicherungen (310 000) bleiben lesbar
export const PAYLOAD = ['days', 'sessions', 'templates', 'weeks', 'progressions', 'meals', 'physio', 'meta', 'photos'];
const LIST = PAYLOAD.filter((k) => k !== 'meta');
// Gerätebezogen: kommt nie ins Backup und wird beim Wiederherstellen nicht überschrieben
const DEVICE_META = ['aiKey', 'aiEnabled', 'aiProxyUrl', 'aiProxyToken', 'lastBackup', 'backupEvery'];

export const LABEL = {
  days: 'Tage', sessions: 'Trainingseinheiten', templates: 'Trainingspläne', weeks: 'Wochen-Gewichte',
  progressions: 'Steigerungen', meals: 'Mahlzeiten', physio: 'Physio-Einträge', photos: 'Fotos',
};

export class BackupError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---------- Hilfen ----------
const enc = new TextEncoder();
const dec = new TextDecoder();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Feste Reihenfolge der Nutzdaten → gleiche Bytes beim Schreiben und Prüfen */
export function canonical(data) {
  return JSON.stringify(PAYLOAD.map((k) => [k, data[k] ?? null]));
}

export async function sha256(text) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function countsOf(data) {
  return Object.fromEntries(LIST.map((k) => [k, Array.isArray(data[k]) ? data[k].length : 0]));
}

// ---------- Erstellen ----------
/** Backup-Objekt aus dem aktuellen Stand (Fotos als data-URL, API-Schlüssel nie enthalten) */
export async function buildBackup({ withPhotos = true } = {}) {
  const photos = withPhotos
    ? await Promise.all((await getPhotos()).map(async (p) => ({ id: p.id, date: p.date, added: p.added, ...(p.kind ? { kind: p.kind } : {}), dataUrl: await blobToDataUrl(p.blob) })))
    : [];
  const payload = {
    days: Object.values(S.days),
    sessions: S.sessions,
    templates: S.templates,
    weeks: Object.values(S.weeks),
    progressions: S.progressions,
    meals: S.meals,
    physio: S.physio,
    meta: Object.fromEntries(Object.entries(S.meta).filter(([k]) => !DEVICE_META.includes(k))),
    photos,
  };
  return {
    app: 'comeback-tracker',
    version: FORMAT,
    exportedAt: new Date().toISOString(),
    withPhotos,
    counts: countsOf(payload),
    checksum: { algo: 'SHA-256', value: await sha256(canonical(payload)) },
    ...payload,
  };
}

/** Passwort → AES-256-GCM-Schlüssel (PBKDF2-SHA256) */
async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptText(text, password, iterations = PBKDF2_ITER) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  return {
    app: 'comeback-tracker',
    version: FORMAT,
    encrypted: true,
    note: 'Verschlüsselte Sicherung des Comeback-Trackers. Nur mit dem Passwort lesbar.',
    exportedAt: new Date().toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    data: toB64(ct),
  };
}

export async function decryptText(env, password) {
  let key;
  let pt;
  // Manipulierte Rundenzahl (z. B. 10 Milliarden) würde das Gerät minutenlang blockieren
  const it = env?.kdf?.iterations;
  if (!Number.isInteger(it) || it < 1000 || it > 5e6) throw new BackupError('damaged', 'Die verschlüsselte Datei hat ungültige Schlüssel-Parameter.');
  try {
    key = await deriveKey(password, fromB64(env.kdf.salt), it);
  } catch {
    throw new BackupError('damaged', 'Die verschlüsselte Datei ist unvollständig oder beschädigt.');
  }
  try {
    pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.cipher.iv) }, key, fromB64(env.data));
  } catch {
    // AES-GCM prüft die Echtheit mit: falsches Passwort und veränderte Datei sind nicht unterscheidbar
    throw new BackupError('password', 'Passwort falsch – oder die Datei wurde verändert bzw. ist beschädigt.');
  }
  return dec.decode(pt);
}

/** Fertige Datei: Text + Dateiname. Setzt „letztes Backup“ erst, wenn alles erzeugt ist. */
export async function exportBackup({ withPhotos = true, password = null } = {}) {
  const obj = await buildBackup({ withPhotos });
  let text = JSON.stringify(obj, null, 1);
  if (password) text = JSON.stringify(await encryptText(text, password), null, 1);
  await setMeta('lastBackup', isoDate());
  return { text, filename: `comeback-backup-${isoDate()}${password ? '-verschluesselt' : ''}.json`, counts: obj.counts };
}

// ---------- Einlesen & Prüfen ----------
/** Text → Objekt. Erkennt leere, abgeschnittene, fremde und zu neue Dateien. */
export function parseBackupText(text) {
  if (!text || !text.trim()) throw new BackupError('empty', 'Die Datei ist leer.');
  if (text.length > LIMITS.fileBytes) throw new BackupError('large', 'Die Datei ist zu groß für eine Sicherung dieser App.');
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (err) {
    const cut = !text.trimEnd().endsWith('}');
    throw new BackupError('damaged', cut
      ? 'Die Datei ist unvollständig (abgeschnitten) – vermutlich wurde der Download oder das Kopieren abgebrochen.'
      : `Die Datei ist beschädigt und kann nicht gelesen werden (${err.message}).`);
  }
  if (!obj || typeof obj !== 'object' || obj.app !== 'comeback-tracker') {
    throw new BackupError('foreign', 'Das ist keine Sicherung dieser App.');
  }
  if ((obj.version ?? 1) > FORMAT) {
    throw new BackupError('newer', 'Diese Sicherung stammt aus einer neueren App-Version. Bitte zuerst die App aktualisieren (neu laden).');
  }
  return obj;
}

const NUM_DAY = ['pain', 'mood', 'rhr', 'hrv', 'hrvSdnn', 'sleepMin', 'sleepScore', 'stress', 'bodyBattery', 'steps', 'vo2max', 'activeMin', 'water'];
const RANGE = { pain: [0, 10], mood: [1, 5], rhr: [25, 140], hrv: [1, 300], sleepMin: [0, 1440], steps: [0, 150000] };

/**
 * Inhaltliche Prüfung. errors verhindern die Wiederherstellung, warnings werden nur angezeigt.
 * Reine Funktion (ohne Prüfsumme) – testbar.
 */
export function validateBackup(data) {
  const errors = [];
  const warnings = [];
  const v = data.version ?? 1;
  for (const k of LIST) {
    if (data[k] == null) { if (k !== 'photos') warnings.push(`Bereich „${LABEL[k]}“ fehlt in der Datei.`); continue; }
    if (!Array.isArray(data[k])) errors.push(`Bereich „${LABEL[k]}“ hat ein ungültiges Format.`);
  }
  if (data.meta != null && (typeof data.meta !== 'object' || Array.isArray(data.meta))) errors.push('Einstellungen haben ein ungültiges Format.');
  if (errors.length) return { errors, warnings, counts: countsOf(data) };

  const arr = (k) => data[k] || [];
  const bad = (list, test) => list.filter((x) => !x || typeof x !== 'object' || test(x)).length;

  // Tage: gültiges Datum, keine Doppelten, Zahlen sind Zahlen
  const nd = bad(arr('days'), (d) => !DATE.test(d.date));
  if (nd) errors.push(`${nd} Tag(e) ohne gültiges Datum.`);
  const dates = arr('days').map((d) => d?.date);
  const dup = dates.length - new Set(dates).size;
  if (dup) errors.push(`${dup} Tag(e) doppelt vorhanden.`);
  let wrongType = 0;
  let outOfRange = 0;
  for (const d of arr('days')) {
    for (const k of NUM_DAY) {
      if (d?.[k] == null) continue;
      if (typeof d[k] !== 'number' || !Number.isFinite(d[k])) wrongType++;
      else if (RANGE[k] && (d[k] < RANGE[k][0] || d[k] > RANGE[k][1])) outOfRange++;
    }
  }
  if (wrongType) errors.push(`${wrongType} Messwert(e) sind keine Zahlen (Datei wurde vermutlich von Hand verändert).`);
  if (outOfRange) warnings.push(`${outOfRange} Messwert(e) liegen außerhalb üblicher Bereiche – bitte nach dem Wiederherstellen prüfen.`);

  for (const [k, field] of [['sessions', 'date'], ['meals', 'date'], ['physio', 'date'], ['weeks', 'week']]) {
    const n = bad(arr(k), (x) => !DATE.test(x[field]));
    if (n) errors.push(`${n} ${LABEL[k]} ohne gültiges Datum.`);
  }
  for (const k of ['sessions', 'meals', 'physio', 'photos', 'progressions']) {
    const ids = arr(k).map((x) => x?.id).filter((x) => x != null);
    if (ids.length !== new Set(ids).size) errors.push(`${LABEL[k]}: doppelte Kennungen.`);
  }
  const nt = bad(arr('templates'), (t) => typeof t.id !== 'string' || !t.id);
  if (nt) errors.push(`${nt} Trainingsplan/-pläne ohne Kennung.`);
  const np = bad(arr('photos'), (p) => typeof p.dataUrl !== 'string' || !p.dataUrl.startsWith('data:'));
  if (np) errors.push(`${np} Foto(s) beschädigt.`);

  // Hinweise
  const photoIds = new Set(arr('photos').map((p) => p.id));
  const lost = arr('meals').filter((m) => m?.photoId != null && !photoIds.has(m.photoId)).length;
  if (lost) warnings.push(`${lost} Mahlzeit(en) ohne Foto – das Backup wurde ohne Fotos erstellt. Die Nährwerte bleiben erhalten.`);
  if (v < 2) warnings.push('Ältere Sicherung ohne Prüfsumme: Beschädigungen können nur teilweise erkannt werden.');
  if (data.counts) {
    const c = countsOf(data);
    const diff = LIST.filter((k) => data.counts[k] != null && data.counts[k] !== c[k]);
    if (diff.length) errors.push(`Unvollständig: ${diff.map((k) => `${LABEL[k]} ${c[k]} statt ${data.counts[k]}`).join(', ')}.`);
  }
  return { errors, warnings, counts: countsOf(data) };
}

/** Prüfsumme kontrollieren: 'ok' | 'mismatch' | 'missing' */
export async function verifyChecksum(data) {
  if (!data.checksum?.value) return 'missing';
  return (await sha256(canonical(data))) === data.checksum.value ? 'ok' : 'mismatch';
}

/**
 * Datei-Text vollständig prüfen. Bei verschlüsselten Dateien wird getPassword() aufgerufen
 * (liefert Passwort oder null = Abbruch). Ergebnis: { data, report:{errors,warnings,counts,checksum,encrypted,exportedAt} } oder null.
 */
export async function readBackup(text, getPassword) {
  let obj = parseBackupText(text);
  const encrypted = !!obj.encrypted;
  if (encrypted) {
    if (!obj.kdf?.salt || !obj.cipher?.iv || typeof obj.data !== 'string') throw new BackupError('damaged', 'Die verschlüsselte Datei ist unvollständig oder beschädigt.');
    const pw = await getPassword();
    if (pw == null) return null;
    obj = parseBackupText(await decryptText(obj, pw));
  }
  const report = validateBackup(obj);
  report.checksum = await verifyChecksum(obj); // auf den Originaldaten, vor dem Bereinigen
  if (report.checksum === 'mismatch') report.errors.unshift('Prüfsumme stimmt nicht: Die Datei wurde verändert oder ist beschädigt.');
  // Zentrale Prüfung (validate.js): Typen, Grenzen, verbotene Feldnamen, echte Bilder
  const san = sanitizeBackup(obj);
  for (const e of san.errors) if (!report.errors.includes(e)) report.errors.push(e);
  report.warnings.push(...san.notes);
  report.encrypted = encrypted;
  report.exportedAt = obj.exportedAt || null;
  return { data: san.data || obj, report };
}

// ---------- Wiederherstellen ----------
const stripDevice = (metaRows) => metaRows.filter((m) => !DEVICE_META.includes(m.key));

/**
 * Ersetzt alle Daten in EINER Transaktion. Vorher wird der bisherige Stand als Sicherheitskopie
 * (ohne API-Schlüssel) im Papierkorb abgelegt – „Wiederherstellung rückgängig machen“ ist damit möglich.
 */
export async function restoreBackup(input) {
  // Letzte Schutzstufe: auch direkt übergebene Daten laufen durch die zentrale Prüfung
  const san = sanitizeBackup(input);
  if (!san.data || san.errors.length) throw new BackupError('invalid', `Sicherung ungültig: ${san.errors[0] || 'unbekannter Fehler'}`);
  const data = san.data;
  const photos = [];
  for (const p of data.photos || []) {
    const img = decodeImageDataUrl(p.dataUrl);
    if (!img) throw new BackupError('invalid', 'Ein Foto im Backup ist kein gültiges Bild.');
    photos.push({ id: p.id, date: p.date, added: p.added, ...(p.kind ? { kind: p.kind } : {}), blob: new Blob([img.bytes], { type: img.type }) });
  }
  const device = DEVICE_META.filter((k) => S.meta[k] != null && k !== 'lastBackup').map((k) => ({ key: k, value: S.meta[k] }));
  const meta = Object.entries(data.meta || {}).filter(([k]) => !DEVICE_META.includes(k)).map(([key, value]) => ({ key, value }));
  if (data.exportedAt) meta.push({ key: 'lastBackup', value: isoDate(new Date(data.exportedAt)) });
  const next = { ...Object.fromEntries(LIST.map((k) => [k, data[k] || []])), photos, meta: [...meta, ...device] };

  const before = await db.readAll();
  before.meta = stripDevice(before.meta);
  const snapshot = {
    kind: 'snapshot',
    deletedAt: new Date().toISOString(),
    label: 'Stand vor der Wiederherstellung',
    counts: countsOf(before),
    data: before,
  };
  await db.replaceAtomic(next, { extra: [snapshot], clearKind: 'snapshot' });
  await loadAll();
}

export async function getSnapshot() {
  return (await db.getAll('trash')).find((t) => t.kind === 'snapshot') || null;
}

/** Sicherheitskopie zurückspielen (ebenfalls in einem Schritt); danach ist sie verbraucht. */
export async function undoRestore() {
  const snap = await getSnapshot();
  if (!snap) throw new Error('Keine Sicherheitskopie vorhanden.');
  const device = DEVICE_META.filter((k) => S.meta[k] != null).map((k) => ({ key: k, value: S.meta[k] }));
  const data = { ...snap.data, meta: [...stripDevice(snap.data.meta || []), ...device] };
  await db.replaceAtomic(data, { clearKind: 'snapshot' });
  await loadAll();
}

// ---------- Erinnerung ----------
export const BACKUP_EVERY = [7, 14, 30, 0]; // Tage; 0 = aus

/** Fällig? Nur wenn überhaupt Daten vorhanden sind. Reine Funktion. */
export function backupDue({ lastBackup, every = 14, hasData, today = isoDate() }) {
  if (!every || !hasData) return null;
  if (!lastBackup) return { days: null };
  const days = Math.round((new Date(`${today}T12:00`) - new Date(`${lastBackup}T12:00`)) / 864e5);
  return days >= every ? { days } : null;
}

/** Hinweiskarte für Heute / Verlauf */
export const backupNote = (due) => `<a class="card linkcard bk-note" href="#/mehr">💾 ${due.days == null ? 'Noch kein Backup gemacht' : `Letztes Backup vor ${due.days} Tagen`} – jetzt sichern ›<span class="muted small">Deine Daten liegen nur auf diesem Gerät.</span></a>`;

// Erinnerung erst, wenn etwas Nennenswertes eingetragen ist (nicht schon beim allerersten Eintrag)
export const hasUserData = () => Object.keys(S.days).length + S.sessions.length + S.meals.length + S.physio.length >= 3;
