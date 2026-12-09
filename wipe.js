// „Alle Daten löschen“: setzt die App auf diesem Gerät vollständig zurück.
// Gelöscht werden: IndexedDB (alle Einträge, Fotos, Papierkorb, Sicherheitskopie, Tresor-Schlüssel,
// API-Schlüssel, Proxy-Zugang), localStorage, sessionStorage, die Offline-Kopie der App (Cache) und
// der Service Worker. Danach startet die App wie frisch installiert.
// Was außerhalb der App liegt (Backup-Dateien in „Dateien“/iCloud, geteilte Texte, Fotos in der Mediathek,
// iPhone-Gerätebackups) kann die App nicht löschen – das steht auch im Bestätigungsdialog.

import { ask, askText, info } from './common.js';
import { deleteDatabase } from './db.js';

export const CONFIRM_WORD = 'LÖSCHEN';

/** Reine Löschlogik (ohne Dialoge) – auch für die Tests. */
export async function wipeAll({ reload = true } = {}) {
  await deleteDatabase();
  try { localStorage.clear(); } catch { /* nicht verfügbar */ }
  try { sessionStorage.clear(); } catch { /* nicht verfügbar */ }
  if (globalThis.caches) {
    for (const k of await caches.keys()) if (k.startsWith('comeback-')) await caches.delete(k);
  }
  if (navigator.serviceWorker) {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  }
  if (reload) location.replace(`${location.pathname}#/heute`);
}

export async function wipeEverything() {
  const go = await ask({
    title: 'Alle Daten löschen?',
    text: 'Gelöscht werden alle Einträge, Fotos, Trainingspläne, Einstellungen, der Papierkorb, der Datentresor sowie API-Schlüssel und Proxy-Zugang – endgültig, ohne Papierkorb.\n\n'
      + 'Nicht gelöscht werden können: Backup-Dateien, die du gespeichert hast (Dateien-App, iCloud, Mail), kopierte oder geteilte Texte, Fotos in deiner Mediathek und iPhone-Gerätebackups.',
    ok: 'Weiter',
    danger: true,
  });
  if (!go) return false;
  const word = await askText({
    title: 'Wirklich alles löschen?',
    text: `Zur Bestätigung „${CONFIRM_WORD}“ eintippen. Das lässt sich nicht rückgängig machen.`,
    label: 'Bestätigung',
    ok: 'Endgültig löschen',
    danger: true,
  });
  if (word == null) return false;
  if (word.trim().toUpperCase() !== CONFIRM_WORD) {
    await info({ title: 'Nicht gelöscht', text: 'Das Bestätigungswort stimmte nicht. Es wurde nichts gelöscht.' });
    return false;
  }
  try {
    await wipeAll();
  } catch (err) {
    await info({ title: 'Löschen nicht möglich', text: err.message });
    return false;
  }
  return true;
}
