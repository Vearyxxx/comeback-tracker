// Tests für Berechnungen – laufen im Browser gegen die echten Module (tests.html).
// Echte Daten werden nie berührt: Tests arbeiten mit eigenen Test-Objekten, Datenbank-Tests
// mit einer eigenen Test-Datenbank („comeback-tracker-test“), die am Ende wieder gelöscht wird.

import { ampel, loadHints, green3w, ADVICE } from './logic.js';
import {
  kneeStats, rolling, painTrend, activityReactions, phaseProgress, nextAppointment, physioNotes,
} from './knee.js';
import { DISCLAIMER, ask, askText } from './common.js';
import { lineChart, barChart } from './charts.js';
import {
  setVolume, sessionVolume, sessionSets, exerciseHistory, personalBests, newBests, cardioStats, weekAgg, weekCompare, exerciseIndex,
} from './trainstats.js';
import {
  weekPlan, isoDow, applyCustomCats, CATS, baseOf, catOf,
} from './workouts.js';
import {
  formScore, personalBase, periodStats, compareWindow, insights, monthPeriods, quarterPeriods, mean, median, MIN_PARTS,
} from './insights.js';
import { parseNutrition } from './nutrition.js';
import {
  parseGrams, scaleItem, fromPer100, sumItems, kcalFrom, kcalRange, incompleteReasons, avgTotals, nutritionPeriods,
} from './foods.js';
import {
  appleAcc, appleLine, appleFinish, appleTime, garminAcc, garminJson, garminFinish, garminActivitiesCsv, isActivityCsv, dailyCsv, planImport, possibleDuplicate,
} from './healthimport.js';
import { dayInfo, periodSummary } from './calendar.js';
import { addDays, dateRange, weekStart } from './utils.js';
import * as db from './db.js';
import {
  S, loadAll, saveSession, deleteSession, saveDay, listTrash, restoreFromTrash, purgeTrash,
} from './store.js';
import {
  canonical, sha256, verifyChecksum, parseBackupText, validateBackup, encryptText, decryptText, readBackup,
  restoreBackup, undoRestore, getSnapshot, buildBackup, backupDue, countsOf, BackupError,
} from './backup.js';

// Datenbank-Tests laufen in einer EIGENEN Test-Datenbank – echte Daten werden nie berührt.
db.useDatabase('comeback-tracker-test');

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
eq('Ballaststoffe in der Tagessumme', parseNutrition('Tagessumme:\n- Eiweiß: 90 g\n- Ballaststoffe: 28 g\n- Fett: 70 g').fiber, 28);

section('Ernährung: Lebensmittel & Auswertung');
eq('Menge „150 g“', parseGrams('150 g'), 150);
eq('Menge „0,3 l“ → 300', parseGrams('0,3 l'), 300);
eq('Menge ohne Einheit → leer', parseGrams('1 Stück'), null);
eq('Menge umrechnen (proportional)', (({ grams, protein, kcal }) => ({ grams, protein, kcal }))(scaleItem({ name: 'Reis', grams: 100, protein: 2.5, kcal: 130 }, 250)), { grams: 250, protein: 6.3, kcal: 325 });
eq('leere Werte bleiben leer beim Umrechnen', scaleItem({ grams: 100, protein: 10 }, 50).fat, undefined);
eq('pro 100 g → Menge', fromPer100({ protein: 20, kcal: 150 }, 200), { protein: 40, kcal: 300 });
eq('Summe der Posten, fehlende bleiben leer', sumItems([{ protein: 10, fiber: 2 }, { protein: 5.5 }]), { protein: 15.5, carbs: null, fat: null, fiber: 2, kcal: null });
eq('kcal aus Makros 4/4/9', kcalFrom({ protein: 10, carbs: 20, fat: 10 }), 210);
eq('kcal ohne Makros → leer', kcalFrom({}), null);
eq('Unsicherheits-Spanne', kcalRange({ kcal: 600, rangePct: 25 }), { lo: 450, hi: 750, pct: 25 });
eq('keine Spanne ohne Angabe', kcalRange({ kcal: 600 }), null);
eq('Tageswerte gelten als vollständig', incompleteReasons([{ kind: 'day', protein: 100 }]), []);
eq('nichts eingetragen', incompleteReasons([]), ['nichts eingetragen']);
eq('Mahlzeit ohne Werte + nur 1 Hauptmahlzeit', incompleteReasons([{ type: 'Frühstück' }, { type: 'Snack', protein: 10 }]), ['1 Mahlzeit ohne Werte', 'nur 1 von 3 Hauptmahlzeiten']);
eq('zwei Hauptmahlzeiten mit Werten = vollständig', incompleteReasons([{ type: 'Frühstück', kcal: 400 }, { type: 'Abendessen', protein: 30 }]), []);
{
  const a = avgTotals([{ protein: 100, fiber: null }, { protein: 80, fiber: 30 }, { protein: null }]);
  eq('Durchschnitt ignoriert leere Tage', [a.protein.v, a.protein.n, a.fiber.v, a.fiber.n, a.kcal.v], [90, 2, 30, 1, null]);
  const w = nutritionPeriods('week', 3, '2026-12-09');
  eq('Wochen-Zeiträume', w.map((p) => [p.from, p.to]), [['2026-12-07', '2026-12-09'], ['2026-11-30', '2026-12-06'], ['2026-11-23', '2026-11-29']]);
  const mo = nutritionPeriods('month', 2, '2026-01-15');
  eq('Monats-Zeiträume über Jahreswechsel', mo.map((p) => [p.from, p.to]), [['2026-01-01', '2026-01-15'], ['2025-12-01', '2025-12-31']]);
}

