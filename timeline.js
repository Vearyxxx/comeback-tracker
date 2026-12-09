// Gemeinsame Zeitachse: Schlaf, HRV, Ruhepuls, Training, Cardio, Knie, Befinden, Ernährung, Physio
// untereinander auf DERSELBEN Datumsachse. Antippen/Ziehen in einem Diagramm zeigt denselben Tag
// in allen Diagrammen (synchroner Cursor aus charts.js). Fehlende Tage bleiben Lücken.

import { S, setMeta } from './store.js';
import {
  $$, esc, isoDate, addDays, dateRange, fmtNum, fmtDate,
} from './utils.js';
import { lineChart, barChart, eventStrip } from './charts.js';
import { personalRef, sessMinutes } from './insights.js';
import { dayTotals } from './nutrition.js';
import { catOf, baseOf } from './workouts.js';

export const PERIODS = [14, 30, 90, 180];

/** Kraft/HIIT/Mobility-Minuten und Cardio-Minuten pro Tag (aus eingetragenen Einheiten) */
export function trainingByDay(sessions, dates, isCardio) {
  const m = {};
  for (const s of sessions) {
    const cardio = isCardio(s);
    const k = cardio ? 'cardio' : 'train';
    (m[s.date] ||= { train: 0, cardio: 0 })[k] += sessMinutes(s) ?? 0;
  }
  return {
    train: dates.map((d) => m[d]?.train || 0),
    cardio: dates.map((d) => m[d]?.cardio || 0),
  };
}

const day = (d, k) => S.days[d]?.[k] ?? null;

/** Messwerte der Zeitachse. build(dates) liefert das Diagramm. */
export const METRICS = [
  {
    id: 'sleep', label: 'Schlaf', build: (dates) => lineChart({
      labels: dates, values: dates.map((d) => (day(d, 'sleepMin') == null ? null : day(d, 'sleepMin') / 60)), color: 'var(--indigo)', fmt: (v) => `${fmtNum(v, 1)} h`, axisFmt: (v) => fmtNum(v, 1), band: refBand('sleepMin', (v) => v / 60), sync: 'tl',
    }),
  },
  { id: 'hrv', label: 'HRV', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => day(d, 'hrv')), color: 'var(--green)', fmt: (v) => `${Math.round(v)} ms`, axisFmt: (v) => Math.round(v), band: refBand('hrv', (v) => v), sync: 'tl' }) },
  { id: 'rhr', label: 'Ruhepuls', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => day(d, 'rhr')), color: 'var(--pink)', fmt: (v) => `${Math.round(v)} bpm`, axisFmt: (v) => Math.round(v), band: refBand('rhr', (v) => v), sync: 'tl' }) },
  { id: 'train', label: 'Training', build: (dates, t) => barChart({ labels: dates, values: t.train, color: 'var(--accent)', fmt: (v) => `${v} min`, sync: 'tl' }) },
  { id: 'cardio', label: 'Cardio', build: (dates, t) => barChart({ labels: dates, values: t.cardio, color: 'var(--blue)', fmt: (v) => `${v} min`, sync: 'tl' }) },
  { id: 'pain', label: 'Knie-Schmerz', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => day(d, 'pain')), color: 'var(--red)', yMin: 0, yMax: 10, fmt: (v) => fmtNum(v, 0), sync: 'tl' }) },
  { id: 'mood', label: 'Befinden', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => day(d, 'mood')), color: 'var(--blue)', yMin: 1, yMax: 5, fmt: (v) => fmtNum(v, 0), sync: 'tl' }) },
  { id: 'protein', label: 'Eiweiß', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).protein ?? null), color: 'var(--protein)', fmt: (v) => `${Math.round(v)} g`, axisFmt: (v) => Math.round(v), sync: 'tl' }) },
  { id: 'kcal', label: 'kcal', build: (dates) => lineChart({ labels: dates, values: dates.map((d) => dayTotals(d).kcal ?? null), color: 'var(--orange)', fmt: (v) => `${Math.round(v)} kcal`, axisFmt: (v) => Math.round(v), sync: 'tl' }) },
  { id: 'physio', label: 'Physio', build: (dates) => eventStrip({ labels: dates, events: physioEvents(dates), sync: 'tl' }) },
];
const DEFAULT_SHOW = ['sleep', 'hrv', 'rhr', 'train', 'cardio', 'pain', 'mood', 'protein', 'physio'];

