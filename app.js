// Einstieg: Daten laden, Router, Service Worker.

import { loadAll } from './store.js';
import { $, $$ } from './utils.js';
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
import { applyCustomCats } from './workouts.js';

// [Muster, Render-Funktion, aktiver Tab, Titel]
const ROUTES = [
  [/^heute(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => today.render(el, m[1]), 'heute', 'Comeback'],
  [/^training$/, (el) => training.renderList(el), 'training', 'Training'],
  [/^training\/neu\/(.+)$/, (el, m) => training.renderEditor(el, { tplId: decodeURIComponent(m[1]) }), 'training', 'Einheit eintragen'],
  [/^training\/(\d+)$/, (el, m) => training.renderEditor(el, { id: Number(m[1]) }), 'training', 'Einheit bearbeiten'],
  [/^training\/statistik$/, (el) => tstats.renderStats(el), 'training', 'Trainings-Statistik'],
  [/^uebung\/(.+)$/, (el, m) => tstats.renderExercise(el, decodeURIComponent(m[1])), 'training', 'Übung'],
  [/^kalender(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => calendar.render(el, m[1]), 'training', 'Kalender'],
  [/^vorlagen$/, (el) => training.renderTemplates(el), 'training', 'Vorlagen'],
  [/^essen\/verlauf$/, (el) => nutrition.renderHistoryPage(el), 'essen', 'Ernährungs-Verlauf'],
  [/^essen(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => nutrition.render(el, m[1]), 'essen', 'Ernährung'],
  [/^verlauf$/, (el) => dashboard.render(el), 'verlauf', 'Verlauf'],
  [/^knie$/, (el) => knee.render(el), 'reha', 'Reha'],
  [/^phasen$/, (el) => phases.render(el), 'reha', 'Phasen'],
  [/^woche$/, (el) => week.render(el), 'mehr', 'Wochen-Check'],
  [/^mehr$/, (el) => more.render(el), 'mehr', 'Berichte & Daten'],
  [/^import$/, (el) => healthimport.render(el), 'mehr', 'Daten importieren'],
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
  $('#view').replaceChildren(el);
  try {
    fn(el, m);
  } catch (err) {
    console.error(err);
    el.innerHTML = `<section class="card alert">Fehler beim Anzeigen: ${err.message}</section>`;
  }
  const tabOf = (p) => p?.split('/')[0];
  if (tabOf(path) !== tabOf(lastPath) || !['heute', 'essen'].includes(tabOf(path))) window.scrollTo(0, 0);
  lastPath = path;
}

async function init() {
  try {
    await loadAll();
    applyCustomCats();
  } catch (err) {
    $('#view').innerHTML = `<section class="card alert">Die lokale Datenbank konnte nicht geöffnet werden (${err.message}). Im privaten Modus von Safari funktioniert das nicht.</section>`;
    return;
  }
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
  };
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  sync();
}

init();
