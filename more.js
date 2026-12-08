// Mehr: Wochen-Check, Berichte, Backup/Export, Garmin-Import, Profil, Hinweise.

import { S, setMeta } from './store.js';
import {
  $, esc, isoDate, download, copyText, toast, fmtDate, daysBetween,
} from './utils.js';
import {
  physioReport, claudeSummary, nutritionSummary, exportJson, importJson, csvDays, csvTraining, csvWeights, csvNutrition, csvPhysio, garminPreview, garminApply,
} from './reports.js';
import { DISCLAIMER } from './common.js';

let root;
let garmin = null;

export function render(el) {
  root = el;
  draw();
}

async function draw() {
  const lb = S.meta.lastBackup;
  let storage = '';
  try {
    const persisted = await navigator.storage?.persisted?.();
    const est = await navigator.storage?.estimate?.();
    storage = `${est ? `Belegt: ${(est.usage / 1048576).toFixed(1)} MB. ` : ''}${persisted ? 'Speicher ist als dauerhaft markiert.' : 'Speicher nicht dauerhaft markiert – regelmäßig Backups machen.'}`;
  } catch { /* nicht unterstützt */ }

  const theme = document.documentElement.dataset.theme || 'dark';
  root.innerHTML = `
  <a class="card linkcard" href="#/woche">⚖️ Wochen-Check: Gewicht ›</a>

  <section class="card">
    <h3>Darstellung</h3>
    <div class="seg" id="theme">
      <button class="chip ${theme === 'dark' ? 'on' : ''}" data-theme="dark">🌙 Dunkel</button>
      <button class="chip ${theme === 'light' ? 'on' : ''}" data-theme="light">☀️ Hell</button>
    </div>
  </section>

  <section class="card">
    <h3>Physio-Bericht (14 Tage)</h3>
    <p class="muted small">Ampel-Verlauf, Einheiten, Steigerungen, Auffälligkeiten.</p>
    <div class="row wrap"><button class="btn sm" id="physio">Erstellen</button></div>
    <div id="physioOut"></div>
  </section>

  <section class="card">
    <h3>Für Claude zusammenfassen</h3>
    <p class="muted small">Kompakter Text zum Einfügen in den Chat mit Claude.</p>
    <div class="row wrap"><button class="btn sm" data-cl="2">Letzte 2 Wochen</button><button class="btn sm" data-cl="4">Letzte 4 Wochen</button></div>
    <div id="claudeOut"></div>
  </section>

  <section class="card">
    <h3>Nur Essen für Claude</h3>
    <p class="muted small">Alle getrackten Mahlzeiten mit geschätzten Nährwerten – ohne Knie-, Trainings- und Garmin-Daten. Wird direkt kopiert.</p>
    <div class="row wrap"><button class="btn sm" data-food="1">Letzte Woche</button><button class="btn sm" data-food="2">2 Wochen</button><button class="btn sm" data-food="4">4 Wochen</button></div>
    <div id="foodOut"></div>
  </section>

  <section class="card">
    <h3>Backup & Export</h3>
    <p class="muted small">${lb ? `Letztes JSON-Backup: ${esc(fmtDate(lb))} (vor ${daysBetween(lb, isoDate())} Tagen)` : 'Noch kein Backup gemacht.'} ${esc(storage)}</p>
    <label class="check"><input type="checkbox" id="withPhotos" checked> Essensfotos mitsichern (Nährwerte werden immer gesichert)</label>
    <button class="btn block" id="exportJson">Komplett-Backup (JSON) speichern</button>
    <div class="row wrap gap-top">
      <button class="btn ghost sm" data-csv="tage">CSV Tage</button>
      <button class="btn ghost sm" data-csv="training">CSV Training</button>
      <button class="btn ghost sm" data-csv="gewicht">CSV Gewicht</button>
      <button class="btn ghost sm" data-csv="ernaehrung">CSV Ernährung</button>
      <button class="btn ghost sm" data-csv="physio">CSV Physio</button>
    </div>
    <label class="lbl">Backup wiederherstellen (ersetzt alle Daten auf diesem Gerät)</label>
    <input type="file" id="importJson" accept="application/json,.json">
  </section>

  <section class="card">
    <h3>Garmin-CSV importieren <span class="muted small">experimentell</span></h3>
    <p class="muted small">CSV-Export aus Garmin Connect (z. B. Schlaf, HRV, Ruhepuls, Stress). Erkannte Spalten füllen nur leere Felder – vorhandene Einträge werden nicht überschrieben.</p>
    <input type="file" id="garminFile" accept=".csv,text/csv">
    <div id="garminOut"></div>
  </section>

  <section class="card">
    <h3>Profil-Text für Claude</h3>
    <textarea id="profile" rows="7">${esc(S.meta.profile || '')}</textarea>
    <button class="btn ghost sm" id="saveProfile">Profil speichern</button>
  </section>

  <section class="card">
    <h3>Wichtig</h3>
    <p class="small">${esc(DISCLAIMER)}</p>
    <p class="small muted">Alle Daten bleiben lokal auf diesem Gerät (kein Login, kein Server). Leere Felder bleiben leer und werden nicht mitgerechnet.</p>
  </section>`;
  bind();
}

