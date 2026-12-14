// Trainingsplan mit Datum: Claude schreibt den Plan in einem festen Format, du fügst ihn hier ein.
// Er liegt nur auf diesem Gerät (meta.trainPlan, damit auch im Backup) – nie in den App-Dateien auf GitHub.
//
// Im Zeitraum des Plans gelten seine Termine statt der festen Wochentage der Trainings.
// Davor und danach gelten wieder die festen Wochentage.

import { S, setMeta, saveTemplates } from './store.js';
import {
  $, $$, esc, isoDate, fmtDate, fmtNum, toast, copyText,
} from './utils.js';
import { validDate } from './validate.js';
import { ask } from './common.js';

export const PLAN_HEAD = 'COMEBACK-PLAN';
const ART = { kraft: 'kraft', cardio: 'cardio', hiit: 'hiit', mobility: 'stretching' };
const ART_LABEL = { kraft: 'Kraft', cardio: 'Cardio', hiit: 'HIIT', stretching: 'Mobility' };
const ID_RE = /^[a-z0-9][a-z0-9-]{0,59}$/i;
const MAX_DAYS = 120; // Einheiten pro Plan
const MAX_SPAN = 120; // Tage
const span = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 864e5);

// =====================================================================
// Lesen und prüfen (rein, getestet)
// =====================================================================
const intIn = (v, lo, hi) => (/^\d{1,4}$/.test(v) && Number(v) >= lo && Number(v) <= hi ? Number(v) : undefined);

/** Text → { plan, errors }. Bei einem Fehler wird nichts übernommen: Ein halber Plan wäre irreführend. */
export function parsePlan(text) {
  const errors = [];
  const fail = (n, msg) => { if (errors.length < 5) errors.push(`Zeile ${n}: ${msg}`); };
  if (typeof text !== 'string' || text.length > 100000) return { plan: null, errors: ['Der Text ist zu lang.'] };
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const start = lines.findIndex((l) => l.startsWith(`${PLAN_HEAD};`));
  if (start < 0) return { plan: null, errors: [`Kein Plan gefunden. Die erste Zeile beginnt mit „${PLAN_HEAD};“.`] };

  const head = lines[start].split(';').map((x) => x.trim());
  if (head.length !== 4 || !head[1] || head[1].length > 80 || !validDate(head[2]) || !validDate(head[3])) {
    return { plan: null, errors: ['Die Kopfzeile ist unvollständig (Name, Von, Bis).'] };
  }
  const plan = { name: head[1], from: head[2], to: head[3], days: [] };
  if (plan.to < plan.from || span(plan.from, plan.to) > MAX_SPAN) return { plan: null, errors: ['Der Zeitraum des Plans stimmt nicht.'] };

  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (l.startsWith('```')) break;
    const n = i - start + 1;
    const f = l.split(';').map((x) => x.trim());
    if (f[0] === 'TAG') {
      cur = null;
      const [, date, id, name, art, min, note] = f;
      const cat = ART[(art || '').toLowerCase()];
      const minutes = min === '' ? null : intIn(min || 'x', 1, 300);
      if (f.length !== 7) fail(n, 'TAG braucht 7 Felder.');
      else if (!validDate(date) || date < plan.from || date > plan.to) fail(n, 'Datum fehlt oder liegt außerhalb des Plans.');
      else if (!ID_RE.test(id)) fail(n, 'Kennung des Trainings ungültig.');
      else if (!name || name.length > 80) fail(n, 'Name des Trainings fehlt oder ist zu lang.');
      else if (!cat) fail(n, 'Art muss Kraft, Cardio, HIIT oder Mobility sein.');
      else if (minutes === undefined) fail(n, 'Minuten ungültig.');
      else if (note.length > 400) fail(n, 'Hinweis zu lang.');
      else if (plan.days.some((d) => d.date === date && d.tplId === id)) fail(n, 'Dieses Training steht an dem Tag schon im Plan.');
      else {
        cur = { date, tplId: id, name, cat, minutes, note, exercises: [] };
        plan.days.push(cur);
      }
    } else if (f[0] === 'UE') {
      const [, id, name, sets, min, max, unit, side, kg, rest, tip] = f;
      const ex = {
        id, name, sets: intIn(sets || 'x', 1, 20), min: intIn(min || 'x', 1, 999), max: intIn(max || 'x', 1, 999),
        unit: { wdh: 'reps', s: 's' }[(unit || '').toLowerCase()], side: { ja: true, nein: false }[(side || '').toLowerCase()],
        kg: kg === '' ? null : /^\d{1,3}([.,]\d{1,2})?$/.test(kg || '') ? Number(kg.replace(',', '.')) : undefined,
        rest: rest === '' ? null : intIn(rest || 'x', 5, 900), tip: tip || '',
      };
      if (f.length !== 11) fail(n, 'UE braucht 11 Felder.');
      else if (!cur) fail(n, 'Übung ohne gültigen TAG davor.');
      else if (cur.cat !== 'kraft') fail(n, 'Übungen gehören nur zu Kraft-Einheiten.');
      else if (!ID_RE.test(id) || !name || name.length > 80) fail(n, 'Übung ohne gültige Kennung oder Namen.');
      else if (Object.values(ex).some((v) => v === undefined) || ex.max < ex.min) fail(n, `Werte bei „${name}“ ungültig.`);
      else if (ex.tip.length > 400) fail(n, 'Hinweis zu lang.');
      else if (cur.exercises.some((x) => x.id === id)) fail(n, `„${name}“ steht doppelt.`);
      else cur.exercises.push(ex);
    } else fail(n, 'Unbekannte Zeile.');
  }
  if (!errors.length && !plan.days.length) errors.push('Der Plan enthält keine Einheiten.');
  if (plan.days.length > MAX_DAYS) errors.push('Der Plan enthält zu viele Einheiten.');
  for (const d of plan.days) if (d.cat === 'kraft' && !d.exercises.length && !errors.length) errors.push(`„${d.name}“ am ${d.date} hat keine Übungen.`);
  if (errors.length) return { plan: null, errors };
  plan.days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { plan, errors };
}

