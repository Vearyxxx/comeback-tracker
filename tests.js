// Tests für Berechnungen – laufen im Browser gegen die echten Module (tests.html).
// Es werden KEINE Daten gespeichert: alle Tests arbeiten mit eigenen Test-Objekten.

import { ampel, loadHints, green3w } from './logic.js';
import {
  formScore, personalBase, periodStats, compareWindow, insights, monthPeriods, quarterPeriods, mean, median, MIN_PARTS,
} from './insights.js';
import { parseNutrition } from './nutrition.js';
import { addDays, dateRange, weekStart } from './utils.js';

const results = [];
let group = '';
const section = (name) => { group = name; };
function ok(name, cond, info = '') { results.push({ group, name, pass: !!cond, info }); }
function eq(name, actual, expected) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ group, name, pass, info: pass ? '' : `erwartet ${JSON.stringify(expected)}, erhalten ${JSON.stringify(actual)}` });
}

const T = '2026-12-08';
const mk = (list) => Object.fromEntries(list.map((d) => [d.date, d]));

// ---------- Knie-Ampel ----------
section('Knie-Ampel');
eq('ohne Eintrag keine Ampel', ampel(undefined).color, null);
eq('Schmerz 0, ohne Morgen-Check → grün vorläufig', [ampel({ pain: 0 }).color, ampel({ pain: 0 }).provisional], ['green', true]);
eq('Schmerz 0 + morgens frei → grün endgültig', [ampel({ pain: 0, morning: 'free' }).color, ampel({ pain: 0, morning: 'free' }).provisional], ['green', false]);
eq('Schmerz 3 → gelb', ampel({ pain: 3 }).color, 'yellow');
eq('Schmerz 5 → rot', ampel({ pain: 5 }).color, 'red');
eq('Schwellung → rot', ampel({ pain: 0, swelling: true }).color, 'red');
eq('Warnzeichen → rot', ampel({ alarms: { givingWay: true } }).color, 'red');
eq('morgens deutlich schlechter → rot', ampel({ morning: 'muchWorse' }).color, 'red');

section('Erholungs-Hinweise');
{
  const days = mk([{ date: T, sleepMin: 300 }, { date: addDays(T, -1), sleepMin: 320 }, { date: addDays(T, -2), sleepMin: 480 }]);
  eq('2 von 3 Nächten < 6 h → Hinweis', loadHints(days, T).length, 1);
  eq('fehlende Nächte zählen nicht als kurz', loadHints(mk([{ date: T, sleepMin: 300 }]), T).length, 0);
}
{
  const list = dateRange(addDays(T, -20), T).map((date) => ({ date, pain: 0, morning: 'free' }));
  ok('3 Wochen grün → Kriterium erfüllt', green3w(mk(list), T).met);
  ok('nur 10 erfasste Tage → nicht erfüllt', !green3w(mk(list.slice(-10)), T).met);
}

// ---------- Hilfen ----------
section('Statistik-Hilfen');
eq('Median ungerade', median([3, 1, 2]), 2);
eq('Median gerade', median([1, 2, 3, 4]), 2.5);
eq('Mittelwert ignoriert null', mean([2, null, 4]), { avg: 3, n: 2 });
eq('Mittelwert leer → null, n=0', mean([null, undefined]), { avg: null, n: 0 });

// ---------- Tagesform ----------
section('Tagesform-Score');
eq('kein Eintrag → kein Score', formScore({}, T).score, null);
eq(`unter ${MIN_PARTS} Werten → kein Score`, formScore(mk([{ date: T, pain: 0, mood: 5 }]), T).score, null);
{
  const f = formScore(mk([{ date: T, pain: 0, mood: 5, sleepScore: 100 }]), T);
  eq('3 perfekte Werte → 100', f.score, 100);
  eq('fehlende Werte werden gelistet, nicht als 0 gerechnet', f.missing.length, 4);
}
{
  const f = formScore(mk([{ date: T, pain: 10, mood: 1, sleepScore: 0 }]), T);
  eq('3 schlechteste Werte → 0', f.score, 0);
}
{
  const f = formScore(mk([{ date: T, pain: 2, mood: 4, sleepScore: 70, swelling: true }]), T);
  const knee = f.parts.find((p) => p.k === 'knee');
  eq('Schwellung deckelt Knie-Teil auf 30', knee.score, 30);
}
{
  const f = formScore(mk([{ date: T, pain: 0, mood: 5, sleepScore: 90, alarms: { locking: true } }]), T);
  eq('Warnzeichen → Knie-Teil 0', f.parts.find((p) => p.k === 'knee').score, 0);
}
{
  // 10 Tage HRV 60 vor T → persönliche Basis 60
  const prior = dateRange(addDays(T, -10), addDays(T, -1)).map((date) => ({ date, hrv: 60, rhr: 50 }));
  const days = mk([...prior, { date: T, hrv: 60, rhr: 50, mood: 3 }]);
  const b = personalBase(days, T, 'hrv');
  eq('persönliche Basis = Median der Vortage', [b.value, b.source, b.n], [60, 'personal', 10]);
  const f = formScore(days, T);
  eq('HRV = Basis → 50', f.parts.find((p) => p.k === 'hrv').score, 50);
  eq('Ruhepuls = Basis → 50', f.parts.find((p) => p.k === 'rhr').score, 50);
  eq('Befinden 3 → 50', f.parts.find((p) => p.k === 'mood').score, 50);
  eq('Score aus 3 Teilen = 50', f.score, 50);
  const f2 = formScore(mk([...prior, { date: T, hrv: 72, rhr: 44, mood: 3 }]), T);
  eq('HRV +20 % → 100', f2.parts.find((p) => p.k === 'hrv').score, 100);
  eq('Ruhepuls −6 → 98', f2.parts.find((p) => p.k === 'rhr').score, 98);
}
{
  const b = personalBase(mk([{ date: addDays(T, -1), hrv: 80 }]), T, 'hrv');
  eq('zu wenig eigene Werte → fester Ausgangswert', b.source, 'fixed');
}

