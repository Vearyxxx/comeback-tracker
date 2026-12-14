// Einstieg: Daten laden, Router, Service Worker.

import { loadAll } from './store.js';
import { $, $$, esc, toast } from './utils.js';
import * as today from './today.js';
import * as training from './training.js';
import * as dashboard from './dashboard.js';
import * as phases from './phases.js';
import * as knee from './knee.js';
import * as week from './week.js';
import * as more from './more.js';
import * as nutrition from './nutrition.js';
import * as tstats from './trainstats.js';
import * as healthimport from './healthimport.js';
import * as calendar from './calendar.js';
import { renderPlan } from './plan.js';
import * as correlate from './correlate.js';
import * as timeline from './timeline.js';
import { applyCustomCats } from './workouts.js';
import * as vault from './vault.js';
import { wipeEverything } from './wipe.js';

// [Muster, Render-Funktion, aktiver Tab, Titel]
const ROUTES = [
  [/^heute(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => today.render(el, m[1]), 'heute', 'Comeback'],
  [/^training$/, (el) => training.renderList(el), 'training', 'Training'],
  [/^training\/neu\/(.+)$/, (el, m) => training.renderEditor(el, { tplId: decodeURIComponent(m[1]) }), 'training', 'Einheit eintragen'],
  [/^training\/(\d+)$/, (el, m) => training.renderEditor(el, { id: Number(m[1]) }), 'training', 'Einheit bearbeiten'],
  [/^training\/statistik$/, (el) => tstats.renderStats(el), 'training', 'Trainings-Statistik'],
  [/^uebung\/(.+)$/, (el, m) => tstats.renderExercise(el, decodeURIComponent(m[1])), 'training', 'Übung'],
  [/^kalender(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => calendar.render(el, m[1]), 'training', 'Kalender'],
  [/^plan$/, (el) => renderPlan(el), 'training', 'Trainingsplan'],
  [/^vorlagen$/, (el) => training.renderTemplates(el), 'training', 'Vorlagen'],
  [/^essen\/verlauf$/, (el) => nutrition.renderHistoryPage(el), 'essen', 'Ernährungs-Verlauf'],
  [/^essen(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => nutrition.render(el, m[1]), 'essen', 'Ernährung'],
  [/^verlauf$/, (el) => dashboard.render(el), 'verlauf', 'Verlauf'],
  [/^zeitachse$/, (el) => timeline.render(el), 'verlauf', 'Zeitachse'],
  [/^zusammenhaenge$/, (el) => correlate.render(el), 'verlauf', 'Zusammenhänge'],
  [/^knie$/, (el) => knee.render(el), 'reha', 'Reha'],
  [/^phasen$/, (el) => phases.render(el), 'reha', 'Phasen'],
  [/^woche$/, (el) => week.render(el), 'mehr', 'Wochen-Check'],
  [/^mehr$/, (el) => more.render(el), 'mehr', 'Berichte & Daten'],
  [/^import$/, (el) => healthimport.render(el), 'mehr', 'Daten importieren'],
  [/^papierkorb$/, (el) => more.renderTrash(el), 'mehr', 'Papierkorb'],
];

let lastPath = null;

function route() {
  const path = location.hash.replace(/^#\/?/, '') || 'heute';
  const hit = ROUTES.map((r) => [r, path.match(r[0])]).find(([, m]) => m);
  if (!hit) { location.hash = '#/heute'; return; }
  const [[, fn, tab, title], m] = hit;

  $$('.tabbar a').forEach((a) => {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('#title').textContent = title;
  document.title = `${title} · Comeback-Tracker`;

  // frischer Container pro Ansicht, damit keine alten Event-Listener hängen bleiben
  const el = document.createElement('div');
  // dezenter Übergang nur beim Wechsel der Ansicht, nicht beim Neuzeichnen derselben Seite
  if (path !== lastPath) el.className = 'view-enter';
  $('#view').replaceChildren(el);
  try {
    const res = fn(el, m);
    if (res && typeof res.then === 'function') res.catch((err) => showViewError(el, err));
  } catch (err) {
    showViewError(el, err);
  }
  const tabOf = (p) => p?.split('/')[0];
  if (tabOf(path) !== tabOf(lastPath) || !['heute', 'essen'].includes(tabOf(path))) window.scrollTo(0, 0);
  lastPath = path;
}

/** Verständliche Fehlerkarte statt leerer Seite; Daten bleiben unberührt. */
function showViewError(el, err) {
  console.error(err);
  el.innerHTML = `<section class="card alert" role="alert">
    <h3>Diese Ansicht konnte nicht angezeigt werden</h3>
    <p class="small">Deine gespeicherten Daten sind davon nicht betroffen.</p>
    <p class="small muted">Technischer Hinweis: ${esc(err?.message || String(err))}</p>
    <div class="row wrap gap-top">
      <button class="btn sm" data-reload>Neu laden</button>
      <a class="btn sm ghost" href="#/heute">Zu „Heute“</a>
    </div>
  </section>`;
  el.querySelector('[data-reload]').onclick = () => location.reload();
}

// Fehler außerhalb des Seitenaufbaus (z. B. nach dem Speichern) nicht still verschlucken
let lastErrToast = 0;
function onGlobalError(err) {
  console.error(err);
  if (Date.now() - lastErrToast < 4000) return;
  lastErrToast = Date.now();
  // Prüfmeldungen (validate.js) sind verständlich formuliert und enthalten keine Gesundheitsdaten
  toast(err?.name === 'ValidationError' ? err.message : 'Etwas ist schiefgelaufen. Bitte erneut versuchen.', 'error');
}

/**
 * Sperrbildschirm (nur bei eingeschaltetem Datentresor). Löst auf, sobald entsperrt ist.
 * Vor dem Entsperren ist nichts aus der Datenbank geladen – es gibt nichts anzuzeigen.
 */
function showLock() {
  document.documentElement.classList.add('locked');
  $('#title').textContent = 'Gesperrt';
  document.title = 'Comeback-Tracker';
  return new Promise((resolve) => {
    const draw = (withCode) => {
      $('#view').innerHTML = `<section class="card lock-card">
        <div class="lock-ico" aria-hidden="true">🔒</div>
        <h2>Daten gesperrt</h2>
        <p class="small muted">${withCode ? 'Gib deinen Wiederherstellungscode ein (Groß-/Kleinschreibung und Bindestriche egal).' : 'Deine Daten sind auf diesem Gerät verschlüsselt. Mit deinem Passwort entsperren.'}</p>
        <form id="lockForm" class="gap-top" autocomplete="off">
          <label class="lbl" for="lockPw">${withCode ? 'Wiederherstellungscode' : 'Passwort'}</label>
          <input id="lockPw" type="${withCode ? 'text' : 'password'}" ${withCode ? 'autocapitalize="characters" spellcheck="false"' : 'autocomplete="current-password"'} required>
          <p class="small bad-text" id="lockErr" role="alert" hidden></p>
          <button class="btn block gap-top" type="submit">Entsperren</button>
        </form>
        <button class="btn ghost sm gap-top" id="lockSwitch" type="button">${withCode ? 'Mit Passwort entsperren' : 'Passwort vergessen? Wiederherstellungscode verwenden'}</button>
        <details class="gap-top"><summary class="small muted">Weder Passwort noch Code?</summary>
          <p class="small">Ohne Passwort oder Code lassen sich die verschlüsselten Daten nicht mehr öffnen – auch nicht von jemand anderem. Du kannst alle Daten auf diesem Gerät löschen und danach ein Backup wiederherstellen.</p>
          <button class="btn danger sm" id="lockWipe" type="button">Alle Daten auf diesem Gerät löschen …</button>
        </details>
      </section>`;
      const inp = $('#lockPw');
      inp.focus();
      $('#lockSwitch').addEventListener('click', () => draw(!withCode));
      $('#lockWipe').addEventListener('click', () => wipeEverything());
      $('#lockForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.currentTarget.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.classList.add('is-busy');
        const ok = await vault.unlock(inp.value, { withCode }).catch(() => false);
        btn.disabled = false;
        btn.classList.remove('is-busy');
        if (ok) {
          inp.value = '';
          document.documentElement.classList.remove('locked');
          resolve();
          return;
        }
        const err = $('#lockErr');
        err.textContent = withCode ? 'Code falsch.' : 'Passwort falsch.';
        err.hidden = false;
        inp.select();
      });
    };
    draw(false);
  });
}

async function init() {
  window.addEventListener('error', (e) => onGlobalError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => onGlobalError(e.reason));
  try {
    const st = await vault.status();
    if (st.enabled && !st.unlocked) await showLock();
    await loadAll();
    applyCustomCats();
  } catch (err) {
    $('#view').innerHTML = `<section class="card alert" role="alert"><h3>Daten konnten nicht geöffnet werden</h3><p class="small">Die lokale Datenbank ließ sich nicht öffnen (${esc(err.message)}). Im privaten Modus von Safari funktioniert das nicht. Bitte die App normal öffnen und neu laden.</p><button class="btn sm gap-top" data-reload>Neu laden</button></section>`;
    $('#view [data-reload]').addEventListener('click', () => location.reload());
    return;
  }
  vault.watch();
  navigator.storage?.persist?.().catch(() => {});
  window.addEventListener('hashchange', route);
  watchA11y();
  route();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker:', e));
  }
}

/**
 * Barrierefreiheit: Auswahl-Buttons (Chips, Schmerz-Skala) melden ihren Zustand an VoiceOver.
 * Läuft automatisch nach jedem Neuzeichnen, damit nicht jede Ansicht daran denken muss.
 */
function watchA11y() {
  const sync = () => {
    for (const b of document.querySelectorAll('button.chip:not([role]), button.sc')) {
      const on = b.classList.contains('on');
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', on);
      if (b.classList.contains('sc') && !b.hasAttribute('aria-label')) b.setAttribute('aria-label', `Knie-Schmerz ${b.textContent.trim()} von 10`);
    }
    // iPhone/iPad: Zahlenfelder öffnen die Zahlentastatur statt der vollen Tastatur
    for (const i of document.querySelectorAll('input[type=number]:not([inputmode])')) i.setAttribute('inputmode', 'decimal');
    // Balkenbreiten: data-w statt style-Attribut (die Content Security Policy erlaubt keine Inline-Styles;
    // Setzen über element.style ist erlaubt)
    for (const el of document.querySelectorAll('[data-w]')) {
      const w = `${Math.max(0, Math.min(100, Number(el.dataset.w) || 0))}%`;
      if (el.style.width !== w) el.style.width = w;
    }
  };
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  sync();
}

init();
