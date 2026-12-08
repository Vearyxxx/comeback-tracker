// Wochen-Check: Gewicht (1× pro Woche, morgens). Essensfotos liegen jetzt im Bereich „Essen“.

import { S, saveWeek } from './store.js';
import { ask } from './common.js';
import {
  $, $$, esc, isoDate, addDays, weekStart, fmtDate, fmtNum, num, toast, isoWeekNo,
} from './utils.js';

let root;
let week = null;

export function render(el) {
  root = el;
  week = week || weekStart(isoDate());
  draw();
}

function draw() {
  const w = S.weeks[week];
  const weekEnd = addDays(week, 6);
  const isCurrent = week === weekStart(isoDate());
  const history = Object.values(S.weeks).sort((a, b) => (a.week < b.week ? 1 : -1)).slice(0, 12);

  root.innerHTML = `
  <section class="card">
    <div class="row between">
      <button class="btn ghost sm" data-nav="-7">‹</button>
      <div class="center"><div class="h2">KW ${isoWeekNo(week)}${isCurrent ? ' (diese Woche)' : ''}</div>
        <div class="muted small">${esc(fmtDate(week))} – ${esc(fmtDate(weekEnd))}</div></div>
      <button class="btn ghost sm" data-nav="7" ${isCurrent ? 'disabled' : ''}>›</button>
    </div>
  </section>

  <section class="card">
    <h3>Gewicht</h3>
    <p class="muted small">1× pro Woche, morgens nach dem Aufstehen. Ziel: stabil 64–66 kg.</p>
    <div class="grid2">
      <div class="field"><label for="wkg">kg</label><input id="wkg" inputmode="decimal" value="${w?.weight != null ? fmtNum(w.weight, 1) : ''}" placeholder="z. B. 64,5"></div>
      <div class="field"><label for="wdate">gemessen am</label><input id="wdate" type="date" value="${w?.date || (isCurrent ? isoDate() : week)}" min="${week}" max="${weekEnd}"></div>
    </div>
    <button class="btn block" id="wsave">Gewicht speichern</button>
    ${w ? '<button class="link small" id="wdel">Eintrag löschen</button>' : ''}
    ${history.length ? `<table class="simple"><tbody>${history.map((h, i) => {
      const prev = history[i + 1];
      const diff = prev ? h.weight - prev.weight : null;
      return `<tr><td>KW ${isoWeekNo(h.week)}</td><td>${fmtNum(h.weight, 1)} kg</td><td class="muted">${diff == null ? '' : `${diff > 0 ? '+' : ''}${fmtNum(diff, 1)}`}</td></tr>`;
    }).join('')}</tbody></table>` : ''}
  </section>

  <a class="card linkcard" href="#/essen">🍽️ Essensfotos und Nährwerte findest du unter „Essen“ ›</a>`;
  bind();
}

function bind() {
  $$('[data-nav]', root).forEach((b) => b.addEventListener('click', () => { week = addDays(week, Number(b.dataset.nav)); draw(); }));
  $('#wsave', root).addEventListener('click', async () => {
    const kg = num($('#wkg', root).value);
    if (kg == null || kg < 30 || kg > 150) { toast('Bitte ein gültiges Gewicht eingeben', 'warn'); return; }
    await saveWeek({ week, weight: kg, date: $('#wdate', root).value || week });
    toast('Gewicht gespeichert');
    draw();
  });
  $('#wdel', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Gewicht dieser Woche löschen?', text: 'Der Wert kommt in den Papierkorb (30 Tage).', ok: 'Löschen', danger: true })) return;
    await saveWeek({ week, weight: null });
    toast('In den Papierkorb verschoben');
    draw();
  });
}