// ---------- Reha / Knie ----------
section('Reha-Auswertung');
{
  const days = mk([
    { date: T, pain: 2, painLoc: ['unten'], painWhen: ['Treppe runter'], swelling: false, mobility: 'slight' },
    { date: addDays(T, -1), pain: 4, painLoc: ['unten', 'vorne'], painWhen: ['Treppe runter', 'Hocke / Kniebeuge'], swelling: true },
    { date: addDays(T, -2), activities: ['Gehen'], note: 'nur Notiz' },
  ]);
  const st = kneeStats(days, addDays(T, -6), T);
  eq('Ø Schmerz nur aus erfassten Tagen', [st.pain.n, st.pain.avg, st.pain.max], [2, 3, 4]);
  eq('Schwellung: ja-Tage und erfasste Tage', st.swelling, { yes: 1, known: 2 });
  eq('Schmerzort-Häufigkeit', st.loc, [['unten', 2], ['vorne', 1]]);
  eq('Situationen-Häufigkeit', st.when[0], ['Treppe runter', 2]);
  eq('Beweglichkeit zählt nur Angaben', st.mobilityN, 1);
}
eq('gleitender Ø ignoriert Lücken', rolling([2, null, 4, null], 2), [2, 2, 4, 4]);
eq('gleitender Ø ohne Werte bleibt leer', rolling([null, null], 7), [null, null]);
{
  const days = {};
  dateRange(addDays(T, -13), addDays(T, -7)).forEach((d) => { days[d] = { date: d, pain: 4 }; });
  dateRange(addDays(T, -6), T).forEach((d) => { days[d] = { date: d, pain: 2 }; });
  const tr = painTrend(days, T);
  eq('Schmerz-Trend 4 → 2 = besser', [tr.dir, tr.diff], ['better', -2]);
  eq('Trend braucht je 3 Werte', painTrend(mk([{ date: T, pain: 1 }]), T), null);
}
{
  const days = mk([
    { date: T, activities: ['Klettern'], morning: 'worse' },
    { date: addDays(T, -1), activities: ['Klettern', 'Gehen'], morning: 'free' },
    { date: addDays(T, -2), activities: ['Gehen'] }, // ohne Morgen-Check → zählt nicht
  ]);
  const r = activityReactions(days, addDays(T, -6), T);
  eq('Reaktion: Klettern 2 Tage, 1× schlechter', r.find((x) => x.activity === 'Klettern'), { activity: 'Klettern', n: 2, worse: 1, good: 1 });
  eq('Reaktion: Tage ohne Morgen-Check zählen nicht', r.find((x) => x.activity === 'Gehen').n, 1);
}
{
  const p = { criteria: [{ text: 'a', done: true }, { text: 'b' }], physioOk: false, startedAt: addDays(T, -9) };
  eq('Phasen-Fortschritt ohne Physio-Okay', phaseProgress(p, T), { done: 1, total: 2, physioOk: false, daysIn: 10, pct: 33 });
  eq('Phasen-Fortschritt komplett', phaseProgress({ ...p, criteria: [{ text: 'a', done: true }], physioOk: true }, T).pct, 100);
}
{
  const list = [
    { id: 1, date: addDays(T, -7), content: 'Test', nextDate: addDays(T, 5), nextTime: '10:00' },
    { id: 2, date: addDays(T, 3), time: '08:30' },
    { id: 3, date: addDays(T, -20), nextDate: addDays(T, -10) },
  ];
  eq('nächster Termin = frühester künftiger', nextAppointment(list, T), { date: addDays(T, 3), time: '08:30', id: 2 });
  eq('ohne künftige Termine → keiner', nextAppointment([list[2]], T), null);
  eq('Freigaben neueste zuerst, leere ignoriert', physioNotes([{ date: '2026-01-01', clearance: 'Gehen' }, { date: '2026-02-01', clearance: 'Rad' }, { date: '2026-03-01', clearance: '  ' }], 'clearance').map((x) => x.clearance), ['Rad', 'Gehen']);
}
section('Ampel ist keine Freigabe');
ok('Grün-Text verspricht keine Freigabe', !/frei|steigern$/i.test(ADVICE.green), ADVICE.green);
ok('Hinweis „keine medizinische Freigabe“ vorhanden', /keine medizinischen? Freigabe/i.test(DISCLAIMER), DISCLAIMER);

