// Reha: Knie-Verlauf, Physio-Termine & Rückmeldungen, Freigaben laut Physio, Phasen-Fortschritt.
// Alle Auswertungen nutzen nur erfasste Werte. Die App selbst gibt keine Freigaben.

import { S, savePhysio, deletePhysio } from './store.js';
import {
  $, $$, esc, isoDate, addDays, dateRange, daysBetween, fmtDate, fmtNum, avg, toast,
} from './utils.js';
import {
  ampel, LOCATIONS, CAPACITY, PHYSIO_TYPES, alarmsOf, mobilityLabel,
} from './logic.js';
import { ampelCard, openSheet, ask, DISCLAIMER } from './common.js';
import { currentPhase, criterionState, phaseReady } from './phases.js';
import { lineChart } from './charts.js';

const RANGES = [14, 30, 90];
let range = 30;
let root;

// =====================================================================
// Reine Auswertungen (ohne DOM, getestet in tests.js)
// =====================================================================

/** Kennzahlen eines Zeitraums. Tage ohne Angabe zählen nicht mit. */
export function kneeStats(days, from, to) {
  const list = dateRange(from, to).map((d) => days[d]).filter(Boolean);
  const pains = list.map((d) => d.pain).filter((v) => v != null);
  const count = (arr) => {
    const c = {};
    arr.forEach((v) => { c[v] = (c[v] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  };
  const yn = (k) => ({ yes: list.filter((d) => d[k] === true).length, known: list.filter((d) => d[k] != null).length });
  return {
    nDays: list.length,
    pain: { n: pains.length, avg: pains.length ? avg(pains) : null, max: pains.length ? Math.max(...pains) : null },
    swelling: yn('swelling'),
    limp: yn('limp'),
    alarmDays: list.filter((d) => alarmsOf(d).length).length,
    loc: count(list.flatMap((d) => d.painLoc || [])),
    when: count(list.flatMap((d) => d.painWhen || [])),
    mobility: count(list.map((d) => d.mobility).filter(Boolean)),
    mobilityN: list.filter((d) => d.mobility).length,
  };
}

/** Gleitender Mittelwert über w Tage; null, wenn im Fenster kein Wert liegt */
export function rolling(values, w = 7) {
  return values.map((_, i) => {
    const win = values.slice(Math.max(0, i - w + 1), i + 1).filter((v) => v != null);
    return win.length ? avg(win) : null;
  });
}

/** Schmerz-Trend: letzte 7 Tage vs. 7 Tage davor (je mind. 3 Werte) */
export function painTrend(days, to) {
  const vals = (a, b) => dateRange(a, b).map((d) => days[d]?.pain).filter((v) => v != null);
  const now = vals(addDays(to, -6), to);
  const before = vals(addDays(to, -13), addDays(to, -7));
  if (now.length < 3 || before.length < 3) return null;
  const a = avg(now);
  const b = avg(before);
  const diff = a - b;
  return {
    now: a, before: b, diff, nNow: now.length, nBefore: before.length,
    dir: Math.abs(diff) < 0.5 ? 'same' : diff < 0 ? 'better' : 'worse',
  };
}

/**
 * Reaktion am nächsten Morgen je Aktivität. Der Morgen-Check ist am Tag der Aktivität gespeichert
 * („wie war das Knie am Morgen danach“). Nur Tage mit Morgen-Check zählen.
 */
export function activityReactions(days, from, to) {
  const map = {};
  for (const d of dateRange(from, to).map((x) => days[x]).filter(Boolean)) {
    if (!d.morning || !d.activities?.length) continue;
    for (const a of d.activities) {
      const r = map[a] || (map[a] = { activity: a, n: 0, worse: 0, good: 0 });
      r.n++;
      if (d.morning === 'worse' || d.morning === 'muchWorse') r.worse++;
      if (d.morning === 'free' || d.morning === 'better') r.good++;
    }
  }
  return Object.values(map).sort((a, b) => b.worse / b.n - a.worse / a.n || b.n - a.n);
}

/** Werte-Reihe für ein Feld (null = nicht erfasst) */
export const series = (days, dates, key) => dates.map((d) => days[d]?.[key] ?? null);

/** Fortschritt der Phase: erledigte Kriterien, Physio-Okay, Tage in der Phase */
export function phaseProgress(p, today = isoDate()) {
  const states = p.criteria.map((c) => criterionState(c));
  const done = states.filter((s) => s.done).length;
  return {
    done, total: p.criteria.length, physioOk: !!p.physioOk,
    daysIn: p.startedAt ? daysBetween(p.startedAt, today) + 1 : null,
    pct: p.criteria.length ? Math.round(((done + (p.physioOk ? 1 : 0)) / (p.criteria.length + 1)) * 100) : (p.physioOk ? 100 : 0),
  };
}

/** Nächster Physio-Termin: künftige Einträge oder „nächster Termin“ aus einem Eintrag */
export function nextAppointment(list, today = isoDate()) {
  const cands = [];
  for (const p of list) {
    if (p.date >= today && !p.feedback && !p.content) cands.push({ date: p.date, time: p.time, id: p.id });
    else if (p.date > today) cands.push({ date: p.date, time: p.time, id: p.id });
    if (p.nextDate && p.nextDate >= today) cands.push({ date: p.nextDate, time: p.nextTime || '', from: p.id });
  }
  cands.sort((a, b) => (`${a.date}${a.time || ''}` < `${b.date}${b.time || ''}` ? -1 : 1));
  return cands[0] || null;
}

/** Freigaben und Einschränkungen laut Physio, neueste zuerst */
export function physioNotes(list, key) {
  return list.filter((p) => p[key]?.trim()).sort((a, b) => (a.date < b.date ? 1 : -1));
}

// =====================================================================
// Ansicht
// =====================================================================
export function render(el) {
  root = el;
  draw();
}

function freqRows(entries, total, labelOf = (k) => k) {
  if (!entries.length) return '<p class="muted small">Noch keine Angaben im Zeitraum.</p>';
  const max = Math.max(...entries.map(([, v]) => v));
  return `<div class="sp">${entries.map(([k, v]) => `<div class="sp-row wide"><span>${esc(labelOf(k))}</span><div class="sp-bar"><i style="width:${Math.round((v / max) * 100)}%"></i></div><b>${v}×</b></div>`).join('')}</div>
    <p class="muted tiny">Anzahl Tage mit dieser Angabe (von ${total} Tagen mit Eintrag).</p>`;
}

function chart(title, html, foot = '') {
  return `<section class="card"><h3>${title}</h3><div class="chart">${html}</div>${foot}</section>`;
}

function draw() {
  const today = isoDate();
  const from = addDays(today, -(range - 1));
  const dates = dateRange(from, today);
  const st = kneeStats(S.days, from, today);
  const trend = painTrend(S.days, today);
  const reactions = activityReactions(S.days, from, today);
  const P = S.meta.phases;
  const phase = currentPhase();
  const pp = phaseProgress(phase, today);
  const next = nextAppointment(S.physio, today);
  const clear = physioNotes(S.physio, 'clearance');
  const restr = physioNotes(S.physio, 'restrictions');
  const physioList = [...S.physio].sort((a, b) => (`${a.date}${a.time || ''}` < `${b.date}${b.time || ''}` ? 1 : -1));
  const has = (k) => series(S.days, dates, k).some((v) => v != null);
  const kneeNotes = dates.map((d) => S.days[d]).filter((d) => d?.kneeNote).reverse();

  const trendTxt = trend
    ? `${trend.dir === 'better' ? '↘ Weniger Schmerz' : trend.dir === 'worse' ? '↗ Mehr Schmerz' : '→ Etwa gleich'}: Ø ${fmtNum(trend.now, 1)} in den letzten 7 Tagen (n=${trend.nNow}) gegenüber ${fmtNum(trend.before, 1)} davor (n=${trend.nBefore}).`
    : 'Für einen Trend braucht es je mindestens 3 Schmerzwerte in den letzten 7 und den 7 Tagen davor.';

  root.innerHTML = `
  <section class="card">
    <div class="row between wrap"><h2>Reha</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${RANGES.map((r) => `<button class="chip ${range === r ? 'on' : ''}" data-r="${r}">${r} T.</button>`).join('')}</div>
    </div>
    <p class="muted small">Knie-Verlauf, Physio-Termine und Phasen an einem Ort.</p>
  </section>

  <h2 class="section-title">Automatische Einschätzung</h2>
  ${ampelCard('Knie-Ampel heute', ampel(S.days[today]))}

  <section class="card">
    <div class="row between"><h3>Phase ${phase.id}: ${esc(phase.name)}</h3><span class="band">${pp.pct}%</span></div>
    <ol class="phase-steps">${P.phases.map((p) => `<li class="${p.id === P.current ? 'on' : p.id < P.current ? 'done' : ''}" title="${esc(p.name)}">${p.id}</li>`).join('')}</ol>
    <div class="sp-bar big"><i style="width:${pp.pct}%"></i></div>
    <div class="kpis">
      <div><b>${pp.done}/${pp.total}</b><span>Kriterien erfüllt</span></div>
      <div><b>${pp.physioOk ? '✓' : '–'}</b><span>Okay der Physio</span></div>
      <div><b>${pp.daysIn ?? '–'}</b><span>Tage in der Phase</span></div>
    </div>
    <ul class="crit-list">${phase.criteria.map((c) => { const s = criterionState(c); return `<li class="${s.done ? 'ok' : ''}">${s.done ? '✓' : '○'} ${esc(c.text)}${s.info ? ` <span class="muted tiny">${esc(s.info)}</span>` : ''}</li>`; }).join('')}</ul>
    ${phaseReady(phase) ? '<p class="small"><b>Alle Kriterien und das Physio-Okay sind eingetragen.</b> Den Wechsel in die nächste Phase startest du selbst unter Phasen.</p>' : ''}
    <a class="btn ghost sm block" href="#/kalender">📅 Kalender: Training, Reha, Physio & Ruhetage ›</a>
    <a class="btn ghost sm block" href="#/phasen">Phasen & Kriterien bearbeiten ›</a>
  </section>

  <h2 class="section-title">Knie-Verlauf <span class="muted small">${range} Tage</span></h2>
  <section class="card">
    <div class="kpis">
      <div><b>${st.pain.avg != null ? fmtNum(st.pain.avg, 1) : '–'}</b><span>Ø Schmerz (n=${st.pain.n})</span></div>
      <div><b>${st.pain.max ?? '–'}</b><span>max. Schmerz</span></div>
      <div><b>${st.alarmDays}</b><span>Tage mit Warnzeichen</span></div>
      <div><b>${st.swelling.yes}</b><span>Tage Schwellung (von ${st.swelling.known} erfasst)</span></div>
      <div><b>${st.limp.yes}</b><span>Tage Hinken (von ${st.limp.known} erfasst)</span></div>
      <div><b>${st.nDays}</b><span>Tage mit Eintrag</span></div>
    </div>
    <p class="small trend ${trend?.dir || ''}">${esc(trendTxt)}</p>
  </section>

  ${chart('Knie-Schmerz (abends)', lineChart({ labels: dates, values: series(S.days, dates, 'pain'), color: 'var(--coral)', yMin: 0, yMax: 10 }), '<div class="muted small">Punkte = Tageswert.</div>')}
  ${chart('Schmerz – Ø 7 Tage', lineChart({ labels: dates, values: rolling(series(S.days, dates, 'pain')), color: 'var(--accent)', yMin: 0, yMax: 10, fmt: (v) => fmtNum(v, 1) }), '<div class="muted small">Gleitender Durchschnitt aus den vorhandenen Werten der letzten 7 Tage. Lücken zählen nicht als 0.</div>')}

  <section class="card"><h3>Wo tut es weh?</h3>${freqRows(st.loc, st.nDays, (k) => LOCATIONS.find((l) => l.v === k)?.label || k)}</section>
  <section class="card"><h3>Wann tut es weh?</h3>${freqRows(st.when, st.nDays)}</section>

  <section class="card"><h3>Beweglichkeit</h3>${freqRows(st.mobility, st.mobilityN, mobilityLabel)}</section>
  ${has('loadCap') ? chart('Belastbarkeit (1–5, dein Gefühl)', lineChart({ labels: dates, values: series(S.days, dates, 'loadCap'), color: 'var(--green)', yMin: 1, yMax: 5 }), `<div class="muted small">${CAPACITY.map((c, i) => `${i + 1} = ${c}`).join(' · ')}</div>`) : ''}
  ${has('girth') ? chart('Knieumfang (cm)', lineChart({ labels: dates, values: series(S.days, dates, 'girth'), color: 'var(--orange)', fmt: (v) => fmtNum(v, 1) }), '<div class="muted small">Nur vergleichbar, wenn immer an derselben Stelle gemessen.</div>') : ''}
  ${has('romFlex') ? chart('Beugung (°)', lineChart({ labels: dates, values: series(S.days, dates, 'romFlex'), color: 'var(--accent)' })) : ''}
  ${has('romExt') ? chart('Streckdefizit (°)', lineChart({ labels: dates, values: series(S.days, dates, 'romExt'), color: 'var(--accent)' }), '<div class="muted small">0° = volle Streckung.</div>') : ''}
  ${!has('loadCap') && !has('girth') && !has('romFlex') && !has('romExt') ? '<p class="muted small card">Belastbarkeit, Knieumfang und Winkel erscheinen hier als Diagramm, sobald du sie im Reha-Tagebuch unter Heute einträgst.</p>' : ''}

  <section class="card">
    <h3>Reaktion am Morgen danach</h3>
    ${reactions.length ? `<div class="table-scroll"><table class="cmp"><thead><tr><th>Aktivität</th><th>Tage</th><th>danach schlechter</th><th>besser / frei</th></tr></thead>
      <tbody>${reactions.map((r) => `<tr><th>${esc(r.activity)}</th><td>${r.n}</td><td class="${r.worse ? 'dl down' : ''}">${r.worse} (${Math.round((r.worse / r.n) * 100)}%)</td><td>${r.good}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted tiny">Nur Tage mit Aktivität und Morgen-Check. Zeigt zeitliche Zusammenhänge, keine Ursachen – bei wenigen Tagen (n) vorsichtig deuten.</p>`
    : '<p class="muted small">Noch keine Tage mit Aktivität und Morgen-Check am Folgetag im Zeitraum.</p>'}
  </section>

  ${kneeNotes.length ? `<section class="card"><h3>Beschwerden & Notizen</h3><ul class="notes">${kneeNotes.slice(0, 12).map((d) => `<li><b>${esc(fmtDate(d.date))}</b> ${esc(d.kneeNote)}</li>`).join('')}</ul></section>` : ''}

  <h2 class="section-title">Physiotherapie</h2>
  <section class="card">
    ${next ? `<div class="next-appt"><span class="muted small">Nächster Termin</span><b>${esc(fmtDate(next.date, { weekday: 'long', day: '2-digit', month: '2-digit' }))}${next.time ? `, ${esc(next.time)}` : ''}</b><span class="muted small">${next.date === today ? 'heute' : `in ${daysBetween(today, next.date)} Tagen`}</span></div>` : '<p class="muted small">Kein kommender Termin eingetragen.</p>'}
    <button class="btn block" id="addPhysio">Termin / Rückmeldung eintragen</button>
  </section>

  <section class="card clearance">
    <h3>Freigaben laut Physiotherapeutin</h3>
    <p class="muted tiny">Hier steht nur, was deine Physio dir gesagt hat. Die Ampel oben ist eine automatische Einschätzung aus deinen Angaben und ersetzt keine Freigabe.</p>
    ${clear.length ? `<ul class="notes">${clear.map((p) => `<li><b>${esc(fmtDate(p.date))}</b> ${esc(p.clearance)}</li>`).join('')}</ul>` : '<p class="muted small">Noch keine Freigabe eingetragen.</p>'}
    ${restr.length ? `<h4>Einschränkungen / Vorsicht</h4><ul class="notes">${restr.slice(0, 5).map((p) => `<li><b>${esc(fmtDate(p.date))}</b> ${esc(p.restrictions)}</li>`).join('')}</ul>` : ''}
  </section>

  ${physioList.length ? `<section class="card"><h3>Verlauf Physio (${physioList.length})</h3>
    <ul class="physio-list">${physioList.map((p) => `<li><button class="physio-item" data-edit="${p.id}">
      <span class="pd">${esc(fmtDate(p.date))}${p.time ? ` · ${esc(p.time)}` : ''}${p.date > today ? ' <span class="band">geplant</span>' : ''}</span>
      <b>${esc(p.type || 'Termin')}${p.content ? `: ${esc(short(p.content))}` : ''}</b>
      ${p.feedback ? `<span class="small">💬 ${esc(short(p.feedback, 120))}</span>` : ''}
      ${p.exercises ? `<span class="small muted">Übungen: ${esc(short(p.exercises))}</span>` : ''}
    </button></li>`).join('')}</ul></section>` : ''}

  <p class="muted small center">${esc(DISCLAIMER)}</p>`;
  bind();
}

const short = (s, n = 80) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function bind() {
  $$('[data-r]', root).forEach((b) => b.addEventListener('click', () => { range = Number(b.dataset.r); draw(); }));
  $('#addPhysio', root).addEventListener('click', () => openPhysio());
  $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => openPhysio(S.physio.find((p) => p.id === Number(b.dataset.edit)))));
}

// =====================================================================
// Physio-Eintrag (Termin, Rückmeldung, Freigaben)
// =====================================================================
const FIELDS = [
  ['content', 'Was wurde gemacht / getestet?', 'z. B. Kraftmessung Quadrizeps, Lauf-ABC beobachtet'],
  ['feedback', 'Rückmeldung der Physiotherapeutin', 'Was hat sie gesagt? Wie schätzt sie den Stand ein?'],
  ['exercises', 'Übungen / Hausaufgaben', 'z. B. Spanish Squat 5×45 s, Step-downs 3×10'],
  ['restrictions', 'Einschränkungen / Vorsicht', 'z. B. noch keine Sprünge, Treppe runter langsam'],
  ['clearance', 'Freigabe laut Physio', 'Nur eintragen, was sie ausdrücklich freigegeben hat'],
];

/** Physio-Eintrag bearbeiten oder neu anlegen. opts.date = Datum für neuen Eintrag, opts.onSave = nach Speichern/Löschen */
export function openPhysio(entry, opts = {}) {
  const e = entry || { date: opts.date || isoDate(), type: PHYSIO_TYPES[0] };
  openSheet({
    title: entry ? 'Physio-Eintrag' : 'Neuer Physio-Eintrag',
    html: `
      <div class="grid2">
        <div class="field"><label for="pDate">Datum</label><input id="pDate" type="date" value="${esc(e.date)}"></div>
        <div class="field"><label for="pTime">Uhrzeit</label><input id="pTime" type="time" value="${esc(e.time || '')}"></div>
      </div>
      <label class="lbl" for="pType">Art</label>
      <select id="pType">${PHYSIO_TYPES.map((t) => `<option ${t === e.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      ${FIELDS.map(([k, label, ph]) => `<label class="lbl" for="p-${k}">${label}</label><textarea id="p-${k}" data-f="${k}" rows="2" placeholder="${esc(ph)}">${esc(e[k] || '')}</textarea>`).join('')}
      <div class="grid2">
        <div class="field"><label for="pNext">Nächster Termin</label><input id="pNext" type="date" value="${esc(e.nextDate || '')}"></div>
        <div class="field"><label for="pNextT">Uhrzeit</label><input id="pNextT" type="time" value="${esc(e.nextTime || '')}"></div>
      </div>
      <p class="muted tiny">Für einen künftigen Termin reicht Datum und Uhrzeit – Rückmeldung danach ergänzen.</p>
      <button class="btn block" id="pSave">Speichern</button>
      ${entry ? '<button class="btn danger block" id="pDel">Eintrag löschen</button>' : ''}`,
    focus: '#pDate',
    bind(body, close) {
      $('#pSave', body).addEventListener('click', async () => {
        const date = $('#pDate', body).value;
        if (!date) { toast('Bitte ein Datum wählen', 'warn'); return; }
        const out = { ...(entry?.id != null ? { id: entry.id } : {}), date, type: $('#pType', body).value };
        const time = $('#pTime', body).value;
        if (time) out.time = time;
        for (const inp of $$('[data-f]', body)) { const v = inp.value.trim(); if (v) out[inp.dataset.f] = v; }
        const nd = $('#pNext', body).value;
        if (nd) { out.nextDate = nd; const nt = $('#pNextT', body).value; if (nt) out.nextTime = nt; }
        out.updated = new Date().toISOString();
        await savePhysio(out);
        toast('Gespeichert');
        close();
        if (root?.isConnected) draw();
        opts.onSave?.();
      });
      $('#pDel', body)?.addEventListener('click', async () => {
        if (!await ask({ title: 'Physio-Eintrag löschen?', text: 'Der Eintrag kommt in den Papierkorb und lässt sich 30 Tage lang zurückholen (Mehr → Papierkorb).', ok: 'Löschen', danger: true })) return;
        await deletePhysio(entry.id);
        toast('In den Papierkorb verschoben');
        close();
        if (root?.isConnected) draw();
        opts.onSave?.();
      });
    },
  });
}
