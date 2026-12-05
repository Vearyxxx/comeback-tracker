// Gemeinsame UI-Bausteine.

import { esc } from '../utils.js';
import { ADVICE, AMPEL_LABEL } from '../logic.js';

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
    </div>
  </section>`;
}

export function alertBox(title, text) {
  return `<section class="card alert"><b>⚠️ ${esc(title)}</b><div>${esc(text)}</div></section>`;
}

export function hintBox(title, lines) {
  return `<section class="card hint"><b>${esc(title)}</b>${lines.map((l) => `<div class="small">${esc(l)}</div>`).join('')}</section>`;
}

export const DISCLAIMER = 'Die App gibt keine medizinischen Freigaben. „Steigern“ ist ein Vorschlag; vor Laufen, Sprüngen, Richtungswechseln und Fußball entscheidet die Physiotherapeutin.';