function refBand(key, conv) {
  const r = personalRef(S.days, key, isoDate());
  return r?.lo != null ? { lo: conv(r.lo), hi: conv(r.hi) } : undefined;
}

export function physioEvents(dates, physio = S.physio || []) {
  const idx = Object.fromEntries(dates.map((d, i) => [d, i]));
  return physio.filter((p) => idx[p.date] != null).map((p) => ({ i: idx[p.date], text: `Physio${p.time ? ` ${p.time}` : ''}` }));
}

const settings = () => ({ period: 30, show: DEFAULT_SHOW, ...(S.meta.timeline || {}) });
const save = (patch) => setMeta('timeline', { ...settings(), ...patch });

export function render(root) {
  const { period, show } = settings();
  const today = isoDate();
  const dates = dateRange(addDays(today, -(period - 1)), today);
  const t = trainingByDay(S.sessions, dates, (s) => baseOf(catOf(s)) === 'cardio');
  const visible = METRICS.filter((m) => show.includes(m.id));
  const desc = (m) => {
    if (m.id === 'sleep') { const v = dates.map((d) => day(d, 'sleepMin')).filter((x) => x != null); return v.length ? `${v.length} Nächte` : ''; }
    if (['hrv', 'rhr', 'pain', 'mood'].includes(m.id)) return `${dates.filter((d) => day(d, m.id) != null).length} Werte`;
    if (m.id === 'train') return `${t.train.filter(Boolean).length} Tage · ${t.train.reduce((a, b) => a + b, 0)} min`;
    if (m.id === 'cardio') return `${t.cardio.filter(Boolean).length} Tage · ${t.cardio.reduce((a, b) => a + b, 0)} min`;
    if (m.id === 'protein' || m.id === 'kcal') return `${dates.filter((d) => dayTotals(d).has).length} Tage, geschätzt`;
    if (m.id === 'physio') return `${physioEvents(dates).length} Termine`;
    return '';
  };

  root.innerHTML = `
  <section class="card tl-head">
    <div class="row between wrap"><h2>Zeitachse</h2>
      <div class="seg" role="group" aria-label="Zeitraum">${PERIODS.map((n) => `<button class="chip ${period === n ? 'on' : ''}" data-p="${n}">${n} T</button>`).join('')}</div>
    </div>
    <p class="muted small">${esc(fmtDate(dates[0]))} – heute · Antippen oder Ziehen zeigt denselben Tag in allen Diagrammen. Leere Tage bleiben Lücken.</p>
    <div class="chips tl-chips" role="group" aria-label="Messwerte ein- und ausblenden">${METRICS.map((m) => `<button class="chip sm ${show.includes(m.id) ? 'on' : ''}" data-m="${m.id}">${esc(m.label)}</button>`).join('')}</div>
  </section>
  ${visible.length ? `<section class="card tl">${visible.map((m) => `<div class="tl-row"><div class="tl-l"><b>${esc(m.label)}</b><span class="muted tiny">${esc(desc(m))}</span></div>${m.build(dates, t)}</div>`).join('')}
    <p class="muted tiny">Getönte Fläche = dein persönlicher Normalbereich (mittlere 50 % der letzten 60 Tage), sobald genug Werte da sind. Training/Cardio = eingetragene Minuten. Ernährung = Schätzwerte, nur Tage mit Einträgen.</p></section>`
    : '<section class="card"><p class="muted">Kein Messwert ausgewählt. Oben antippen, um Messwerte einzublenden.</p></section>'}`;

  $$('[data-p]', root).forEach((b) => b.addEventListener('click', async () => { await save({ period: Number(b.dataset.p) }); render(root); }));
  $$('[data-m]', root).forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.m;
    const cur = settings().show;
    await save({ show: cur.includes(id) ? cur.filter((x) => x !== id) : METRICS.map((m) => m.id).filter((x) => x === id || cur.includes(x)) });
    render(root);
  }));
}
