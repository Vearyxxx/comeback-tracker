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
 * Eigener Bestätigungs-Dialog statt window.confirm/alert/prompt:
 * passt zum Design, funktioniert auch über einem offenen Bottom-Sheet,
 * Escape / Hintergrund = Abbrechen, Fokus bleibt im Dialog.
 * ask({title, text, ok, cancel, danger}) → Promise<boolean>
 * askText({title, text, label, value, ok}) → Promise<string|null>
 * info({title, text}) → Promise<void> (nur „OK“)
 * askPassword({title, text, confirm}) → Promise<string|null> (bei confirm zweimal eingeben, mind. 8 Zeichen)
 */
function dialog({ title, text = '', ok = 'OK', cancel = 'Abbrechen', danger = false, inputs = null, validate = null }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'dlg-wrap';
    const lines = String(text).split('\n').filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('');
    const fields = (inputs || []).map((f, i) => `<label class="dlg-field"><span>${esc(f.label || '')}</span><input id="dlgIn${i ? i + 1 : ''}" type="${f.type || 'text'}" enterkeyhint="${i === inputs.length - 1 ? 'done' : 'next'}" autocomplete="${f.ac || (f.type === 'password' ? 'new-password' : 'off')}" autocapitalize="${f.type === 'password' ? 'off' : 'sentences'}" spellcheck="false" value="${esc(f.value || '')}"></label>`).join('');
    wrap.innerHTML = `
      <div class="dlg-bg"></div>
      <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlgT" aria-describedby="dlgD">
        <h3 id="dlgT">${esc(title)}</h3>
        <div id="dlgD" class="dlg-text">${lines}</div>
        ${fields}
        <p class="dlg-err" role="alert" hidden></p>
        <div class="dlg-btns">
          ${cancel ? `<button class="btn ghost" data-v="0">${esc(cancel)}</button>` : ''}
          <button class="btn ${danger ? 'danger solid' : ''}" data-v="1">${esc(ok)}</button>
        </div>
      </div>`;
    document.body.append(wrap);
    const ins = [...wrap.querySelectorAll('.dlg-field input')];
    const inp = ins[0];
    const values = () => ins.map((x, i) => (inputs[i].type === 'password' ? x.value : x.value.trim()));
    const done = (v) => {
      if (v && validate) {
        const err = validate(values());
        if (err) {
          const p = wrap.querySelector('.dlg-err');
          p.textContent = err;
          p.hidden = false;
          inp.focus();
          return;
        }
      }
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', onHash);
      wrap.classList.add('closing');
      setTimeout(() => wrap.remove(), 150);
      if (prevFocus?.isConnected) prevFocus.focus();
      if (inputs) resolve(v ? (ins.length === 1 ? values()[0] : values()) : null); else resolve(!!v);
    };
    const onHash = () => done(false);
    // Capture-Phase: Escape/Tab gehören dem Dialog, nicht dem Sheet darunter
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); return; }
      if (e.key === 'Enter' && ins.includes(e.target)) {
        e.preventDefault();
        const i = ins.indexOf(e.target);
        if (i < ins.length - 1) ins[i + 1].focus(); else done(true);
        return;
      }
      if (e.key !== 'Tab') return;
      e.stopImmediatePropagation();
      const f = [...wrap.querySelectorAll('button, input')];
      const i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b) done(b.dataset.v === '1');
      else if (e.target.classList.contains('dlg-bg')) done(false);
    });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', onHash);
    if (inp) { inp.focus(); inp.select(); }
    else wrap.querySelector(danger && cancel ? '[data-v="0"]' : '[data-v="1"]').focus();
  });
}

export const ask = (o) => dialog(o);
export const askText = (o) => dialog({ ok: 'Speichern', ...o, inputs: [{ label: o.label, value: o.value }] });
export const info = (o) => dialog({ ok: 'OK', ...o, cancel: null });
export const askPassword = ({ confirm = false, ...o }) => dialog({
  ok: 'Weiter',
  ...o,
  inputs: confirm
    ? [{ label: 'Passwort (mind. 8 Zeichen)', type: 'password' }, { label: 'Passwort wiederholen', type: 'password' }]
    : [{ label: 'Passwort', type: 'password', ac: 'current-password' }],
  validate: (v) => {
    if (!v[0]) return 'Bitte ein Passwort eingeben.';
    if (confirm && v[0].length < 8) return 'Das Passwort braucht mindestens 8 Zeichen.';
    if (confirm && v[0] !== v[1]) return 'Die beiden Passwörter stimmen nicht überein.';
    return null;
  },
}).then((r) => (r == null ? null : Array.isArray(r) ? r[0] : r));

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
