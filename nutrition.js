// Ernährung: Mahlzeiten mit Foto, sofortige Nährwert-Schätzung (optional per Claude), Tagessummen.

import {
  S, saveMeal, deleteMeal, addPhoto, getPhoto, getMeal, setMeta,
} from '../store.js';
import {
  $, $$, esc, isoDate, addDays, fmtDate, fmtNum, num, toast, resizeImage,
} from '../utils.js';
import { estimateMeal } from '../ai.js';

export const MEAL_TYPES = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack', 'Getränk'];

let root;
let date;
let mealType = null;
let editing = null;            // ID der Mahlzeit im Bearbeiten-Modus
const running = new Map();     // laufende Schätzungen: mealId → true
const errors = new Map();      // letzte Fehlermeldung je Mahlzeit
let urls = [];

const aiReady = () => !!S.meta.aiKey && S.meta.aiEnabled !== false;

function defaultType() {
  const h = new Date().getHours();
  return h < 10 ? 'Frühstück' : h < 15 ? 'Mittagessen' : h < 17 ? 'Snack' : 'Abendessen';
}

export function mealsOf(d) {
  return S.meals.filter((m) => m.date === d).sort((a, b) => ((a.time || '') < (b.time || '') ? -1 : 1));
}

/** Tagessumme – nur Mahlzeiten mit Werten zählen */
export function dayTotals(d) {
  const list = mealsOf(d);
  const withVals = list.filter((m) => m.protein != null || m.carbs != null || m.fat != null);
  if (!withVals.length) return { count: list.length, counted: 0 };
  const sum = (k) => withVals.reduce((n, m) => n + (m[k] || 0), 0);
  return { count: list.length, counted: withVals.length, protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'), kcal: sum('kcal') };
}

function latestWeight(d) {
  return Object.values(S.weeks).filter((w) => (w.date || w.week) <= d).sort((a, b) => (a.week < b.week ? 1 : -1))[0]?.weight ?? null;
}

export function render(el, d) {
  root = el;
  date = d && d <= isoDate() ? d : isoDate();
  mealType = mealType || defaultType();
  editing = null;
  keepDesc = '';
  draw();
}

let keepDesc = '';

async function draw() {
  const typed = $('#mdesc', root);
  if (typed) keepDesc = typed.value; // Eingabe nicht verlieren, wenn eine Schätzung fertig wird
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  const isToday = date === isoDate();
  const meals = mealsOf(date);
  const t = dayTotals(date);
  const kg = latestWeight(date);
  const targets = S.meta.nutritionTargets || {};

  const photos = {};
  for (const m of meals) {
    if (m.photoId == null) continue;
    const p = await getPhoto(m.photoId);
    if (p?.blob) { photos[m.id] = URL.createObjectURL(p.blob); urls.push(photos[m.id]); }
  }

  root.innerHTML = `
  <section class="card">
    <div class="row between">
      <button class="btn ghost sm" data-nav="-1" aria-label="Vortag">‹</button>
      <div class="center grow">
        <div class="h2">${isToday ? 'Heute' : esc(fmtDate(date, { weekday: 'long' }))}</div>
        <input type="date" id="d" value="${date}" max="${isoDate()}" class="date-inline">
      </div>
      <button class="btn ghost sm" data-nav="1" ${isToday ? 'disabled' : ''} aria-label="Folgetag">›</button>
    </div>
  </section>

  <section class="card totals">
    <h3>Tagessumme</h3>
    ${t.counted ? `
      <div class="macros big">
        ${macro('Eiweiß', t.protein, 'g', targets.protein, 'p')}
        ${macro('Kohlenh.', t.carbs, 'g', targets.carbs, 'c')}
        ${macro('Fett', t.fat, 'g', targets.fat, 'f')}
        ${macro('kcal', t.kcal, '', targets.kcal, 'k')}
      </div>
      <div class="muted small">${t.counted} von ${t.count} Mahlzeiten mit Werten${kg ? ` · Eiweiß ${fmtNum(t.protein / kg, 1)} g/kg (bei ${fmtNum(kg, 1)} kg)` : ''} · Schätzwerte, keine exakten Messungen</div>`
    : `<p class="muted">${t.count ? 'Noch keine Werte – Schätzung läuft oder manuell eintragen.' : 'Noch nichts eingetragen.'}</p>`}
  </section>

  <section class="card">
    <h3>Mahlzeit hinzufügen</h3>
    <div class="chips" id="mtype">${MEAL_TYPES.map((x) => `<button class="chip ${mealType === x ? 'on' : ''}" data-v="${x}">${x}</button>`).join('')}</div>
    <label class="lbl" for="mdesc">Beschreibung <span class="muted">(optional, verbessert die Schätzung)</span></label>
    <textarea id="mdesc" rows="2" placeholder="z. B. 2 Scheiben Vollkornbrot mit Butter und 1 Ei, 300 ml Milch">${esc(keepDesc)}</textarea>
    <div class="grid2 gap-top">
      <label class="btn filebtn">📷 Foto<input id="mfile" type="file" accept="image/*" multiple hidden></label>
      <button class="btn ghost" id="mtext">Nur Text</button>
    </div>
    <p class="muted small">${aiReady() ? '✨ Nährwerte werden nach dem Speichern automatisch von Claude geschätzt.' : 'Automatische Schätzung ist nicht eingerichtet (siehe unten). Werte kannst du manuell eintragen.'}</p>
  </section>

  ${meals.map((m) => mealCard(m, photos[m.id])).join('') || ''}

  <section class="card">
    <details ${S.meta.aiKey ? '' : 'open'}>
      <summary><b>Automatische Schätzung (Claude)</b> ${aiReady() ? '<span class="ok-badge">aktiv</span>' : '<span class="muted small">nicht aktiv</span>'}</summary>
      <p class="small">Die Schätzung nutzt die Claude API mit deinem eigenen API-Schlüssel. Pro Mahlzeit werden <b>nur das Foto und die Beschreibung</b> an Anthropic gesendet – keine Knie-, Trainings- oder Garmin-Daten. Kosten: ca. 1–3 Cent pro Foto, abgerechnet über dein API-Konto.</p>
      <p class="small muted">Schlüssel erstellen: console.anthropic.com → API Keys (eigenes Konto, Guthaben aufladen). Der Schlüssel bleibt nur auf diesem Gerät und wird nicht ins Backup geschrieben.</p>
      <label class="lbl" for="aikey">API-Schlüssel</label>
      <input id="aikey" type="password" autocomplete="off" placeholder="${S.meta.aiKey ? '•••••••• gespeichert' : 'sk-ant-…'}">
      <label class="check"><input type="checkbox" id="aion" ${S.meta.aiEnabled !== false ? 'checked' : ''}> Nach dem Speichern automatisch schätzen</label>
      <div class="row wrap"><button class="btn sm" id="aisave">Speichern</button>${S.meta.aiKey ? '<button class="btn danger sm" id="aidel">Schlüssel entfernen</button>' : ''}</div>
    </details>
  </section>

  <section class="card">
    <details>
      <summary><b>Tagesziele</b> <span class="muted small">optional, z. B. mit Physio oder Ernährungsberatung festgelegt</span></summary>
      <div class="grid2">
        ${['protein', 'carbs', 'fat', 'kcal'].map((k) => `<div class="field"><label>${{ protein: 'Eiweiß (g)', carbs: 'Kohlenhydrate (g)', fat: 'Fett (g)', kcal: 'kcal' }[k]}</label>
          <input data-target="${k}" inputmode="numeric" value="${targets[k] ?? ''}" placeholder="–"></div>`).join('')}
      </div>
      <button class="btn ghost sm" id="tsave">Ziele speichern</button>
    </details>
  </section>`;
  bind();
}

function macro(label, v, unit, target, cls) {
  const pct = target ? Math.min(100, Math.round((v / target) * 100)) : null;
  return `<div class="mac ${cls}"><div class="v">${fmtNum(v, 0)}${unit ? ` ${unit}` : ''}</div><div class="l">${label}${target ? ` / ${target}` : ''}</div>
    ${pct != null ? `<div class="bar"><span style="width:${pct}%"></span></div>` : ''}</div>`;
}

function mealCard(m, img) {
  const isRunning = running.has(m.id);
  const err = errors.get(m.id);
  const has = m.protein != null || m.carbs != null || m.fat != null;
  const src = m.source === 'ki' ? `geschätzt von Claude${m.confidence ? ` · Sicherheit ${m.confidence}` : ''}`
    : m.source === 'ki-korrigiert' ? 'Claude-Schätzung, von dir korrigiert' : m.source === 'manuell' ? 'manuell eingetragen' : '';

  if (editing === m.id) {
    return `<section class="card meal" data-id="${m.id}">
      <div class="chips">${MEAL_TYPES.map((x) => `<button class="chip ${m.type === x ? 'on' : ''}" data-etype="${x}">${x}</button>`).join('')}</div>
      <div class="grid2 gap-top">
        <div class="field"><label>Uhrzeit</label><input type="time" data-e="time" value="${m.time || ''}"></div>
        <div class="field"><label>Datum</label><input type="date" data-e="date" value="${m.date}" max="${isoDate()}"></div>
        <div class="field"><label>Eiweiß (g)</label><input data-e="protein" inputmode="decimal" value="${m.protein ?? ''}"></div>
        <div class="field"><label>Kohlenhydrate (g)</label><input data-e="carbs" inputmode="decimal" value="${m.carbs ?? ''}"></div>
        <div class="field"><label>Fett (g)</label><input data-e="fat" inputmode="decimal" value="${m.fat ?? ''}"></div>
        <div class="field"><label>kcal <span class="muted">(leer = berechnet)</span></label><input data-e="kcal" inputmode="numeric" value="${m.kcal ?? ''}"></div>
      </div>
      <label class="lbl">Beschreibung</label><textarea data-e="desc" rows="2">${esc(m.desc || '')}</textarea>
      <div class="row wrap gap-top"><button class="btn sm" data-act="esave">Speichern</button><button class="btn ghost sm" data-act="ecancel">Abbrechen</button></div>
    </section>`;
  }

  return `<section class="card meal" data-id="${m.id}">
    <div class="meal-row">
      ${img ? `<img class="thumb" src="${img}" alt="Foto der Mahlzeit" data-act="zoom">` : '<div class="thumb none">🍽️</div>'}
      <div class="grow">
        <div class="row between"><b>${esc(m.type || 'Mahlzeit')}</b><span class="muted small">${esc(m.time || '')}</span></div>
        ${m.desc ? `<div class="small">${esc(m.desc)}</div>` : ''}
        ${has ? `<div class="macros">
            <span class="pill p">E ${fmtNum(m.protein, 0)} g</span><span class="pill c">KH ${fmtNum(m.carbs, 0)} g</span>
            <span class="pill f">F ${fmtNum(m.fat, 0)} g</span><span class="pill k">${fmtNum(m.kcal, 0)} kcal</span></div>
          <div class="muted small">${esc(src)}</div>` : ''}
        ${isRunning ? '<div class="small working"><span class="spinner"></span> Claude schätzt …</div>' : ''}
        ${err && !isRunning ? `<div class="small err">⚠️ ${esc(err)}</div>` : ''}
      </div>
    </div>
    ${m.items?.length ? `<details class="items"><summary class="small">Einzelposten (${m.items.length})</summary>
      <table class="simple small"><tbody>${m.items.map((i) => `<tr><td>${esc(i.name)}<br><span class="muted">${esc(i.amount)}</span></td>
        <td>E ${i.protein}</td><td>KH ${i.carbs}</td><td>F ${i.fat}</td><td>${i.kcal}</td></tr>`).join('')}</tbody></table>
      ${m.note ? `<p class="muted small">${esc(m.note)}</p>` : ''}</details>` : ''}
    <div class="row wrap gap-top">
      ${aiReady() && !isRunning ? `<button class="btn ghost sm" data-act="ai">${has ? 'Neu schätzen' : 'Schätzen'}</button>` : ''}
      <button class="btn ghost sm" data-act="edit">${has ? 'Bearbeiten' : 'Werte eintragen'}</button>
      <button class="x" data-act="del" aria-label="Mahlzeit löschen">🗑</button>
    </div>
  </section>`;
}

async function runEstimate(meal) {
  running.set(meal.id, true);
  errors.delete(meal.id);
  redrawIfVisible(meal.date);
  try {
    const blob = meal.photoId != null ? (await getPhoto(meal.photoId))?.blob : null;
    const est = await estimateMeal({ blob, desc: meal.desc, type: meal.type }, S.meta.aiKey);
    const cur = S.meals.find((x) => x.id === meal.id);
    if (cur) {
      await saveMeal({
        ...cur, ...est, source: 'ki', estimatedAt: new Date().toISOString(),
      });
    }
  } catch (e) {
    errors.set(meal.id, e.message);
  } finally {
    running.delete(meal.id);
    redrawIfVisible(meal.date);
  }
}

/** Ungespeicherte Änderung (Mahlzeit-Art) verwerfen */
async function reloadMeal(id) {
  const fresh = await getMeal(id);
  if (fresh) S.meals = S.meals.map((x) => (x.id === id ? fresh : x));
}

function redrawIfVisible(d) {
  if (root?.isConnected && d === date && editing == null) draw();
}

async function addMeals(files, desc) {
  const time = new Date().toTimeString().slice(0, 5);
  const created = [];
  if (!files.length) {
    created.push(await saveMeal({ date, time: date === isoDate() ? time : '', type: mealType, desc }));
  }
  for (const f of files) {
    try {
      const photoId = await addPhoto({ date, blob: await resizeImage(f), added: new Date().toISOString() });
      created.push(await saveMeal({ date, time: date === isoDate() ? time : '', type: mealType, desc, photoId }));
    } catch {
      toast('Ein Foto konnte nicht gelesen werden');
    }
  }
  toast(created.length > 1 ? `${created.length} Mahlzeiten gespeichert` : 'Mahlzeit gespeichert');
  const typed = $('#mdesc', root);
  if (typed) typed.value = '';
  keepDesc = '';
  draw();
  if (aiReady()) created.forEach((m) => runEstimate(m));
}

function bind() {
  $$('[data-nav]', root).forEach((b) => b.addEventListener('click', () => {
    location.hash = `#/essen/${addDays(date, Number(b.dataset.nav))}`;
  }));
  $('#d', root).addEventListener('change', (e) => { if (e.target.value) location.hash = `#/essen/${e.target.value}`; });

  $('#mtype', root).addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    mealType = v;
    $$('#mtype .chip', root).forEach((c) => c.classList.toggle('on', c.dataset.v === v));
  });
  $('#mfile', root).addEventListener('change', (e) => {
    const files = [...e.target.files];
    if (files.length) addMeals(files, $('#mdesc', root).value.trim());
  });
  $('#mtext', root).addEventListener('click', () => {
    const desc = $('#mdesc', root).value.trim();
    if (!desc) { toast('Bitte kurz beschreiben, was du gegessen hast'); return; }
    addMeals([], desc);
  });

  $$('.meal', root).forEach((card) => {
    const m = S.meals.find((x) => x.id === Number(card.dataset.id));
    card.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-act],[data-etype]');
      if (!t) return;
      if (t.dataset.etype) {
        m.type = t.dataset.etype;
        $$('[data-etype]', card).forEach((c) => c.classList.toggle('on', c === t));
        return;
      }
      const act = t.dataset.act;
      if (act === 'ai') runEstimate(m);
      else if (act === 'edit') { editing = m.id; draw(); }
      else if (act === 'ecancel') { editing = null; await reloadMeal(m.id); draw(); }
      else if (act === 'esave') {
        const val = (k) => $(`[data-e="${k}"]`, card).value;
        const upd = {
          ...m,
          date: val('date') || m.date,
          time: val('time'),
          desc: val('desc').trim(),
          protein: num(val('protein')),
          carbs: num(val('carbs')),
          fat: num(val('fat')),
          kcal: num(val('kcal')),
        };
        if (upd.kcal == null && (upd.protein != null || upd.carbs != null || upd.fat != null)) {
          upd.kcal = Math.round((upd.protein || 0) * 4 + (upd.carbs || 0) * 4 + (upd.fat || 0) * 9);
        }
        const changed = ['protein', 'carbs', 'fat', 'kcal'].some((k) => upd[k] !== m[k]);
        if (changed) upd.source = m.source === 'ki' || m.source === 'ki-korrigiert' ? 'ki-korrigiert' : 'manuell';
        await saveMeal(upd);
        editing = null;
        toast('Gespeichert');
        draw();
      } else if (act === 'del') {
        if (!confirm('Diese Mahlzeit samt Foto löschen?')) return;
        await deleteMeal(m);
        draw();
      } else if (act === 'zoom') {
        const ov = document.createElement('div');
        ov.className = 'overlay';
        ov.innerHTML = `<img src="${t.src}" alt=""><button class="btn ghost sm">Schließen</button>`;
        ov.addEventListener('click', () => ov.remove());
        root.appendChild(ov);
      }
    });
  });

  $('#aisave', root).addEventListener('click', async () => {
    const key = $('#aikey', root).value.trim();
    if (key && !key.startsWith('sk-ant-')) { toast('Das sieht nicht nach einem Anthropic-Schlüssel aus (sk-ant-…)'); return; }
    if (key) await setMeta('aiKey', key);
    await setMeta('aiEnabled', $('#aion', root).checked);
    toast('Einstellung gespeichert');
    draw();
  });
  $('#aidel', root)?.addEventListener('click', async () => {
    if (!confirm('API-Schlüssel von diesem Gerät entfernen?')) return;
    await setMeta('aiKey', null);
    draw();
  });
  $('#tsave', root).addEventListener('click', async () => {
    const t = {};
    $$('[data-target]', root).forEach((i) => { const v = num(i.value); if (v != null) t[i.dataset.target] = v; });
    await setMeta('nutritionTargets', t);
    toast('Ziele gespeichert');
    draw();
  });
}