/** Plan → Text im selben Format (zum Prüfen gespeicherter Pläne und zum Weitergeben) */
export function planText(p) {
  const c = (v) => (v == null ? '' : String(v).replace(/[;\r\n]+/g, ', '));
  return [
    [PLAN_HEAD, c(p.name), p.from, p.to].join(';'),
    ...p.days.flatMap((d) => [
      ['TAG', d.date, d.tplId, c(d.name), ART_LABEL[d.cat], c(d.minutes), c(d.note)].join(';'),
      ...d.exercises.map((e) => ['UE', e.id, c(e.name), e.sets, e.min, e.max, e.unit === 's' ? 's' : 'Wdh', e.side ? 'ja' : 'nein', c(e.kg), c(e.rest), c(e.tip)].join(';')),
    ]),
  ].join('\n');
}

let seen; // zuletzt geprüfter Wert, damit nicht jede Ansicht neu prüft
let seenPlan = null;
/** Gespeicherter Plan – nach denselben Regeln geprüft wie beim Einfügen (z. B. nach einem Backup) – oder null */
export function currentPlan() {
  const raw = S.meta.trainPlan;
  if (raw !== seen) {
    seen = raw;
    try { seenPlan = raw ? parsePlan(planText(raw)).plan : null; } catch { seenPlan = null; }
  }
  return seenPlan;
}

export const planCovers = (plan, date) => !!plan && date >= plan.from && date <= plan.to;
export const planOn = (plan, date) => (planCovers(plan, date) ? plan.days.filter((d) => d.date === date) : []);
export const planEntry = (plan, date, tplId) => planOn(plan, date).find((d) => d.tplId === tplId) || null;

/** Einheit auf einen anderen Tag legen (rein). Wirft, wenn dort schon dasselbe Training steht. */
export function movedPlan(plan, date, tplId, to) {
  if (!validDate(to)) throw new Error('Bitte ein gültiges Datum wählen.');
  if (planEntry(plan, to, tplId)) throw new Error('Dieses Training steht an dem Tag schon im Plan.');
  const p = structuredClone(plan);
  const d = p.days.find((x) => x.date === date && x.tplId === tplId);
  if (!d) throw new Error('Die Einheit steht nicht mehr im Plan.');
  d.date = to;
  if (to < p.from) p.from = to;
  if (to > p.to) p.to = to;
  if (span(p.from, p.to) > MAX_SPAN) throw new Error('Das Datum liegt zu weit vom Plan entfernt.');
  p.days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return p;
}
/**
 * Übungen des Plans, die in der gleichnamigen Vorlage fehlen, dort ergänzen (rein, getestet).
 * Es kommt nur dazu: Vorhandene Übungen, ihre Werte und ihre Reihenfolge bleiben, entfernt wird nichts.
 */
export function withPlanExercises(plan, templates) {
  const list = structuredClone(templates);
  const added = [];
  for (const t of list) {
    if (!Array.isArray(t.exercises)) continue;
    for (const d of plan?.days || []) {
      if (d.tplId !== t.id) continue;
      d.exercises.forEach((e, i) => {
        if (t.exercises.some((x) => x.id === e.id)) return;
        const all = plan.days.filter((x) => x.tplId === t.id).flatMap((x) => x.exercises).filter((x) => x.id === e.id);
        // hinter die Übung setzen, die im Plan davor steht
        const prev = t.exercises.findIndex((x) => x.id === d.exercises[i - 1]?.id);
        t.exercises.splice(i === 0 ? 0 : prev < 0 ? t.exercises.length : prev + 1, 0, {
          id: e.id, name: e.name, sets: e.sets, min: Math.min(...all.map((x) => x.min)), max: Math.max(...all.map((x) => x.max)),
          unit: e.unit, side: e.side, ...(e.rest ? { rest: e.rest } : {}), ...(e.tip ? { desc: e.tip } : {}),
        });
        added.push({ tpl: t.name, name: e.name });
      });
    }
  }
  return { list, added };
}
const addedText = (a) => a.map((x) => `${x.name} (${x.tpl})`).join(', ');

