// Einstieg: Daten laden, Router, Service Worker.

import { loadAll } from './store.js';
import { $, $$ } from './utils.js';
import * as today from './views/today.js';
import * as training from './views/training.js';
import * as dashboard from './views/dashboard.js';
import * as phases from './views/phases.js';
import * as week from './views/week.js';
import * as more from './views/more.js';
import * as nutrition from './views/nutrition.js';

// [Muster, Render-Funktion, aktiver Tab, Titel]
const ROUTES = [
  [/^heute(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => today.render(el, m[1]), 'heute', 'Tages-Check'],
  [/^training$/, (el) => training.renderList(el), 'training', 'Training'],
  [/^training\/neu\/(.+)$/, (el, m) => training.renderEditor(el, { tplId: decodeURIComponent(m[1]) }), 'training', 'Einheit eintragen'],
  [/^training\/(\d+)$/, (el, m) => training.renderEditor(el, { id: Number(m[1]) }), 'training', 'Einheit bearbeiten'],
  [/^vorlagen$/, (el) => training.renderTemplates(el), 'training', 'Vorlagen'],
  [/^essen(?:\/(\d{4}-\d{2}-\d{2}))?$/, (el, m) => nutrition.render(el, m[1]), 'essen', 'Ernährung'],
  [/^verlauf$/, (el) => dashboard.render(el), 'verlauf', 'Verlauf'],
  [/^phasen$/, (el) => phases.render(el), 'phasen', 'Phasen'],
  [/^woche$/, (el) => week.render(el), 'mehr', 'Wochen-Check'],
  [/^mehr$/, (el) => more.render(el), 'mehr', 'Berichte & Daten'],
];

let lastPath = null;

function route() {
  const path = location.hash.replace(/^#\/?/, '') || 'heute';
  const hit = ROUTES.map((r) => [r, path.match(r[0])]).find(([, m]) => m);
  if (!hit) { location.hash = '#/heute'; return; }
  const [[, fn, tab, title], m] = hit;

  $$('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  $('#title').textContent = title;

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
  } catch (err) {
    $('#view').innerHTML = `<section class="card alert">Die lokale Datenbank konnte nicht geöffnet werden (${err.message}). Im privaten Modus von Safari funktioniert das nicht.</section>`;
    return;
  }
  navigator.storage?.persist?.().catch(() => {});
  window.addEventListener('hashchange', route);
  route();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker:', e));
  }
}

init();
