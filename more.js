// Mehr: Wochen-Check, Berichte, Backup/Export, Link zum Gesundheitsdaten-Import, Profil, Hinweise.

import {
  S, setMeta, listTrash, restoreFromTrash, deleteFromTrash, emptyTrash, TRASH_DAYS, TRASH_KIND,
} from './store.js';
import {
  $, esc, isoDate, download, copyText, toast, fmtDate, fmtNum, daysBetween, busy,
} from './utils.js';
import {
  physioReport, claudeSummary, nutritionSummary, csvDays, csvTraining, csvWeights, csvNutrition, csvPhysio,
} from './reports.js';
import {
  exportBackup, readBackup, restoreBackup, undoRestore, getSnapshot, backupDue, hasUserData, BACKUP_EVERY, LABEL,
} from './backup.js';
import {
  DISCLAIMER, ask, info, askPassword, openSheet,
} from './common.js';
import * as vault from './vault.js';
import { wipeEverything } from './wipe.js';

let root;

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

  const every = S.meta.backupEvery ?? 14;
  const due = backupDue({ lastBackup: lb, every, hasData: hasUserData() });
  const snap = await getSnapshot().catch(() => null);
  const trashN = (await listTrash().catch(() => [])).length;

  const theme = document.documentElement.dataset.theme || 'dark';
  const vs = await vault.status().catch(() => ({ enabled: false }));
  root.innerHTML = `
  <a class="card linkcard" href="#/woche">⚖️ Wochen-Check: Gewicht ›</a>

  <section class="card">
    <h3>Darstellung</h3>
    <div class="seg" id="theme">
      <button class="chip ${theme === 'dark' ? 'on' : ''}" data-set-theme="dark" aria-pressed="${theme === 'dark'}">🌙 Dunkel</button>
      <button class="chip ${theme === 'light' ? 'on' : ''}" data-set-theme="light" aria-pressed="${theme === 'light'}">☀️ Hell</button>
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

  <section class="card" id="backup">
    <h3>Datensicherung</h3>
    <p class="bk-status ${due ? 'due' : 'fine'}">${lb ? `Letztes Backup: ${esc(fmtDate(lb))} (${ago(daysBetween(lb, isoDate()))})${due ? ' – Zeit für ein neues.' : ''}` : `Noch kein Backup gemacht${due ? ' – bitte jetzt eines erstellen.' : '.'}`}</p>
    <p class="muted small">${esc(storage)} Die Daten liegen nur in diesem Browser. Wird Safari-Speicher gelöscht oder das Gerät verloren, hilft nur ein Backup.</p>
    <span class="lbl">Erinnerung</span>
    <div class="seg" id="bkEvery">${BACKUP_EVERY.map((d) => `<button class="chip ${every === d ? 'on' : ''}" data-every="${d}">${d ? `alle ${d} Tage` : 'aus'}</button>`).join('')}</div>
    <label class="check"><input type="checkbox" id="withPhotos" checked> Fotos mitsichern (Nährwerte werden immer gesichert)</label>
    <label class="check"><input type="checkbox" id="encrypt"> Mit Passwort verschlüsseln <span class="muted small">– sinnvoll, wenn die Datei in iCloud, Mail oder auf fremden Geräten liegt</span></label>
    <button class="btn block" id="exportJson">Backup speichern</button>
    <p class="muted tiny">Enthält alle Einträge, Pläne, Einstellungen und Profil – nie den API-Schlüssel. Mit Prüfsumme, damit Beschädigungen beim Einlesen auffallen.</p>

    <label class="lbl" for="importJson">Backup wiederherstellen</label>
    <input type="file" id="importJson" accept="application/json,.json">
    <p class="muted tiny">Die Datei wird zuerst geprüft und als Vorschau gezeigt. Erst nach Bestätigung werden die Daten ersetzt – in einem Schritt, der aktuelle Stand wird vorher als Sicherheitskopie aufbewahrt.</p>
    ${snap ? `<div class="bk-snap"><b>Sicherheitskopie vorhanden</b><span class="small muted">Stand vor der Wiederherstellung am ${esc(fmtDate(isoDate(new Date(snap.deletedAt))))}: ${esc(countsText(snap.counts))}</span><button class="btn ghost sm" id="undoRestore">Wiederherstellung rückgängig machen</button></div>` : ''}

    <span class="lbl">Export als Tabelle (CSV)</span>
    <div class="row wrap">
      <button class="btn ghost sm" data-csv="tage">CSV Tage</button>
      <button class="btn ghost sm" data-csv="training">CSV Training</button>
      <button class="btn ghost sm" data-csv="gewicht">CSV Gewicht</button>
      <button class="btn ghost sm" data-csv="ernaehrung">CSV Ernährung</button>
      <button class="btn ghost sm" data-csv="physio">CSV Physio</button>
    </div>
  </section>

  ${privacyCard(vs)}

  <a class="card linkcard" href="#/papierkorb">🗑️ Papierkorb${trashN ? ` (${trashN})` : ''} – gelöschte Einträge ${TRASH_DAYS} Tage zurückholen ›</a>

  <a class="card linkcard" href="#/import">⌚ Gesundheitsdaten importieren (Apple Health, Garmin, CSV) ›</a>

  <section class="card">
    <h3>Profil-Text für Claude</h3>
    <textarea id="profile" rows="7" aria-label="Profil-Text für Claude">${esc(S.meta.profile || '')}</textarea>
    <button class="btn ghost sm" id="saveProfile">Profil speichern</button>
  </section>

  <section class="card">
    <h3>Wichtig</h3>
    <p class="small">${esc(DISCLAIMER)}</p>
    <p class="small muted">Alle Daten bleiben lokal auf diesem Gerät (kein Login, kein Server). Leere Felder bleiben leer und werden nicht mitgerechnet.</p>
  </section>`;
  bind();
  bindPrivacy(vs);
}