// ---------- Training ----------
section('Trainings-Volumen & Bestleistungen');
{
  const ex = (exId, sets) => ({ exId, name: exId, target: { sets: sets.length, min: 8, max: 10 }, sets });
  const s1 = { id: 1, date: addDays(T, -8), kind: 'strength', duration: 40, exercises: [ex('sq', [{ weight: 20, reps: 10 }, { weight: 20, reps: 8 }]), ex('plank', [{ secs: 30 }])] };
  const s2 = { id: 2, date: addDays(T, -1), kind: 'strength', duration: 45, exercises: [ex('sq', [{ weight: 22.5, reps: 8 }, { weight: null, reps: 12 }]), ex('plank', [{ secs: 40 }])] };
  const c1 = { id: 3, date: T, kind: 'cardio', cardio: { minutes: 30, mode: 'intervalle', avgHr: 140, pain: 1 } };
  const c2 = { id: 4, date: addDays(T, -2), kind: 'cardio', cardio: { minutes: 20, mode: 'locker', avgHr: null, pain: null } };
  const all = [s1, s2, c1, c2];
  eq('Satz-Volumen = kg × Wdh.', setVolume({ weight: 20, reps: 10 }), 200);
  eq('ohne Gewicht kein Volumen (nicht 0)', setVolume({ weight: null, reps: 12 }), null);
  eq('Einheit-Volumen nur aus vollständigen Sätzen', sessionVolume(s2), 180);
  eq('Cardio hat kein Kraft-Volumen', sessionVolume(c1), null);
  eq('Sätze zählen', sessionSets(s1), 3);
  const h = exerciseHistory('sq', all);
  eq('Übungshistorie chronologisch', h.map((x) => x.date), [s1.date, s2.date]);
  const pb = personalBests(h);
  eq('Bestleistung Gewicht', [pb.maxWeight.v, pb.maxWeight.reps], [22.5, 8]);
  eq('Bestleistung Wiederholungen', pb.maxReps.v, 12);
  eq('Bestleistung Volumen', pb.maxVolume.v, 360);
  const nb = newBests(s2, all);
  eq('neue Bestleistungen erkannt', nb.map((b) => `${b.name}:${b.what}`), ['sq:Gewicht', 'sq:Wiederholungen', 'plank:Zeit']);
  eq('erste Einheit ist keine Bestleistung', newBests(s1, [s1]), []);
  const cs = cardioStats(all, addDays(T, -6), T);
  eq('Cardio: Minuten und Puls nur aus Angaben', [cs.n, cs.minutes, cs.avgHr], [2, 50, { v: 140, n: 1 }]);
  eq('Cardio: Intervall/locker', [cs.intervals, cs.easy], [1, 1]);
  const ws = weekStart(T);
  const wa = weekAgg(all, ws, T);
  eq('Woche: Einheiten bis heute', wa.n, all.filter((s) => s.date >= ws).length);
  const cmp = weekCompare(all, T);
  ok('Wochenvergleich hat aktuelle und letzte Woche', cmp.cur && cmp.prev);
  const idx = exerciseIndex([{ name: 'A', exercises: [{ id: 'sq', name: 'Kniebeuge', desc: 'langsam', rest: 90 }] }], all);
  eq('Übungs-Index vereint Vorlage und Verlauf', idx.map((x) => [x.exId, x.n, !!x.archived]), [['sq', 2, false], ['plank', 2, true]]);
}
section('Trainingsplan & Kategorien');
{
  const ws = weekStart(T);
  const tpls = [{ id: 'a', name: 'Kraft A', kind: 'strength', days: [1, 4] }, { id: 'b', name: 'Rad', kind: 'cardio', cat: 'cardio' }];
  const plan = weekPlan(ws, tpls, [{ date: ws, tplId: 'a', kind: 'strength' }]);
  eq('Plan: Montag und Donnerstag', plan.map((d) => d.items.length), [1, 0, 0, 1, 0, 0, 0]);
  eq('Plan: Montag erledigt', plan[0].items[0].done, true);
  eq('Wochentag Montag = 1', isoDow(ws), 1);
  applyCustomCats([{ id: 'c-test', label: 'Klettern', base: 'cardio' }]);
  eq('eigene Kategorie erbt Erfassung', [CATS['c-test'].kind, baseOf('c-test')], ['cardio', 'cardio']);
  eq('Einheit mit eigener Kategorie', catOf({ cat: 'c-test', kind: 'cardio' }), 'c-test');
  applyCustomCats([]);
  eq('gelöschte Kategorie fällt auf Art zurück', catOf({ cat: 'c-test', kind: 'cardio' }), 'cardio');
}

