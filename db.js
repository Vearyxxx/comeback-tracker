// Kleiner Promise-Wrapper um IndexedDB. Alle Daten bleiben lokal im Browser.

const DB_NAME = 'comeback-tracker';
const VERSION = 3; // v2: Mahlzeiten (meals), v3: Physio-Termine (physio). Bestehende Stores bleiben unverändert.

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