// =====================================================================
// Papierkorb
// =====================================================================
function trashLine(t) {
  const it = t.item || {};
  const d = it.date || it.week;
  const what = {
    session: () => `${it.name || 'Training'}${it.duration ? ` · ${it.duration} min` : ''}${it.exercises?.length ? ` · ${it.exercises.length} Übungen` : ''}`,
    meal: () => `${it.type || 'Mahlzeit'}${it.desc ? ` · ${it.desc.slice(0, 50)}` : ''}${t.photo ? ' · mit Foto' : ''}`,
    physio: () => `${it.type || 'Physio'}${it.note ? ` · ${String(it.note).slice(0, 50)}` : ''}`,
    week: () => `${fmtNum(it.weight, 1)} kg`,
  }[t.kind]?.() || '';
  return { kind: TRASH_KIND[t.kind] || t.kind, date: d ? fmtDate(d) : '', what };
}

export async function renderTrash(el) {
  const list = await listTrash();
  const box = document.createElement('div');
  el.replaceChildren(box);
  const left = (t) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(t.deletedAt).getTime()) / 864e5));
  box.innerHTML = `
    <section class="card">
      <h3>Papierkorb</h3>
      <p class="small muted">Gelöschte Trainings, Mahlzeiten (mit Foto), Physio-Einträge und Wochen-Gewichte bleiben hier ${TRASH_DAYS} Tage und lassen sich zurückholen. Danach werden sie endgültig entfernt. Der Papierkorb liegt nur auf diesem Gerät und ist nicht im Backup.</p>
    </section>
    ${list.length ? `<section class="card"><ul class="trash-list">${list.map((t) => {
      const l = trashLine(t);
      return `<li data-id="${t.id}">
        <div class="grow"><b>${esc(l.kind)}</b> <span class="muted small">${esc(l.date)}</span><div class="small">${esc(l.what)}</div>
        <div class="tiny muted">gelöscht ${esc(fmtDate(isoDate(new Date(t.deletedAt))))} · noch ${left(t)} Tage</div></div>
        <div class="trash-btns"><button class="btn sm" data-restore>Zurückholen</button><button class="x" data-purge aria-label="Endgültig löschen">×</button></div>
      </li>`;
    }).join('')}</ul>
    <button class="btn danger block" id="emptyTrash">Papierkorb leeren (${list.length})</button></section>`
    : '<section class="card"><div class="chart-empty">Der Papierkorb ist leer.</div></section>'}`;

  box.addEventListener('click', async (e) => {
    const li = e.target.closest('li[data-id]');
    const id = li && Number(li.dataset.id);
    if (e.target.closest('[data-restore]')) {
      try {
        const t = await restoreFromTrash(id);
        toast(`${TRASH_KIND[t?.kind] || 'Eintrag'} zurückgeholt`);
      } catch (err) {
        await info({ title: 'Zurückholen nicht möglich', text: err.message });
      }
      renderTrash(el);
    } else if (e.target.closest('[data-purge]')) {
      if (!await ask({ title: 'Endgültig löschen?', text: 'Dieser Eintrag lässt sich danach nicht mehr zurückholen.', ok: 'Endgültig löschen', danger: true })) return;
      await deleteFromTrash(id);
      renderTrash(el);
    } else if (e.target.closest('#emptyTrash')) {
      if (!await ask({ title: 'Papierkorb leeren?', text: `${list.length} Einträge werden endgültig gelöscht und lassen sich nicht mehr zurückholen.`, ok: 'Endgültig löschen', danger: true })) return;
      await emptyTrash();
      toast('Papierkorb geleert');
      renderTrash(el);
    }
  });
}