section('Import: Apple Health');
{
  const acc = appleAcc('2026-12-01');
  const rec = (type, src, start, end, value, unit = 'count') => `  <Record type="${type}" sourceName="${src}" unit="${unit}" startDate="${start}" endDate="${end}" value="${value}"/>`;
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    rec('HKQuantityTypeIdentifierStepCount', 'iPhone', '2026-12-05 08:00:00 +0100', '2026-12-05 08:10:00 +0100', 3000),
    rec('HKQuantityTypeIdentifierStepCount', 'iPhone', '2026-12-05 12:00:00 +0100', '2026-12-05 12:10:00 +0100', 2000),
    rec('HKQuantityTypeIdentifierStepCount', 'Apple Watch', '2026-12-05 08:00:00 +0100', '2026-12-05 08:10:00 +0100', 5600),
    rec('HKQuantityTypeIdentifierStepCount', 'iPhone', '2026-11-20 08:00:00 +0100', '2026-11-20 08:10:00 +0100', 999),
    rec('HKQuantityTypeIdentifierRestingHeartRate', 'Apple Watch', '2026-12-05 00:00:00 +0100', '2026-12-05 23:59:00 +0100', 53, 'count/min'),
    `  <Record type="HKQuantityTypeIdentifierHeartRateVariabilitySDNN" sourceName="Apple Watch" unit="ms" startDate="2026-12-05 03:00:00 +0100" endDate="2026-12-05 03:01:00 +0100" value="40">`,
    '   <HeartRateVariabilityMetadataList>', '   </HeartRateVariabilityMetadataList>', '  </Record>',
    rec('HKQuantityTypeIdentifierHeartRateVariabilitySDNN', 'Apple Watch', '2026-12-05 05:00:00 +0100', '2026-12-05 05:01:00 +0100', 50, 'ms'),
    rec('HKQuantityTypeIdentifierVO2Max', 'Apple Watch', '2026-12-05 18:00:00 +0100', '2026-12-05 18:00:00 +0100', 47.34, 'mL/min·kg'),
    rec('HKQuantityTypeIdentifierAppleExerciseTime', 'Apple Watch', '2026-12-05 18:00:00 +0100', '2026-12-05 18:01:00 +0100', 31, 'min'),
    `  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-12-04 23:00:00 +0100" endDate="2026-12-04 23:30:00 +0100" value="HKCategoryValueSleepAnalysisInBed"/>`,
    `  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-12-04 23:10:00 +0100" endDate="2026-12-05 02:10:00 +0100" value="HKCategoryValueSleepAnalysisAsleepCore"/>`,
    `  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-12-05 02:10:00 +0100" endDate="2026-12-05 02:40:00 +0100" value="HKCategoryValueSleepAnalysisAwake"/>`,
    `  <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2026-12-05 02:40:00 +0100" endDate="2026-12-05 06:40:00 +0100" value="HKCategoryValueSleepAnalysisAsleepDeep"/>`,
    ' <Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="45.5" durationUnit="min" sourceName="Apple Watch" startDate="2026-12-05 17:00:00 +0100" endDate="2026-12-05 17:45:30 +0100">',
    '  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" startDate="x" endDate="y" average="128.4" minimum="90" maximum="160" unit="count/min"/>',
    '  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceCycling" startDate="x" endDate="y" sum="18.26" unit="km"/>',
    '  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="x" endDate="y" sum="410" unit="kcal"/>',
    ' </Workout>',
    ' <Workout workoutActivityType="HKWorkoutActivityTypeWalking" duration="1200" durationUnit="s" sourceName="iPhone" startDate="2026-11-01 10:00:00 +0100" endDate="x"/>',
  ].forEach((l) => appleLine(acc, l));
  const r = appleFinish(acc);
  const d = r.days['2026-12-05'];
  eq('Zeit mit Zeitzone', appleTime('2026-12-05 08:00:00 +0100'), Date.parse('2026-12-05T07:00:00Z'));
  eq('Schritte: Quelle mit höherem Wert statt doppelt', d.steps, 5600);
  eq('Ruhepuls, HRV-SDNN (Ø), VO2max, Trainingsminuten', [d.rhr, d.hrvSdnn, d.vo2max, d.activeMin], [53, 45, 47.3, 31]);
  eq('Schlaf: nur „Asleep“, Nacht zählt zum Aufwach-Tag', d.sleepMin, 420);
  eq('Garmin-HRV bleibt leer (anderes Messverfahren)', d.hrv, undefined);
  eq('Tage vor dem Zeitraum werden ignoriert', Object.keys(r.days), ['2026-12-05']);
  eq('Workout mit Puls, Distanz, kcal', r.activities.map((a) => [a.type, a.min, a.km, a.avgHr, a.kcal, a.date, a.time]), [['Radfahren', 46, 18.3, 128, 410, '2026-12-05', '17:00']]);
}
section('Import: Garmin');
{
  const acc = garminAcc('2026-12-01');
  garminJson(acc, [{ calendarDate: '2026-12-05', totalSteps: 8400, restingHeartRate: 51, moderateIntensityMinutes: 20, vigorousIntensityMinutes: 10,
    allDayStress: { aggregatorList: [{ type: 'TOTAL', averageStressLevel: 28 }, { type: 'AWAKE', averageStressLevel: 35 }] },
    bodyBattery: { bodyBatteryStatList: [{ bodyBatteryStatType: 'LOWEST', statsValue: 20 }, { bodyBatteryStatType: 'HIGHEST', statsValue: 85 }] } },
  { calendarDate: '2026-11-01', totalSteps: 100 }]);
  garminJson(acc, [{ calendarDate: '2026-12-05', deepSleepSeconds: 5400, lightSleepSeconds: 14400, remSleepSeconds: 5400, awakeSleepSeconds: 600, sleepScores: { overallScore: 81 } }]);
  garminJson(acc, [{ calendarDate: { date: '2026-12-05' }, vo2MaxValue: 52 }]);
  garminJson(acc, { hrvSummaries: [{ calendarDate: '2026-12-05', lastNightAvg: 61 }] });
  garminJson(acc, [{ summarizedActivitiesExport: [{ activityId: 77, name: 'Rad locker', activityType: 'road_biking', startTimeLocal: Date.parse('2026-12-05T17:00:00Z'), duration: 2700000, distance: 1830000, avgHr: 125.6 }] }]);
  const r = garminFinish(acc);
  eq('Tageswerte aus dem Konto-Export', r.days['2026-12-05'], { steps: 8400, rhr: 51, activeMin: 30, stress: 28, bodyBattery: 85, sleepMin: 420, sleepScore: 81, vo2max: 52, hrv: 61 });
  eq('Export: Zeitraum-Filter', Object.keys(r.days), ['2026-12-05']);
  eq('Export: Aktivität (ms, cm → min, km)', r.activities.map((a) => [a.id, a.type, a.min, a.km, a.avgHr, a.time]), [['garmin:77', 'Radfahren', 45, 18.3, 126, '17:00']]);
  const csvA = 'Aktivitätstyp,Datum,Favorit,Titel,Distanz,Kalorien,Zeit,Ø Herzfrequenz,Maximale Herzfrequenz\n"Radfahren","2026-12-05 17:00:12","false","Wien Radfahren","18.26","410","00:45:30","128","160"\n"Laufen","2026-11-01 10:00:00","false","x","5.00","300","00:30:00","150","170"';
  ok('Aktivitäten-CSV wird erkannt', isActivityCsv(csvA));
  eq('Aktivitäten-CSV lesen', garminActivitiesCsv(csvA, '2026-12-01').activities.map((a) => [a.type, a.min, a.km, a.avgHr, a.kcal, a.name]), [['Radfahren', 46, 18.3, 128, 410, 'Wien Radfahren']]);
  const dc = dailyCsv('Datum;Ruhepuls;VO2max;Aktive Minuten;Schritte\n05.12.2026;52;51,6;35;8.432');
  eq('Tageswerte-CSV inkl. VO2max und aktive Minuten', dc.days['2026-12-05'], { rhr: 52, steps: 8432, vo2max: 51.6, activeMin: 35 });
}
section('Import: Abgleich & Duplikate');
{
  const days = {
    '2026-12-05': { date: '2026-12-05', rhr: 55, steps: 8000, hrv: 60, src: { steps: 'garmin', hrv: 'garmin' }, ext: [{ id: 'garmin:1' }] },
  };
  const res = { src: 'garmin', days: { '2026-12-05': { rhr: 51, steps: 9000, hrv: 60, stress: 30 }, '2026-12-06': { rhr: 50 } }, activities: [{ id: 'garmin:1', date: '2026-12-05' }, { id: 'garmin:2', date: '2026-12-05', min: 40 }] };
  const p = planImport(days, [{ date: '2026-12-05', kind: 'cardio', cardio: { minutes: 45 } }], res, { update: true });
  eq('eigener Ruhepuls bleibt, neuer Tag wird gefüllt', [p.per.rhr.manual, p.per.rhr.fill], [1, 1]);
  eq('importierte Schritte werden aktualisiert', p.per.steps.update, 1);
  eq('gleicher Wert → keine Änderung', p.per.hrv.same, 1);
  eq('leeres Feld wird gefüllt', p.per.stress.fill, 1);
  eq('Änderungen', p.changes.map((c) => `${c.date}:${c.k}=${c.v}`).sort(), ['2026-12-05:steps=9000', '2026-12-05:stress=30', '2026-12-06:rhr=50']);
  eq('schon importierte Aktivität wird übersprungen', [p.acts.known, p.acts.add.map((a) => a.id)], [1, ['garmin:2']]);
  eq('mögliches Duplikat zu eigenem Training erkannt', p.acts.maybeDup, 1);
  const p2 = planImport(days, [], res, { update: false });
  eq('ohne Aktualisieren bleiben importierte Werte', [p2.per.steps.update, p2.changes.some((c) => c.k === 'steps')], [0, false]);
  const p3 = planImport(days, [], { ...res, src: 'apple' }, { update: true });
  eq('Wert aus anderer Quelle wird nicht überschrieben', [p3.per.steps.other, p3.changes.some((c) => c.k === 'steps')], [1, false]);
  ok('kein Duplikat bei anderem Tag', !possibleDuplicate({ date: '2026-12-07', min: 40 }, [{ date: '2026-12-05', kind: 'cardio', cardio: { minutes: 40 } }]));
}

