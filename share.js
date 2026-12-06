// „Tag an Claude schicken“: Tageszusammenfassung als Text + Essensfotos.
// iPhone: über das Teilen-Menü (Claude-App auswählen) – nur so kommen Text UND Bilder zusammen an.
// Der Text liegt zusätzlich in der Zwischenablage, falls eine App beim Teilen nur die Bilder übernimmt.

import { getPhoto } from './store.js';
import {
  esc, isoDate, fmtDate, toast, copyText, download,
} from './utils.js';
import { daySummary } from './reports.js';
import { mealsOf } from './nutrition.js';

export function shareCardHtml(date) {
  const n = mealsOf(date).filter((m) => m.photoId != null).length;
  const when = date === isoDate() ? 'heute' : fmtDate(date, { weekday: 'long' });
  return `<section class="card share-card">
    <h3>Tag an Claude schicken</h3>
    <p class="muted small">Zusammenfassung von ${esc(when)}: Knie, Erholung, Training und Essen${n ? ` – mit ${n} ${n === 1 ? 'Essensfoto' : 'Essensfotos'}` : ''}.</p>
    <button class="btn block" data-share>✨ Zusammenfassung${n ? ' + Fotos' : ''} an Claude</button>
    <button class="btn ghost block gap-top" data-copytext>📋 Nur Text kopieren</button>
    <p class="muted small">${n ? 'Im Teilen-Menü die Claude-App wählen. Der Text liegt zusätzlich in der Zwischenablage – fehlt er in Claude, einfach einfügen.' : 'Im Teilen-Menü die Claude-App wählen, oder Text kopieren und in Claude einfügen.'}</p>
  </section>`;
}

/** Fotos des Tages als Dateien (in der Reihenfolge der Mahlzeiten) */
async function loadFiles(date) {
  const files = [];
  const ids = [];
  for (const m of mealsOf(date)) {
    if (m.photoId == null) continue;
    const p = await getPhoto(m.photoId);
    if (!p?.blob) continue;
    const type = p.blob.type || 'image/jpeg';
    const name = `${date}_Foto${files.length + 1}_${(m.type || 'Mahlzeit').replace(/[^\wäöüÄÖÜß]/g, '')}.${type.includes('png') ? 'png' : 'jpg'}`;
    files.push(new File([p.blob], name, { type }));
    ids.push(m.id);
  }
  return { files, ids };
}

export function bindShare(el, date) {
  // Fotos vorab laden: iOS öffnet das Teilen-Menü nur direkt beim Tippen, nicht nach langem Warten
  let photos = { files: [], ids: [] };
  const ready = loadFiles(date).then((p) => { photos = p; }).catch(() => {});

  el.querySelector('[data-share]')?.addEventListener('click', async () => {
    const { files, ids } = photos;
    const withFiles = files.length > 0 && !!navigator.canShare?.({ files });
    const text = daySummary(date, withFiles ? ids : []);
    if (navigator.share && (withFiles || !files.length)) {
      navigator.clipboard?.writeText(text).catch(() => {});
      try {
        await navigator.share(withFiles ? { text, files } : { text });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return; // Teilen abgebrochen
      }
    }
    // Ohne Teilen-Menü (z. B. manche PC-Browser): Text kopieren, Fotos als Dateien speichern
    await ready;
    const t2 = daySummary(date, photos.ids);
    await copyText(t2);
    if (photos.files.length) {
      photos.files.forEach((f) => download(f.name, f));
      toast(`Text kopiert · ${photos.files.length} ${photos.files.length === 1 ? 'Foto' : 'Fotos'} gespeichert – in Claude einfügen und anhängen`);
    }
  });

  el.querySelector('[data-copytext]')?.addEventListener('click', () => copyText(daySummary(date)));
}