function outBox(text, id, printable) {
  return `<textarea class="report" rows="12" readonly id="${id}">${esc(text)}</textarea>
    <div class="row wrap"><button class="btn sm" data-copy="${id}">Kopieren</button>
    ${printable ? '<button class="btn ghost sm" id="print">Als PDF (Drucken)</button>' : ''}</div>`;
}

function bind() {
  $('#theme', root).addEventListener('click', (e) => {
    const t = e.target.closest('[data-theme]')?.dataset.theme;
    if (!t) return;
    localStorage.setItem('theme', t);
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#f2f2f7' : '#0a0b10';
    root.querySelectorAll('#theme .chip').forEach((b) => b.classList.toggle('on', b.dataset.theme === t));
  });
  $('#physio', root).addEventListener('click', () => {
    const text = physioReport();
    $('#physioOut', root).innerHTML = outBox(text, 'physioText', true);
    $('#print', root).addEventListener('click', () => {
      const pr = $('#print');
      pr.innerHTML = `<pre>${esc(text)}</pre>`;
      window.print();
    });
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) copyText($(`#${b.dataset.copy}`, root).value);
  });
  root.querySelectorAll('[data-cl]').forEach((b) => b.addEventListener('click', () => {
    $('#claudeOut', root).innerHTML = outBox(claudeSummary(Number(b.dataset.cl)), 'claudeText', false);
  }));
  root.querySelectorAll('[data-food]').forEach((b) => b.addEventListener('click', () => {
    const text = nutritionSummary(Number(b.dataset.food));
    $('#foodOut', root).innerHTML = outBox(text, 'foodText', false);
    copyText(text);
  }));

  $('#exportJson', root).addEventListener('click', async () => {
    const json = await exportJson($('#withPhotos', root).checked);
    download(`comeback-backup-${isoDate()}.json`, json, 'application/json');
    toast('Backup erstellt');
    draw();
  });
  root.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.csv;
    const content = { tage: csvDays, training: csvTraining, gewicht: csvWeights, ernaehrung: csvNutrition, physio: csvPhysio }[k]();
    download(`comeback-${k}-${isoDate()}.csv`, content, 'text/csv;charset=utf-8');
  }));
  $('#importJson', root).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!confirm('Backup wiederherstellen? Alle aktuellen Daten auf diesem Gerät werden ersetzt.')) { e.target.value = ''; return; }
    try {
      await importJson(await f.text());
      toast('Backup wiederhergestellt');
      location.hash = '#/heute';
    } catch (err) {
      alert(`Import fehlgeschlagen: ${err.message}`);
    }
  });

  $('#garminFile', root).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const out = $('#garminOut', root);
    try {
      garmin = garminPreview(await f.text());
      const cols = Object.entries(garmin.columns).map(([k, h]) => `${k} ← „${esc(h)}“`).join('<br>');
      out.innerHTML = `<p class="small">Erkannte Spalten:<br>${cols}</p>
        <p class="small">${garmin.records.length} Tage mit Werten (${esc(garmin.records[0]?.date || '')} … ${esc(garmin.records.at(-1)?.date || '')}).</p>
        <button class="btn sm" id="garminGo">Leere Felder auffüllen</button>`;
      $('#garminGo', root).addEventListener('click', async () => {
        const n = await garminApply(garmin.records);
        out.innerHTML = `<p class="small">${n} Werte übernommen.</p>`;
      });
    } catch (err) {
      out.innerHTML = `<p class="small">Konnte die Datei nicht lesen: ${esc(err.message)}</p>`;
    }
  });

  $('#saveProfile', root).addEventListener('click', async () => {
    await setMeta('profile', $('#profile', root).value.trim());
    toast('Profil gespeichert');
  });
}