section('Trainingskalender');
{
  // Mo 2026-12-07 … So 2026-12-13, „heute“ = Mi 2026-12-09
  const data = {
    today: '2026-12-09',
    days: {
      '2026-12-07': { date: '2026-12-07', pain: 2, activities: ['Gehen'] },
      '2026-12-08': { date: '2026-12-08', pain: 0, mood: 4 },
      '2026-12-09': { date: '2026-12-09', rest: true },
      '2026-12-05': { date: '2026-12-05', steps: 9000, src: { steps: 'garmin' }, ext: [{ id: 'garmin:1', type: 'Laufen', min: 30 }] },
    },
    sessions: [
      { id: 1, date: '2026-12-07', tplId: 'a', name: 'Kraft A', kind: 'strength', cat: 'kraft', duration: 50 },
      { id: 2, date: '2026-12-07', name: 'Rad', kind: 'cardio', cat: 'cardio', cardio: { minutes: 30 } },
    ],
    physio: [{ id: 5, date: '2026-12-08', type: 'Termin', nextDate: '2026-12-15' }],
    templates: [{ id: 'a', name: 'Kraft A', kind: 'strength', cat: 'kraft', days: [1, 4] }],
  };
  const mo = dayInfo('2026-12-07', data);
  eq('Montag: Kraft + Cardio + Knie + Aktivität', mo.markers, ['kraft', 'cardio', 'reha', 'act']);
  eq('erledigter Plan zählt nicht als offen', mo.planned.length, 0);
  const di = dayInfo('2026-12-08', data);
  eq('Dienstag: Knie, Physio, kein Training → Ruhetag (abgeleitet)', [di.markers, di.rest], [['reha', 'physio', 'rest'], 'implicit']);
  eq('markierter Ruhetag', dayInfo('2026-12-09', data).rest, 'marked');
  const doo = dayInfo('2026-12-10', data);
  eq('Donnerstag in der Zukunft: geplant, kein Ruhetag', [doo.markers, doo.rest, doo.future], [['plan'], null, true]);
  eq('Tag ohne Eintrag bleibt leer', dayInfo('2026-12-06', data).markers, []);
  eq('importierte Aktivität zählt als Aktivität, nicht als Ruhetag', [dayInfo('2026-12-05', data).markers, dayInfo('2026-12-05', data).rest], [['act'], null]);
  eq('vorgemerkter Physio-Termin aus „nächster Termin“', dayInfo('2026-12-15', data).markers, ['physio']);
  const sum = periodSummary(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map((d) => dayInfo(d, data)));
  eq('Zusammenfassung', [sum.kraft, sum.cardio, sum.trainingDays, sum.minutes, sum.rehaDays, sum.physio, sum.actDays, sum.restMarked, sum.restImplicit], [1, 1, 1, 80, 2, 1, 2, 1, 1]);
}

