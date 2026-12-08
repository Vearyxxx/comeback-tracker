// Kleiner Promise-Wrapper um IndexedDB. Alle Daten bleiben lokal im Browser.

let DB_NAME = 'comeback-tracker';

/** Nur für die Tests: eigene, getrennte Datenbank verwenden (echte Daten bleiben unberührt). */
export function useDatabase(name) {
  if (dbPromise) throw new Error('Datenbank ist bereits geöffnet');
  DB_NAME = name;
}
export const dbName = () => DB_NAME;
/** Verbindung schließen (z. B. bevor die Test-Datenbank gelöscht wird) */
export async function closeDb() {
  if (!dbPromise) return;
  (await dbPromise).close();
  dbPromise = null;
}
const VERSION = 4; // v2: Mahlzeiten (meals), v3: Physio-Termine (physio), v4: Papierkorb (trash). Bestehende Stores bleiben unverändert.

// Nutzdaten (werden gesichert und beim Wiederherstellen ersetzt). Der Papierkorb gehört nicht dazu.
export const STORES = ['days', 'sessions', 'templates', 'weeks', 'photos', 'progressions', 'meta', 'meals', 'physio'];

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

function run(store, mode, fn) {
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

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));
export const clear = (store) => run(store, 'readwrite', (s) => s.clear());

export function put(store, value) {
  const v = { ...value };
  if (v.id == null) delete v.id; // autoIncrement vergibt die ID
  return run(store, 'readwrite', (s) => s.put(v));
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
export function replaceAtomic(data, { extra = [], clearKind = null } = {}) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction([...STORES, 'trash'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Wiederherstellung abgebrochen'));
    try {
      if (clearKind) {
        const tr = t.objectStore('trash');
        tr.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (!c) { for (const x of extra) tr.put(x); return; }
          if (c.value.kind === clearKind) c.delete();
          c.continue();
        };
      } else {
        for (const x of extra) t.objectStore('trash').put(x);
      }
      for (const s of STORES) {
        const os = t.objectStore(s);
        os.clear();
        for (const v of data[s] || []) {
          const val = { ...v };
          if (val.id == null && os.autoIncrement) delete val.id;
          os.put(val);
        }
      }
    } catch (err) {
      try { t.abort(); } catch { /* schon beendet */ }
      reject(err);
    }
  }));
}