// ---------- Zeiträume ----------
section('Zeiträume');
{
  const days = mk([{ date: T, rhr: 50, pain: 1 }, { date: addDays(T, -1), rhr: 54 }]);
  const sessions = [{ date: T, kind: 'cardio', cardio: { minutes: 30 } }, { date: addDays(T, -2), kind: 'strength', duration: 45 }, { date: addDays(T, -2), kind: 'strength' }];
  const s = periodStats(days, sessions, addDays(T, -6), T);
  eq('Trainings im Zeitraum', s.trainings, 3);
  eq('Minuten nur aus Einheiten mit Dauer', [s.minutes, s.minutesN], [75, 2]);
  eq('Ø Ruhepuls nur aus erfassten Tagen', s.rhr, { avg: 52, n: 2 });
  eq('Tage mit Eintrag', s.entries, 2);
  const c = compareWindow(days, sessions, T, 7);
  eq('Vergleich: Vorperiode ohne Daten → n=0', c.prev.rhr.n, 0);
}
eq('Monate: aktueller Monat zuerst', monthPeriods(T, 2).map((p) => [p.label, p.from, p.to]), [['Dez 2026', '2026-12-01', T], ['Nov 2026', '2026-11-01', '2026-11-30']]);
eq('Monate über Jahreswechsel', monthPeriods('2027-01-15', 2).map((p) => p.label), ['Jan 2027', 'Dez 2026']);
eq('Quartale', quarterPeriods(T, 2).map((p) => [p.label, p.from, p.to]), [['Q4 2026', '2026-10-01', T], ['Q3 2026', '2026-07-01', '2026-09-30']]);

// ---------- Insights ----------
section('Performance Insights');
eq('ohne Daten keine Aussagen', insights({}, [], T).length, 0);
{
  const prev = dateRange(addDays(T, -34), addDays(T, -7)).map((date) => ({ date, rhr: 50 }));
  const cur = dateRange(addDays(T, -6), T).map((date) => ({ date, rhr: 55 }));
  const list = insights(mk([...prev, ...cur]), [], T);
  const r = list.find((x) => x.icon === '❤️');
  ok('Ruhepuls +5 wird erkannt', r && /gestiegen/.test(r.title), r?.title);
  ok('Aussage nennt Datengrundlage (n)', r && /7 Werte/.test(r.basis) && /28 Werte/.test(r.basis), r?.basis);
}
{
  const cur = dateRange(addDays(T, -6), T).map((date) => ({ date, rhr: 55 }));
  ok('ohne Vergleichszeitraum keine Ruhepuls-Aussage', !insights(mk(cur), [], T).some((x) => x.icon === '❤️'));
}
{
  const ws = weekStart(T);
  const sessions = [1, 2, 3, 4].flatMap((i) => [0, 2, 4].map((k) => ({ date: addDays(addDays(ws, -7 * i), k), kind: 'strength' })));
  const c = insights({}, sessions, T).find((x) => x.icon === '📅');
  ok('Trainingskonstanz 4 von 4 Wochen', c && /4 von 4/.test(c.title), c?.title);
}

// ---------- Ernährung: Claude-Antwort lesen ----------
section('Claude-Antwort lesen');
eq('Tagessumme mit Liste', parseNutrition('Frühstück\n- Eiweiß: 20 g\n\nTagessumme:\n- Eiweiß: 85 g\n- Kohlenhydrate: 300 g\n- Fett: 80 g\n- Kalorien: 2.400 kcal'),
  { protein: 85, carbs: 300, fat: 80, kcal: 2400, mode: 'total', n: 1 });
eq('Markdown-Tabelle mit Gesamt', parseNutrition('| | Eiweiß | KH | Fett |\n|--|--|--|--|\n| Mittag | 40 | 100 | 20 |\n| **Gesamt** | 90 | 320 | 85 |'),
  { protein: 90, carbs: 320, fat: 85, mode: 'total', n: 1 });
eq('Bereich → Mitte', parseNutrition('Gesamt: Eiweiß 80–90 g, Fett 70 g').protein, 85);
eq('ohne Summe: Einträge addiert', parseNutrition('E 20 g / KH 50 g\nE 30 g / KH 70 g'), { protein: 50, carbs: 120, mode: 'sum', n: 2 });
eq('Prozentangaben werden ignoriert', parseNutrition('Protein 95g, 30 % aus Fett').fat, undefined);
eq('kein Text → nichts erkannt', parseNutrition('').mode, 'none');

// ---------- Ausgabe ----------
const pass = results.filter((r) => r.pass).length;
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = `<h1 class="${pass === results.length ? 'ok' : 'bad'}">${pass} von ${results.length} Tests bestanden</h1>${
  groups.map((g) => `<h2>${g}</h2><ul>${results.filter((r) => r.group === g).map((r) => `<li class="${r.pass ? 'ok' : 'bad'}">${r.pass ? '✓' : '✗'} ${r.name}${r.info ? ` <small>${r.info.replace(/</g, '&lt;')}</small>` : ''}</li>`).join('')}</ul>`).join('')}`;
window.testResults = { pass, total: results.length, failed: results.filter((r) => !r.pass) };
