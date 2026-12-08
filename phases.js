// Phasen mit Übergangs-Kriterien. Ohne Physio-Okay gilt keine Phase als „bereit“.

import { S, setMeta } from './store.js';
import { $, $$, esc, isoDate, fmtDate, toast } from './utils.js';
import { green3w } from './logic.js';
import { DISCLAIMER, ask } from './common.js';

let root;
let editing = null; // Phasen-ID im Bearbeiten-Modus

/** Status eines Kriteriums (Auto-Kriterien werden aus den Daten berechnet) */
export function criterionState(c) {
  if (c.auto === 'green3w') {
    const r = green3w(S.days, isoDate());
    return { done: r.met, info: r.text, auto: true };
  }
  return { done: !!c.done, info: c.doneAt ? `erledigt am ${fmtDate(c.doneAt)}` : '', auto: false };
}

export function phaseReady(p) {
  return p.criteria.every((c) => criterionState(c).done) && p.physioOk;
}

export function currentPhase() {
  const P = S.meta.phases;
  return P.phases.find((p) => p.id === P.current) || P.phases[0];
}

export function render(el) {
  root = el;
  draw();
}

function draw() {
  const P = S.meta.phases;
  root.innerHTML = `
  <a class="small muted back" href="#/knie">‹ Reha-Übersicht</a>
  <section class="card">
    <h2>Phasen</h2>
    <ol class="phase-steps">${P.phases.map((p) => `<li class="${p.id === P.current ? 'on' : p.id < P.current ? 'done' : ''}">${p.id}</li>`).join('')}</ol>
    <p class="muted small">${esc(DISCLAIMER)}</p>
  </section>
  ${P.phases.map((p) => phaseCard(p, P.current)).join('')}
  <section class="card">
    <label class="lbl" for="setCur">Aktuelle Phase manuell setzen</label>
    <select id="setCur">${P.phases.map((p) => `<option value="${p.id}" ${p.id === P.current ? 'selected' : ''}>Phase ${p.id}: ${esc(p.name)}</option>`).join('')}</select>
    <p class="muted small">Weitere Tests (Lauf-Geh-Intervalle, Sprung- und Sprinttests) kannst du jederzeit als Kriterium ergänzen.</p>
  </section>`;
  bind();
}

function phaseCard(p, current) {
  const isCur = p.id === current;
  const ready = phaseReady(p);
  const isLast = p.id === S.meta.phases.phases.length;
  const status = p.id < current ? `abgeschlossen${p.completedAt ? ` am ${fmtDate(p.completedAt)}` : ''}`
    : isCur ? `aktuell${p.startedAt ? ` seit ${fmtDate(p.startedAt)}` : ''}` : 'kommt noch';

  if (editing === p.id) {
    return `<section class="card phase" data-p="${p.id}">
      <h3>Phase ${p.id}: <input data-pname value="${esc(p.name)}"></h3>
      ${p.criteria.map((c, i) => `<div class="row"><textarea data-ctext="${i}" rows="2">${esc(c.text)}</textarea>
        ${c.auto ? '<span class="muted small">auto</span>' : ''}<button class="x" data-cdel="${i}" aria-label="Kriterium löschen">×</button></div>`).join('')}
      <button class="btn ghost sm" data-cadd>+ Kriterium</button>
      <div class="row"><button class="btn sm" data-edone>Fertig</button></div>
    </section>`;
  }

  return `<section class="card phase ${isCur ? 'accent' : ''} ${p.id > current ? 'dim' : ''}" data-p="${p.id}">
    <div class="row between"><h3>Phase ${p.id}: ${esc(p.name)}</h3><button class="link small" data-edit>Bearbeiten</button></div>
    <div class="muted small">${status}</div>
    ${isLast ? '<div class="muted small">Ziel-Phase</div>' : `<div class="small">Kriterien für den Übergang zu Phase ${p.id + 1}:</div>`}
    ${p.criteria.map((c, i) => {
      const st = criterionState(c);
      return `<label class="check ${st.done ? 'ok' : ''}">
        <input type="checkbox" data-c="${i}" ${st.done ? 'checked' : ''} ${st.auto ? 'disabled' : ''}>
        <span>${esc(c.text)}${st.info ? `<br><span class="muted small">${esc(st.auto ? `automatisch: ${st.info}` : st.info)}</span>` : ''}</span></label>`;
    }).join('')}
    <label class="check physio ${p.physioOk ? 'ok' : ''}">
      <input type="checkbox" data-physio ${p.physioOk ? 'checked' : ''}>
      <span><b>Okay der Physiotherapeutin</b>${p.physioAt ? `<br><span class="muted small">am ${fmtDate(p.physioAt)}</span>` : ''}</span></label>
    ${isCur && !isLast ? (ready
      ? `<div class="ready">✅ Bereit für Phase ${p.id + 1}</div><button class="btn block" data-next>Phase ${p.id + 1} starten</button>`
      : `<div class="muted small">Noch nicht bereit: ${p.criteria.filter((c) => !criterionState(c).done).length} Kriterien offen${p.physioOk ? '' : ', Physio-Okay fehlt'}.</div>`) : ''}
  </section>`;
}

async function persist() {
  await setMeta('phases', S.meta.phases);
}

function bind() {
  const P = S.meta.phases;
  $$('.phase', root).forEach((card) => {
    const p = P.phases.find((x) => x.id === Number(card.dataset.p));
    card.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.dataset.c != null) {
        const c = p.criteria[Number(t.dataset.c)];
        c.done = t.checked;
        c.doneAt = t.checked ? isoDate() : null;
      } else if (t.hasAttribute('data-physio')) {
        p.physioOk = t.checked;
        p.physioAt = t.checked ? isoDate() : null;
      } else if (t.hasAttribute('data-pname')) {
        p.name = t.value.trim() || p.name;
      } else if (t.dataset.ctext != null) {
        p.criteria[Number(t.dataset.ctext)].text = t.value.trim();
      } else return;
      await persist();
      if (editing !== p.id) draw();
    });
    card.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-edit')) editing = p.id;
      else if (b.hasAttribute('data-edone')) {
        p.criteria = p.criteria.filter((c) => c.text);
        editing = null;
        await persist();
      } else if (b.hasAttribute('data-cadd')) {
        p.criteria.push({ id: `c-${Date.now()}`, text: 'Neues Kriterium', done: false });
        await persist();
      } else if (b.dataset.cdel != null) {
        p.criteria.splice(Number(b.dataset.cdel), 1);
        await persist();
      } else if (b.hasAttribute('data-next')) {
        if (!phaseReady(p)) return;
        if (!await ask({ title: `Phase ${p.id + 1} starten?`, text: 'Bitte nur nach Absprache mit Physio oder Ärztin/Arzt.\nDie App erteilt keine medizinische Freigabe.', ok: 'Phase starten' })) return;
        p.completedAt = isoDate();
        const next = P.phases.find((x) => x.id === p.id + 1);
        if (next) next.startedAt = isoDate();
        P.current = p.id + 1;
        await persist();
        toast(`Phase ${P.current} gestartet`);
      } else return;
      draw();
    });
  });
  $('#setCur', root).addEventListener('change', async (e) => {
    const id = Number(e.target.value);
    P.current = id;
    const p = P.phases.find((x) => x.id === id);
    if (p && !p.startedAt) p.startedAt = isoDate();
    await persist();
    draw();
  });
}