// =====================================================================
// Datenschutz: Datentresor, Sperre, alles löschen
// =====================================================================
function privacyCard(vs) {
  return `<section class="card" id="privacy">
    <h3>Datenschutz &amp; Sperre</h3>
    ${vs.enabled ? `
      <p class="ok-text small">🔒 Datentresor ist eingeschaltet – alle Einträge, Fotos und Einstellungen sind auf diesem Gerät verschlüsselt (AES-256).</p>
      <span class="lbl">Automatisch sperren nach</span>
      <div class="seg" id="lockMin">${vault.LOCK_CHOICES.map((m) => `<button class="chip ${vs.lockMin === m ? 'on' : ''}" data-min="${m}">${m} min</button>`).join('')}</div>
      <p class="muted tiny">Gilt für Zeit ohne Bedienung und für Zeit im Hintergrund. Beim Öffnen der App wird immer nach dem Passwort gefragt.</p>
      <div class="row wrap gap-top">
        <button class="btn sm" id="lockNow">Jetzt sperren</button>
        <button class="btn ghost sm" id="pwChange">Passwort ändern</button>
        <button class="btn ghost sm" id="newCode">Neuer Wiederherstellungscode</button>
        <button class="btn ghost sm" id="vaultOff">Tresor ausschalten</button>
      </div>`
    : `
      <p class="small">Deine Daten liegen unverschlüsselt in diesem Browser. Mit dem <b>Datentresor</b> werden alle Einträge, Fotos und Einstellungen (auch der API-Schlüssel) auf dem Gerät verschlüsselt. Die App fragt dann beim Öffnen und nach einer Pause nach deinem Passwort.</p>
      <p class="muted tiny">Du bekommst zusätzlich einen Wiederherstellungscode. Ohne Passwort <b>und</b> Code sind die Daten nicht mehr zu öffnen. Mach vorher ein Backup.</p>
      <button class="btn block" id="vaultOn">Datentresor einschalten …</button>`}
    <p class="muted tiny">Beim Wechsel in den Hintergrund wird der Bildschirminhalt abgedeckt, damit er nicht im App-Umschalter erscheint.</p>
    <details class="gap-top"><summary class="small">Alle Daten löschen</summary>
      <p class="small">Setzt die App auf diesem Gerät vollständig zurück: alle Einträge, Fotos, Einstellungen, Papierkorb, Tresor, API-Schlüssel, Offline-Kopie. Vorher wird zweimal nachgefragt.</p>
      <button class="btn danger sm" id="wipeAll">Alle Daten auf diesem Gerät löschen …</button>
    </details>
  </section>`;
}