export const moveEntry = (date, tplId, to) => setMeta('trainPlan', movedPlan(currentPlan(), date, tplId, to));

// =====================================================================
// Anzeige
// =====================================================================
export function exLine(e) {
  const r = e.min === e.max ? `${e.max}` : `${e.min}–${e.max}`;
  return `${e.sets} × ${r}${e.unit === 's' ? ' s' : ''}${e.side ? ' pro Seite' : ''}${e.kg != null ? ` · ${fmtNum(e.kg)} kg` : ''}${e.rest ? ` · Pause ${e.rest} s` : ''}`;
}

export function entryHtml(d) {
  return `${d.minutes ? `<p class="small">${d.minutes} min</p>` : ''}${d.note ? `<p class="small">${esc(d.note)}</p>` : ''}
    ${d.exercises.length ? `<ul class="plan-ex">${d.exercises.map((e) => `<li><b>${esc(e.name)}</b><span>${esc(exLine(e))}</span>${e.tip ? `<span class="muted">${esc(e.tip)}</span>` : ''}</li>`).join('')}</ul>` : ''}`;
}

const isDone = (d) => S.sessions.some((s) => s.date === d.date && s.tplId === d.tplId);
const wd = (d) => fmtDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' });

function daysHtml(plan, status) {
  const today = isoDate();
  return plan.days.map((d) => {
    const st = !status ? '' : isDone(d) ? '<span class="wk-s ok">erledigt</span>' : d.date === today ? '<span class="wk-s plan">heute</span>' : d.date < today ? '<span class="wk-s">offen</span>' : '';
    return `<details class="plan-day"><summary><span>${esc(wd(d.date))}</span> <b>${esc(d.name)}</b> ${st}</summary>${entryHtml(d)}
      ${status ? `<a class="link small" href="#/kalender/${d.date}">Im Kalender öffnen oder verschieben ›</a>` : ''}</details>`;
  }).join('');
}

/** Bekannte Kennungen, damit Werte aus dem neuen Plan zum bisherigen Verlauf passen */
function knownIds() {
  const tpl = S.templates.map((t) => `${t.id} = ${t.name}`);
  const ex = new Map();
  for (const t of S.templates) for (const e of t.exercises || []) ex.set(e.id, e.name);
  for (const d of currentPlan()?.days || []) for (const e of d.exercises) if (!ex.has(e.id)) ex.set(e.id, e.name);
  return { tpl, ex: [...ex].map(([id, name]) => `${id} = ${name}`) };
}

export function planPrompt() {
  const k = knownIds();
  return `Gib mir unseren Trainingsplan als einen einzigen Codeblock in genau diesem Format aus. Kein Text im Codeblock außer diesen Zeilen, keine Strichpunkte innerhalb eines Feldes. Unbekanntes Gewicht, unbekannte Pause oder Minuten leer lassen.

${PLAN_HEAD};Name des Plans;Von (JJJJ-MM-TT);Bis (JJJJ-MM-TT)
TAG;Datum;Trainings-Kennung;Name;Art (Kraft, Cardio, HIIT oder Mobility);Minuten;Hinweis
UE;Übungs-Kennung;Name;Sätze;Wdh. von;Wdh. bis;Einheit (Wdh oder s);pro Seite (ja oder nein);Gewicht in kg;Pause in s;Hinweis

Jede Einheit beginnt mit TAG, darunter stehen bei Kraft ihre Übungen (UE). Pausentage nicht aufführen.
Verwende für Bekanntes diese Kennungen, für Neues eigene aus Kleinbuchstaben, Ziffern und Bindestrichen:
Trainings: ${k.tpl.join(', ')}
Übungen: ${k.ex.join(', ')}`;
}

