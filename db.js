// Kleiner Promise-Wrapper um IndexedDB. Alle Daten bleiben lokal im Browser.
// Mit eingeschaltetem Datentresor (vault.js) werden alle Datensätze hier transparent ver- und entschlüsselt.

import { seal, open as openBox } from './crypto.js';

let DB_NAME = 'comeback-tracker';

/** Nur für die Tests: eigene, getrennte Datenbank verwenden (echte Daten bleiben unberührt). */
export function useDatabase(name) {
  if (dbPromise) throw new Error('Datenbank ist bereits geöffnet');
  DB_NAME = name;
}
export const dbName = () => DB_NAME;
/** Verbindung schließen (z. B. bevor die Datenbank gelöscht wird) */
export async function closeDb() {
  if (!dbPromise) return;
  (await dbPromise).close();
  dbPromise = null;
  vaultState = null;
}
// v2: Mahlzeiten (meals), v3: Physio-Termine (physio), v4: Papierkorb (trash), v5: Tresor-Kopfdaten (vault).
// Bestehende Stores bleiben bei jedem Update unverändert.
const VERSION = 5;

// Nutzdaten (werden gesichert und beim Wiederherstellen ersetzt). Der Papierkorb gehört nicht dazu.
export const STORES = ['days', 'sessions', 'templates', 'weeks', 'photos', 'progressions', 'meta', 'meals', 'physio'];
/** Alles, was persönliche Daten enthält (wird bei eingeschaltetem Tresor verschlüsselt) */
export const DATA_STORES = [...STORES, 'trash'];
const KEYPATH = { days: 'date', sessions: 'id', templates: 'id', weeks: 'week', photos: 'id', meals: 'id', progressions: 'id', meta: 'key', physio: 'id', trash: 'id' };

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const make = (name, opts) => {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, opts);
      };
      make('days', { keyPath: 'date' });                         // Tages-Check, Schlüssel YYYY-MM-DD
      make('sessions', { keyPath: 'id', autoIncrement: true });  // Trainingseinheiten
      make('templates', { keyPath: 'id' });                      // Trainingsvorlagen
      make('weeks', { keyPath: 'week' });                        // Wochen-Check (Montag als Schlüssel)
      make('photos', { keyPath: 'id', autoIncrement: true });    // Fotos (Blob), von Mahlzeiten referenziert
      make('meals', { keyPath: 'id', autoIncrement: true });     // Mahlzeiten mit Nährwert-Schätzung
      make('progressions', { keyPath: 'id', autoIncrement: true }); // Steigerungsvorschläge
      make('meta', { keyPath: 'key' });                          // Phasen, Profil, Einstellungen
      make('physio', { keyPath: 'id', autoIncrement: true });    // Physio-Termine und Rückmeldungen
      make('trash', { keyPath: 'id', autoIncrement: true });     // Papierkorb (30 Tage) und Sicherheitskopie vor Wiederherstellung
      make('vault', { keyPath: 'id' });                          // Datentresor: Salz, verpackte Schlüssel (nie Passwort/Schlüssel im Klartext)
    };
    req.onsuccess = () => {
      const db = req.result;
      // Öffnet ein neuerer App-Stand die Datenbank, diese Verbindung freigeben (sonst blockiert das Update)
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// ---------- Tresor-Zustand ----------
let vaultState = null; // { header } oder { header: null }
let dek = null;        // entpackter Datenschlüssel (nicht exportierbar), nur im Speicher

export class LockedError extends Error {
  constructor() { super('Die Daten sind gesperrt.'); this.name = 'LockedError'; }
}

function rawRun(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/** Kopfdaten des Tresors (oder null, wenn aus) */
export async function vaultHeader() {
  if (!vaultState) vaultState = { header: (await rawRun('vault', 'readonly', (s) => s.get('main'))) || null };
  return vaultState.header;
}
export const isUnlocked = () => dek != null;
/** Wird von vault.js nach erfolgreichem Entsperren gesetzt; null = sperren */
export function setDataKey(k) { dek = k; }

const isBox = (v) => v != null && typeof v === 'object' && v.__vault != null;

/** Datensatz für die Speicherung vorbereiten (bei aktivem Tresor: verschlüsseln; Schlüsselfeld bleibt lesbar) */
async function encode(store, v, header) {
  if (!header || !DATA_STORES.includes(store)) return v;
  if (!dek) throw new LockedError();
  const kp = KEYPATH[store];
  const box = { __vault: await seal(dek, store, v) };
  if (v[kp] != null) box[kp] = v[kp];
  if (store === 'trash' && v.kind === 'snapshot') box.kind = 'snapshot'; // nötig zum Aufräumen alter Sicherheitskopien
  return box;
}
async function decode(store, v) {
  if (!isBox(v)) return v;
  if (!dek) throw new LockedError();
  const out = await openBox(dek, store, v.__vault);
  const kp = KEYPATH[store];
  if (v[kp] != null) out[kp] = v[kp]; // autoIncrement-Kennung wird erst beim Speichern vergeben
  return out;
}
async function guardLocked() {
  if ((await vaultHeader()) && !dek) throw new LockedError();
}

export async function getAll(store) {
  await guardLocked();
  const rows = await rawRun(store, 'readonly', (s) => s.getAll());
  return Promise.all(rows.map((r) => decode(store, r)));
}
export async function get(store, key) {
  await guardLocked();
  const r = await rawRun(store, 'readonly', (s) => s.get(key));
  return r === undefined ? undefined : decode(store, r);
}
export const del = (store, key) => rawRun(store, 'readwrite', (s) => s.delete(key));
export const clear = (store) => rawRun(store, 'readwrite', (s) => s.clear());

export async function put(store, value) {
  const v = { ...value };
  if (v.id == null) delete v.id; // autoIncrement vergibt die ID
  const enc = await encode(store, v, await vaultHeader()); // erst verschlüsseln, dann Transaktion (sonst schließt sie sich)
  return rawRun(store, 'readwrite', (s) => s.put(enc));
}

/** Alle Nutzdaten roh lesen (Fotos als Blob) – für die Sicherheitskopie vor einer Wiederherstellung. */
export async function readAll() {
  const out = {};
  for (const s of STORES) out[s] = await getAll(s);
  return out;
}

/**
 * Alle Nutzdaten in EINER Transaktion ersetzen: Schlägt irgendein Schreibvorgang fehl,
 * bricht IndexedDB die ganze Transaktion ab und der alte Stand bleibt vollständig erhalten.
 * data: { days:[], sessions:[], …, meta:[{key,value}] } (Fotos mit Blob).
 * extra: optionale Einträge, die in derselben Transaktion in den Papierkorb-Store kommen
 * (z. B. die Sicherheitskopie des bisherigen Stands); clearKind entfernt vorher ältere Einträge dieser Art.
 */
export async function replaceAtomic(data, { extra = [], clearKind = null } = {}) {
  const header = await vaultHeader();
  // Verschlüsseln vor der Transaktion – IndexedDB-Transaktionen überleben kein await
  const prepared = {};
  for (const s of STORES) {
    prepared[s] = [];
    for (const v of data[s] || []) {
      const val = { ...v };
      if (val.id == null && KEYPATH[s] === 'id' && s !== 'templates') delete val.id;
      prepared[s].push(await encode(s, val, header));
    }
  }
  const extraEnc = [];
  for (const x of extra) extraEnc.push(await encode('trash', x, header));

  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction([...STORES, 'trash'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Wiederherstellung abgebrochen'));
    try {
      if (clearKind) {
        const tr = t.objectStore('trash');
        tr.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (!c) { for (const x of extraEnc) tr.put(x); return; }
          if (c.value.kind === clearKind) c.delete();
          c.continue();
        };
      } else {
        for (const x of extraEnc) t.objectStore('trash').put(x);
      }
      for (const s of STORES) {
        const os = t.objectStore(s);
        os.clear();
        for (const v of prepared[s]) os.put(v);
      }
    } catch (err) {
      try { t.abort(); } catch { /* schon beendet */ }
      reject(err);
    }
  });
}

/**
 * Tresor ein-/ausschalten oder Schlüssel wechseln: ALLE Datensätze (inkl. Papierkorb) in einem Schritt neu schreiben.
 * nextHeader = neue Kopfdaten (null = Tresor aus), nextKey = Schlüssel für die neue Verschlüsselung (null = Klartext).
 * Scheitert etwas, bleibt der alte Stand vollständig erhalten.
 */
export async function rewriteAll(nextHeader, nextKey) {
  const plain = {};
  for (const s of DATA_STORES) plain[s] = await getAll(s); // mit dem bisherigen Schlüssel lesen
  const oldKey = dek;
  dek = nextKey;
  const prepared = {};
  try {
    for (const s of DATA_STORES) {
      prepared[s] = [];
      for (const v of plain[s]) prepared[s].push(await encode(s, v, nextHeader));
    }
  } catch (err) { dek = oldKey; throw err; }
  const db = await open();
  await new Promise((resolve, reject) => {
    const t = db.transaction([...DATA_STORES, 'vault'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Abgebrochen'));
    for (const s of DATA_STORES) {
      const os = t.objectStore(s);
      os.clear();
      for (const v of prepared[s]) os.put(v);
    }
    const vs = t.objectStore('vault');
    if (nextHeader) vs.put(nextHeader); else vs.delete('main');
  }).catch((err) => { dek = oldKey; throw err; });
  vaultState = { header: nextHeader };
}

/** Nur die Kopfdaten ändern (Passwort, Code, Sperrzeit) – die Datensätze bleiben, wie sie sind */
export async function putVaultHeader(header) {
  await rawRun('vault', 'readwrite', (s) => s.put(header));
  vaultState = { header };
}

/** Datenbank komplett löschen (für „Alle Daten löschen“) */
export async function deleteDatabase() {
  await closeDb();
  dek = null;
  await new Promise((resolve, reject) => {
    const rq = indexedDB.deleteDatabase(DB_NAME);
    rq.onsuccess = () => resolve();
    rq.onerror = () => reject(rq.error);
    rq.onblocked = () => reject(new Error('Die App ist noch in einem anderen Fenster geöffnet. Bitte dort schließen und erneut versuchen.'));
  });
}