function codeSheet(code, { title, intro, confirmText }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const sheet = openSheet({
      title,
      html: `
        <p class="small">${esc(intro)}</p>
        <p class="rc-code" aria-label="Wiederherstellungscode">${esc(code)}</p>
        <div class="row wrap"><button class="btn ghost sm" id="rcCopy">Kopieren</button></div>
        <p class="muted tiny">Am besten im Passwort-Manager oder auf Papier aufbewahren – nicht im Klartext in Notizen oder Fotos. Der Code wird nur jetzt angezeigt.</p>
        <label class="check"><input type="checkbox" id="rcOk"> Ich habe den Code sicher notiert</label>
        <div class="row wrap gap-top"><button class="btn solid" id="rcGo" disabled>${esc(confirmText)}</button><button class="btn ghost" data-close>Abbrechen</button></div>`,
      bind: (body, close) => {
        $('#rcCopy', body).addEventListener('click', () => copyText(code));
        $('#rcOk', body).addEventListener('change', (e) => { $('#rcGo', body).disabled = !e.target.checked; });
        $('#rcGo', body).addEventListener('click', () => { finish(true); close(); });
      },
    });
    // Schließen ohne Bestätigen (Abbrechen, Hintergrund, Wischen) = nein
    const obs = new MutationObserver(() => { if (!document.querySelector('.sheet-wrap')) { obs.disconnect(); finish(false); } });
    if (sheet !== null) obs.observe(document.body, { childList: true });
    else finish(false);
  });
}

function bindPrivacy(vs) {
  $('#wipeAll', root)?.addEventListener('click', () => wipeEverything());
  $('#vaultOn', root)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = await askPassword({
      confirm: true,
      title: 'Datentresor einschalten',
      text: 'Wähle ein Passwort für diese App. Es wird nirgends gespeichert. Nimm kein Passwort, das du woanders benutzt.',
      ok: 'Weiter',
    });
    if (pw == null) return;
    const code = (await import('./crypto.js')).newRecoveryCode();
    if (!await codeSheet(code, { title: 'Dein Wiederherstellungscode', intro: 'Mit diesem Code kommst du an deine Daten, falls du das Passwort vergisst.', confirmText: 'Jetzt verschlüsseln' })) return;
    await busy(btn, async () => {
      try {
        await vault.enable(pw, code);
        toast('Datentresor eingeschaltet – Daten verschlüsselt');
      } catch (err) {
        await info({ title: 'Einschalten fehlgeschlagen', text: `${err.message}\nDeine Daten wurden nicht verändert.` });
      }
    });
    draw();
  });
  if (!vs.enabled) return;
  $('#lockMin', root).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-min]');
    if (!b) return;
    await vault.setLockMinutes(Number(b.dataset.min));
    toast(`Sperre nach ${b.dataset.min} min – gilt ab dem nächsten Öffnen`);
    draw();
  });
  $('#lockNow', root).addEventListener('click', () => vault.lockNow());
  $('#pwChange', root).addEventListener('click', async () => {
    const cur = await askPassword({ title: 'Passwort ändern', text: 'Zuerst das aktuelle Passwort.', ok: 'Weiter' });
    if (cur == null) return;
    const next = await askPassword({ confirm: true, title: 'Neues Passwort', text: 'Das neue Passwort für diese App.', ok: 'Ändern' });
    if (next == null) return;
    try {
      await vault.changePassword(cur, next);
      toast('Passwort geändert');
    } catch (err) {
      await info({ title: 'Nicht geändert', text: err.message });
    }
  });
  $('#newCode', root).addEventListener('click', async () => {
    const pw = await askPassword({ title: 'Neuer Wiederherstellungscode', text: 'Der alte Code wird ungültig. Bitte Passwort eingeben.', ok: 'Weiter' });
    if (pw == null) return;
    try {
      const code = await vault.newCode(pw);
      await codeSheet(code, { title: 'Neuer Wiederherstellungscode', intro: 'Der alte Code gilt ab sofort nicht mehr.', confirmText: 'Fertig' });
    } catch (err) {
      await info({ title: 'Nicht möglich', text: err.message });
    }
  });
  $('#vaultOff', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = await askPassword({ title: 'Tresor ausschalten?', text: 'Alle Daten werden wieder unverschlüsselt auf dem Gerät gespeichert. Bitte Passwort eingeben.', ok: 'Ausschalten' });
    if (pw == null) return;
    await busy(btn, async () => {
      try {
        await vault.disable(pw);
        toast('Datentresor ausgeschaltet');
      } catch (err) {
        await info({ title: 'Nicht ausgeschaltet', text: `${err.message}\nDeine Daten wurden nicht verändert.` });
      }
    });
    draw();
  });
}