section('Diagramme & Dialoge');
{
  const svg = lineChart({ labels: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], values: [80, null, 81.5, 82], fmt: (v) => v.toFixed(1) });
  const pts = JSON.parse(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement.getAttribute('data-pts'));
  eq('Antipp-Werte nur für vorhandene Werte (Lücke bleibt leer)', pts.map((p) => p[2].split(': ')[1]), ['80.0', '81.5', '82.0']);
  ok('Diagramm hat Kurzbeschreibung für VoiceOver', /aria-label="3 Werte, kleinster 80.0, größter 82.0/.test(svg));
  const bars = barChart({ labels: ['a', 'b', 'c'], values: [0, 5, null] });
  eq('Balken: leere/0-Werte ohne Antipp-Wert', JSON.parse(new DOMParser().parseFromString(bars, 'image/svg+xml').documentElement.getAttribute('data-pts')).length, 1);
  eq('keine Werte → Hinweis statt leerem Diagramm', lineChart({ labels: ['a'], values: [null] }).includes('Keine Werte'), true);

  const p1 = ask({ title: 'Test?', ok: 'Ja' });
  document.querySelector('.dlg [data-v="1"]').click();
  eq('Dialog: OK → true', await p1, true);
  await new Promise((r) => setTimeout(r, 200));
  const p2 = ask({ title: 'Test?', danger: true });
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  eq('Dialog: Escape → false (Abbrechen)', await p2, false);
  await new Promise((r) => setTimeout(r, 200));
  const p3 = askText({ title: 'Name', value: 'Alt' });
  document.getElementById('dlgIn').value = '  Neu ';
  document.querySelector('.dlg [data-v="1"]').click();
  eq('Texteingabe wird getrimmt übernommen', await p3, 'Neu');
  await new Promise((r) => setTimeout(r, 200));
  ok('Dialog wird danach entfernt', !document.querySelector('.dlg-wrap'));
}