export function renderPlan(root) {
  const plan = currentPlan();
  const done = plan ? plan.days.filter(isDone).length : 0;
  const missing = withPlanExercises(plan, S.templates);
  root.innerHTML = `
  ${plan ? `<section class="card">
    <h2>${esc(plan.name)}</h2>
    <p class="muted small">${esc(wd(plan.from))} bis ${esc(wd(plan.to))} · ${done} von ${plan.days.length} erledigt</p>
    ${daysHtml(plan, true)}
    <div class="row wrap gap-top"><a class="btn sm" href="#/kalender">Zum Kalender</a><button class="btn ghost sm" id="pDel">Plan entfernen</button></div>
    <p class="muted small">Bei stärkerem Schmerz, Schwellung oder Wegknicken: Training stoppen und die Physio kontaktieren. Laufen, Sprünge und Fußball gibt sie frei, nicht dieser Plan.</p>
  </section>` : ''}
  ${missing.added.length ? `<section class="card"><h3>Neue Übungen im Plan</h3>
    <p class="small">${esc(addedText(missing.added))} fehlt noch in deiner Vorlage. Ergänzt erscheint die Übung auch an Tagen ohne Plan.</p>
    <button class="btn block" id="pAdd">Zur Vorlage hinzufügen</button></section>` : ''}
  <section class="card" id="planIn">
    <h3>${plan ? 'Neuen Plan einfügen' : 'Trainingsplan einfügen'}</h3>
    <p class="small">Den Codeblock von Claude kopieren und hier einfügen. Du siehst zuerst eine Vorschau.</p>
    <button class="btn sm" id="pPaste">Plan einfügen</button>
    <details class="gap-top"><summary>Einfügen klappt nicht?</summary>
      <textarea id="pText" rows="4" aria-label="Plan von Claude einfügen" placeholder="${PLAN_HEAD};…"></textarea>
      <button class="btn ghost sm" id="pGo">Prüfen</button>
    </details>
    <div id="pPrev" aria-live="polite"></div>
    <details class="gap-top"><summary>Neuen Plan von Claude holen</summary>
      <p class="small">Plan im Chat besprechen, dann diese Frage dort einfügen. Sie enthält das Format und die Namen deiner Trainings und Übungen, sonst nichts.</p>
      <button class="btn ghost sm" id="pAsk">Frage kopieren</button>
    </details>
    <p class="muted small gap-top">Der Plan bleibt auf diesem Gerät und ist im Backup enthalten.</p>
  </section>`;

  const read = (text) => {
    const { plan: p, errors } = parsePlan(text);
    const box = $('#pPrev', root);
    if (!p) {
      box.innerHTML = `<div class="alert card" role="alert"><b>Nichts übernommen</b>${errors.map((e) => `<p class="small">${esc(e)}</p>`).join('')}</div>`;
      return;
    }
    const extra = withPlanExercises(p, S.templates);
    box.innerHTML = `<h3 class="gap-top">${esc(p.name)}</h3><p class="muted small">${esc(wd(p.from))} bis ${esc(wd(p.to))} · ${p.days.length} Einheiten</p>
      ${daysHtml(p, false)}
      <p class="small">${plan ? 'Ersetzt den bisherigen Plan. ' : ''}Deine eingetragenen Trainings bleiben unverändert.${extra.added.length ? ` Neu in deinen Vorlagen: ${esc(addedText(extra.added))}.` : ''}</p>
      <button class="btn block" id="pOk">Plan übernehmen</button>`;
    $('#pOk', box).addEventListener('click', async () => {
      if (extra.added.length) await saveTemplates(extra.list);
      await setMeta('trainPlan', p);
      toast('Plan übernommen');
      location.hash = `#/kalender/${p.from}`;
    });
  };
  $('#pPaste', root).addEventListener('click', async () => {
    let text;
    try { text = await navigator.clipboard.readText(); } catch {
      $('#planIn details', root).open = true;
      $('#pText', root).focus();
      toast('Bitte hier von Hand einfügen');
      return;
    }
    read(text);
  });
  $('#pGo', root).addEventListener('click', () => read($('#pText', root).value));
  $('#pAsk', root).addEventListener('click', () => copyText(planPrompt()));
  $('#pAdd', root)?.addEventListener('click', async () => {
    await saveTemplates(missing.list);
    toast('Zur Vorlage hinzugefügt');
    renderPlan(root);
  });
  $('#pDel', root)?.addEventListener('click', async () => {
    if (!await ask({ title: 'Plan entfernen?', text: 'Deine eingetragenen Trainings bleiben erhalten. Danach gelten wieder die festen Wochentage.', ok: 'Entfernen', danger: true })) return;
    await setMeta('trainPlan', null);
    toast('Plan entfernt');
    renderPlan(root);
  });
}

/** „Verschieben“ in der Tagesansicht: ein Datumsfeld je offener Einheit */
export function bindMove(body, after) {
  $$('[data-move]', body).forEach((b) => b.addEventListener('click', async () => {
    const to = b.parentElement.querySelector('input').value;
    try {
      await moveEntry(b.dataset.from, b.dataset.move, to);
    } catch (e) { toast(e.message, 'warn'); return; }
    toast(`Verschoben auf ${fmtDate(to)}`);
    after(to);
  }));
}