const ago = (n) => (n <= 0 ? 'heute' : n === 1 ? 'gestern' : `vor ${n} Tagen`);

const countsText = (c = {}) => Object.entries(LABEL).filter(([k]) => c[k]).map(([k, l]) => `${c[k]} ${l}`).join(', ') || 'keine Einträge';

/** Vorschau vor dem Wiederherstellen: was ist drin, was wird ersetzt, ist die Datei in Ordnung? */
function showRestorePreview(name, { data, report }) {
  const now = {
    days: Object.keys(S.days).length, sessions: S.sessions.length, templates: S.templates.length, weeks: Object.keys(S.weeks).length,
    progressions: S.progressions.length, meals: S.meals.length, physio: S.physio.length,
  };
  const blocked = report.errors.length > 0;
  const chk = { ok: '✓ Prüfsumme stimmt – Datei unverändert', missing: 'Ohne Prüfsumme (ältere Sicherung)', mismatch: '✗ Prüfsumme stimmt nicht' }[report.checksum];
  const rows = Object.entries(LABEL).map(([k, l]) => `<tr><td>${l}</td><td class="num">${report.counts[k] ?? 0}</td><td class="num muted">${k === 'photos' ? '–' : now[k] ?? 0}</td></tr>`).join('');
  openSheet({
    title: 'Backup prüfen',
    html: `
      <p class="small"><b>${esc(name)}</b><br>${report.exportedAt ? `Erstellt am ${esc(fmtDate(isoDate(new Date(report.exportedAt))))}` : 'Erstellungsdatum unbekannt'}${report.encrypted ? ' · 🔒 verschlüsselt' : ''}</p>
      <p class="small ${report.checksum === 'ok' ? 'ok-text' : report.checksum === 'mismatch' ? 'bad-text' : 'muted'}">${chk}</p>
      <table class="simple bk-table"><thead><tr><th>Bereich</th><th class="num">im Backup</th><th class="num">jetzt</th></tr></thead><tbody>${rows}</tbody></table>
      ${report.errors.length ? `<div class="card alert"><b>Wiederherstellen nicht möglich</b><ul class="plain">${report.errors.map((x) => `<li class="small">${esc(x)}</li>`).join('')}</ul><p class="small">Deine Daten auf diesem Gerät bleiben unverändert. Versuche eine andere Sicherung.</p></div>` : ''}
      ${report.warnings.length ? `<div class="card hint"><b>Hinweise</b><ul class="plain">${report.warnings.map((x) => `<li class="small">${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${blocked ? '' : `<p class="small">Alle Daten auf diesem Gerät werden durch das Backup <b>ersetzt</b>. Der jetzige Stand wird vorher als Sicherheitskopie aufbewahrt und lässt sich unter Mehr → Datensicherung zurückholen. Dein API-Schlüssel bleibt erhalten.</p>`}
      <div class="row wrap gap-top">
        ${blocked ? '' : '<button class="btn danger solid" id="doRestore">Jetzt wiederherstellen</button>'}
        <button class="btn ghost" data-close>${blocked ? 'Schließen' : 'Abbrechen'}</button>
      </div>`,
    bind: (body, close) => {
      $('#doRestore', body)?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
        try {
          await restoreBackup(data);
          close();
          toast('Backup wiederhergestellt');
          location.hash = '#/heute';
        } catch (err) {
          await info({ title: 'Wiederherstellen fehlgeschlagen', text: `${err.message}\nDeine bisherigen Daten wurden nicht verändert.` });
        }
      }));
    },
  });
}