section('Datensicherung: Prüfung');
{
  const base = () => ({
    app: 'comeback-tracker', version: 2, exportedAt: '2026-12-08T10:00:00.000Z',
    days: [{ date: '2026-12-07', pain: 2, rhr: 55 }, { date: '2026-12-08', pain: 1 }],
    sessions: [{ id: 1, date: '2026-12-08', name: 'Kraft A', exercises: [] }],
    templates: [{ id: 'kraft-a', name: 'Kraft A' }], weeks: [], progressions: [],
    meals: [{ id: 3, date: '2026-12-08', type: 'Mittag', photoId: 9 }], physio: [],
    meta: { profile: 'x' }, photos: [{ id: 9, date: '2026-12-08', dataUrl: 'data:image/png;base64,AAAA' }],
  });
  const b = base();
  b.counts = countsOf(b);
  b.checksum = { algo: 'SHA-256', value: await sha256(canonical(b)) };
  const round = JSON.parse(JSON.stringify(b, null, 1));
  eq('Prüfsumme nach Speichern/Laden unverändert', await verifyChecksum(round), 'ok');
  round.days[0].pain = 7;
  eq('veränderter Wert → Prüfsumme stimmt nicht', await verifyChecksum(round), 'mismatch');
  eq('alte Sicherung ohne Prüfsumme', await verifyChecksum({ ...base(), version: 1 }), 'missing');

  const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e instanceof BackupError ? e.code : `anderer Fehler: ${e.message}`; } };
  const full = JSON.stringify(b);
  eq('abgeschnittene Datei erkannt', code(() => parseBackupText(full.slice(0, full.length / 2))), 'damaged');
  eq('leere Datei erkannt', code(() => parseBackupText('  ')), 'empty');
  eq('fremde JSON-Datei erkannt', code(() => parseBackupText('{"hello":1}')), 'foreign');
  eq('Sicherung aus neuerer Version erkannt', code(() => parseBackupText(JSON.stringify({ ...b, version: 3 }))), 'newer');

  const v = validateBackup(b);
  eq('gültige Sicherung: keine Fehler', v.errors, []);
  eq('Zählung', [v.counts.days, v.counts.sessions, v.counts.meals, v.counts.photos], [2, 1, 1, 1]);
  const e1 = validateBackup({ ...base(), days: [{ date: '07.12.2026', pain: 1 }] });
  ok('ungültiges Datum → Fehler', e1.errors.some((x) => /gültiges Datum/.test(x)));
  ok('doppelter Tag → Fehler', validateBackup({ ...base(), days: [{ date: '2026-12-07' }, { date: '2026-12-07' }] }).errors.some((x) => /doppelt/.test(x)));
  ok('Messwert als Text → Fehler', validateBackup({ ...base(), days: [{ date: '2026-12-07', pain: '5' }] }).errors.some((x) => /keine Zahlen/.test(x)));
  const w = validateBackup({ ...base(), days: [{ date: '2026-12-07', pain: 14 }] });
  ok('unüblicher Wert → nur Hinweis', !w.errors.length && w.warnings.some((x) => /außerhalb/.test(x)));
  ok('Backup ohne Fotos → Hinweis, Nährwerte bleiben', validateBackup({ ...base(), photos: [] }).warnings.some((x) => /ohne Foto/.test(x)));
  ok('fehlende Einträge (Zählung passt nicht) → Fehler', validateBackup({ ...base(), counts: { ...countsOf(base()), days: 5 } }).errors.some((x) => /Unvollständig/.test(x)));
  ok('alte Sicherung → Hinweis „ohne Prüfsumme“', validateBackup({ ...base(), version: 1 }).warnings.some((x) => /ohne Prüfsumme/.test(x)));
  ok('kaputtes Foto → Fehler', validateBackup({ ...base(), photos: [{ id: 9, dataUrl: 'xyz' }] }).errors.some((x) => /Foto/.test(x)));
  ok('Bereich mit falschem Format → Fehler', validateBackup({ ...base(), days: {} }).errors.length > 0);

  const realKey = S.meta.aiKey;
  S.meta.aiKey = 'sk-ant-TEST-nie-ins-backup';
  const built = JSON.stringify(await buildBackup({ withPhotos: false }));
  S.meta.aiKey = realKey;
  if (realKey == null) delete S.meta.aiKey;
  ok('API-Schlüssel ist nie im Backup', !built.includes('sk-ant-TEST') && !built.includes('"aiKey"'));

  eq('Erinnerung: nie gesichert, Daten da', backupDue({ lastBackup: null, every: 14, hasData: true, today: T }), { days: null });
  eq('Erinnerung: 15 Tage her, alle 14 Tage', backupDue({ lastBackup: '2026-11-23', every: 14, hasData: true, today: T }), { days: 15 });
  eq('Erinnerung: 10 Tage her → nicht fällig', backupDue({ lastBackup: '2026-11-28', every: 14, hasData: true, today: T }), null);
  eq('Erinnerung aus', backupDue({ lastBackup: null, every: 0, hasData: true, today: T }), null);
  eq('Erinnerung: ohne Daten keine', backupDue({ lastBackup: null, every: 14, hasData: false, today: T }), null);
}

