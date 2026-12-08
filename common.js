// Gemeinsame UI-Bausteine.

import { esc } from './utils.js';
import { ADVICE, AMPEL_LABEL } from './logic.js';

export function dot(color, provisional = false, cls = '') {
  return `<span class="dot ${color || 'none'} ${provisional ? 'prov' : ''} ${cls}"></span>`;
}

export function ampelCard(title, a) {
  if (!a.color) {
    return `<section class="card ampel">${dot(null, false, 'big')}<div><div class="muted small">${esc(title)}</div><b>Noch keine Ampel</b><div class="muted small">Knie-Schmerz eintragen</div></div></section>`;
  }
  return `<section class="card ampel ${a.color}">
    ${dot(a.color, a.provisional, 'big')}
    <div>
      <div class="muted small">${esc(title)}</div>
      <b>${AMPEL_LABEL[a.color]}${a.provisional ? ' (vorläufig)' : ''}: ${ADVICE[a.color]}</b>
      <div class="muted small">${esc(a.reasons.join(' · '))}${a.provisional ? ' · Morgen-Check fehlt noch' : ''}</div>
      <div class="muted tiny">Automatische Einschätzung aus deinen Angaben – keine medizinische Freigabe.</div>
    </div>
  </section>`;
}

export function alertBox(title, text) {
  return `<section class="card alert"><b>⚠️ ${esc(title)}</b><div>${esc(text)}</div></section>`;
}

export function hintBox(title, lines) {
  return `<section class="card hint"><b>${esc(title)}</b>${lines.map((l) => `<div class="small">${esc(l)}</div>`).join('')}</section>`;
}

/**
 * Bottom-Sheet (Dialog von unten): Fokus bleibt im Dialog, Escape / Hintergrund / nach unten wischen schließt,
 * Seitenwechsel schließt ebenfalls. bind(body, close) richtet die Inhalte ein. Gibt close zurück.
 */
export function openSheet({ title, html, bind, focus }) {
  if (document.querySelector('.sheet-wrap')) return null;
  const prevFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-bg" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheetT">
      <div class="sheet-grab" aria-hidden="true"></div>
      <div class="sheet-head"><h2 id="sheetT">${esc(title)}</h2><button class="x" data-close aria-label="Schließen">×</button></div>
      <div class="sheet-body">${html}</div>
    </div>`;
  document.body.append(wrap);
  document.body.classList.add('noscroll');

  const close = () => {
    window.removeEventListener('hashchange', close);
    document.removeEventListener('keydown', onKey);
    wrap.classList.add('closing');
    document.body.classList.remove('noscroll');
    setTimeout(() => wrap.remove(), 180);
    if (prevFocus?.isConnected) prevFocus.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return; // Fokus im Dialog halten
    const f = [...wrap.querySelectorAll('button, a[href], input, select, textarea, summary')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  };
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  window.addEventListener('hashchange', close);
  document.addEventListener('keydown', onKey);
  // Zum Schließen nach unten wischen
  const sheet = wrap.querySelector('.sheet');
  let y0 = null;
  sheet.addEventListener('touchstart', (e) => {
    if (sheet.querySelector('.sheet-body').scrollTop <= 0) y0 = e.touches[0].clientY;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    const dy = e.touches[0].clientY - y0;
    if (dy > 0) sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  sheet.addEventListener('touchend', (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0;
    y0 = null;
    if (dy > 110) close(); else sheet.style.transform = '';
  });
  bind?.(wrap.querySelector('.sheet-body'), close);
  requestAnimationFrame(() => wrap.querySelector(focus || '[data-close]')?.focus({ preventScroll: true }));
  return close;
}

export const DISCLAIMER = 'Die App gibt keine medizinischen Freigaben. „Steigern“ ist ein Vorschlag; vor Laufen, Sprüngen, Richtungswechseln und Fußball entscheidet die Physiotherapeutin.';