function outBox(text, id, printable) {
  return `<textarea class="report" rows="12" readonly id="${id}">${esc(text)}</textarea>
    <div class="row wrap"><button class="btn sm" data-copy="${id}">Kopieren</button>
    ${printable ? '<button class="btn ghost sm" id="print">Als PDF (Drucken)</button>' : ''}</div>`;
}

function bind() {
  $('#theme', root).addEventListener('click', (e) => {
    const t = e.target.closest('[data-set-theme]')?.dataset.setTheme;
    if (!t) return;
    localStorage.setItem('theme', t);
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#f2f2f7' : '#0a0b10';
    root.querySelectorAll('#theme .chip').forEach((b) => { b.classList.toggle('on', b.dataset.setTheme === t); b.setAttribute('aria-pressed', b.dataset.setTheme === t); });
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

  $('#bkEvery', root).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-every]');
    if (!b) return;
    await setMeta('backupEvery', Number(b.dataset.every));
    toast(Number(b.dataset.every) ? `Erinnerung alle ${b.dataset.every} Tage` : 'Backup-Erinnerung aus');
    draw();
  });
  $('#exportJson', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    let password = null;
    if ($('#encrypt', root).checked) {
      password = await askPassword({
        confirm: true,
        title: 'Backup verschlüsseln',
        text: 'Ohne dieses Passwort kann niemand die Sicherung öffnen – auch du nicht. Es wird nirgends gespeichert.\nBitte sicher notieren, z. B. im Passwort-Manager.',
        ok: 'Verschlüsseln',
      });
      if (password == null) return;
    }
    await busy(btn, async () => {
      try {
        const { text, filename } = await exportBackup({ withPhotos: $('#withPhotos', root).checked, password });
        download(filename, text, 'application/json');
        toast(password ? 'Verschlüsseltes Backup erstellt' : 'Backup erstellt');
      } catch (err) {
        await info({ title: 'Backup fehlgeschlagen', text: `${err.message}\nEs wurde nichts verändert. Tipp: ohne Fotos versuchen, falls der Speicher knapp ist.` });
      }
    });
    draw();
  });
  $('#undoRestore', root)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; // nach dem await ist currentTarget nicht mehr gesetzt
    if (!await ask({ title: 'Wiederherstellung rückgängig machen?', text: 'Der Stand vor der letzten Wiederherstellung wird zurückgeholt. Alles, was seitdem eingetragen wurde, wird dabei ersetzt.', ok: 'Zurückholen', danger: true })) return;
    await busy(btn, async () => {
      try {
        await undoRestore();
        toast('Früherer Stand zurückgeholt');
        location.hash = '#/heute';
      } catch (err) {
        await info({ title: 'Nicht möglich', text: `${err.message}\nDeine Daten wurden nicht verändert.` });
      }
    });
  });
  root.querySelectorAll('[data-csv]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.csv;
    const content = { tage: csvDays, training: csvTraining, gewicht: csvWeights, ernaehrung: csvNutrition, physio: csvPhysio }[k]();
    download(`comeback-${k}-${isoDate()}.csv`, content, 'text/csv;charset=utf-8');
  }));
  $('#importJson', root).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let res = null;
    try {
      const text = await f.text();
      for (;;) {
        try {
          res = await readBackup(text, () => askPassword({ title: 'Verschlüsselte Sicherung', text: `„${f.name}“ ist mit einem Passwort geschützt.`, ok: 'Öffnen' }));
          break;
        } catch (err) {
          if (err.code === 'password' && await ask({ title: 'Öffnen nicht möglich', text: err.message, ok: 'Nochmal versuchen' })) continue;
          throw err;
        }
      }
    } catch (err) {
      await info({ title: 'Sicherung kann nicht verwendet werden', text: `${err.message}\nDeine Daten auf diesem Gerät wurden nicht verändert.` });
      return;
    }
    if (res) showRestorePreview(f.name, res);
  });

  $('#saveProfile', root).addEventListener('click', async () => {
    await setMeta('profile', $('#profile', root).value.trim());
    toast('Profil gespeichert');
  });
}