section('Datensicherung: Verschlüsselung');
{
  const secret = JSON.stringify({ app: 'comeback-tracker', version: 2, days: [{ date: '2026-12-08', pain: 3 }], note: 'Knie ä ö ü' });
  const env = await encryptText(secret, 'test-passwort-123', 1000);
  ok('verschlüsselte Datei enthält keinen Klartext', !JSON.stringify(env).includes('Knie') && !JSON.stringify(env).includes('pain'));
  eq('richtiges Passwort → gleicher Inhalt', await decryptText(env, 'test-passwort-123'), secret);
  let c1 = '';
  try { await decryptText(env, 'falsch'); } catch (e) { c1 = e.code; }
  eq('falsches Passwort erkannt', c1, 'password');
  const tampered = { ...env, data: env.data.slice(0, -8) + (env.data.slice(-8, -7) === 'A' ? 'B' : 'A') + env.data.slice(-7) };
  let c2 = '';
  try { await decryptText(tampered, 'test-passwort-123'); } catch (e) { c2 = e.code; }
  eq('veränderte verschlüsselte Datei erkannt', c2, 'password');
  const r = await readBackup(JSON.stringify(env), async () => 'test-passwort-123');
  eq('verschlüsselte Sicherung wird gelesen und geprüft', [r.report.encrypted, r.data.days.length], [true, 1]);
  eq('Passwortabfrage abgebrochen → nichts passiert', await readBackup(JSON.stringify(env), async () => null), null);
  ok('zwei Verschlüsselungen desselben Inhalts sehen verschieden aus (Zufallssalz)', (await encryptText(secret, 'test-passwort-123', 1000)).data !== env.data);
}

section('Datensicherung: Wiederherstellen & Papierkorb (Test-Datenbank)');
{
  ok('Tests nutzen eigene Datenbank', db.dbName() === 'comeback-tracker-test');
  await loadAll();
  await saveDay({ date: '2026-12-01', pain: 2 });
  const s = await saveSession({ date: '2026-12-01', name: 'Kraft A', exercises: [] });

  // 1) Schreibfehler mitten im Ersetzen → alter Stand bleibt vollständig
  let failed = false;
  try {
    await db.replaceAtomic({ days: [{ date: '2026-12-05', pain: 1 }, { pain: 9 /* ohne Datum = ungültiger Schlüssel */ }] });
  } catch { failed = true; }
  const daysAfter = await db.getAll('days');
  ok('fehlerhaftes Ersetzen bricht ab', failed);
  eq('… und der alte Stand ist unverändert', [daysAfter.map((d) => d.date), (await db.getAll('sessions')).length], [['2026-12-01'], 1]);

  // 2) Wiederherstellen mit Sicherheitskopie und Rückgängig
  const backup = {
    app: 'comeback-tracker', version: 2, exportedAt: '2026-12-08T10:00:00.000Z',
    days: [{ date: '2026-11-30', pain: 4 }], sessions: [], templates: [{ id: 't1', name: 'Plan' }], weeks: [], progressions: [], meals: [], physio: [],
    meta: { profile: 'aus Backup' }, photos: [],
  };
  await restoreBackup(backup);
  eq('Backup ersetzt die Daten', [Object.keys(S.days), S.sessions.length, S.meta.profile], [['2026-11-30'], 0, 'aus Backup']);
  const snap = await getSnapshot();
  eq('Sicherheitskopie des alten Stands angelegt', [snap?.counts.days, snap?.counts.sessions], [1, 1]);
  await undoRestore();
  eq('Rückgängig holt den alten Stand zurück', [Object.keys(S.days), S.sessions.length], [['2026-12-01'], 1]);
  eq('Sicherheitskopie danach verbraucht', await getSnapshot(), null);

  // 3) Papierkorb
  await deleteSession(s.id);
  const tr = await listTrash();
  eq('gelöschte Einheit liegt im Papierkorb', [S.sessions.length, tr.length, tr[0]?.kind], [0, 1, 'session']);
  await restoreFromTrash(tr[0].id);
  eq('… und lässt sich zurückholen', [S.sessions.length, S.sessions[0]?.name, (await listTrash()).length], [1, 'Kraft A', 0]);
  await deleteSession(S.sessions[0].id);
  eq('nach 30 Tagen automatisch entfernt', [await purgeTrash(Date.now() + 31 * 864e5), (await listTrash()).length], [1, 0]);

  await db.closeDb();
  await new Promise((res) => { const rq = indexedDB.deleteDatabase('comeback-tracker-test'); rq.onsuccess = rq.onerror = rq.onblocked = res; });
}

// ---------- Ausgabe ----------
const pass = results.filter((r) => r.pass).length;
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = `<h1 class="${pass === results.length ? 'ok' : 'bad'}">${pass} von ${results.length} Tests bestanden</h1>${
  groups.map((g) => `<h2>${g}</h2><ul>${results.filter((r) => r.group === g).map((r) => `<li class="${r.pass ? 'ok' : 'bad'}">${r.pass ? '✓' : '✗'} ${r.name}${r.info ? ` <small>${r.info.replace(/</g, '&lt;')}</small>` : ''}</li>`).join('')}</ul>`).join('')}`;
window.testResults = { pass, total: results.length, failed: results.filter((r) => !r.pass) };
