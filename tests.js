// Tests für Berechnungen – laufen im Browser gegen die echten Module (tests.html).
// Echte Daten werden nie berührt: Tests arbeiten mit eigenen Test-Objekten, Datenbank-Tests
// mit einer eigenen Test-Datenbank („comeback-tracker-test“), die am Ende wieder gelöscht wird.

import { ampel, loadHints, green3w, ADVICE } from './logic.js';
import {
  kneeStats, rolling, painTrend, activityReactions, phaseProgress, nextAppointment, physioNotes,
} from './knee.js';
import { DISCLAIMER, ask, askText } from './common.js';
import {
  lineChart, barChart, scatterChart, eventStrip, sparkline,
} from './charts.js';
import {
  ranks, spearman, strength, pairs, analyzePair, describe, nutritionVsTraining, PAIRS, MIN_PAIRS, NOT_CAUSAL,
} from './correlate.js';
import { trainingByDay, physioEvents } from './timeline.js';
import { dashLayout, DASH_CARDS } from './dashboard.js';
import { aiAuth, requestTarget, validProxyUrl } from './ai.js';
import {
  setVolume, sessionVolume, sessionSets, exerciseHistory, personalBests, newBests, cardioStats, weekAgg, weekCompare, exerciseIndex,
} from './trainstats.js';
import {
  weekPlan, isoDow, applyCustomCats, CATS, baseOf, catOf,
} from './workouts.js';
import {
  formScore, personalBase, periodStats, compareWindow, insights, monthPeriods, quarterPeriods, mean, median, MIN_PARTS,
  quantile, personalRef, refPosition, trend, dataQuality, scoreDrivers,
} from './insights.js';
import { parseNutrition } from './nutrition.js';
import {
  parseGrams, scaleItem, fromPer100, sumItems, kcalFrom, kcalRange, incompleteReasons, avgTotals, nutritionPeriods,
} from './foods.js';
import {
  appleAcc, appleLine, appleFinish, appleTime, garminAcc, garminJson, garminFinish, garminActivitiesCsv, isActivityCsv, dailyCsv, planImport, possibleDuplicate, garminTypeLabel,
} from './healthimport.js';
import {
  DAY_HEAD, ACT_HEAD, parseGarminReply, garminPrompt, suggestDays, lastSync,
} from './garminlink.js';
import { dayInfo, periodSummary } from './calendar.js';
import { addDays, dateRange, weekStart, esc } from './utils.js';
import * as db from './db.js';
import {
  S, loadAll, saveSession, deleteSession, saveDay, listTrash, restoreFromTrash, purgeTrash, saveMeal, deleteMeal, savePhysio, setMeta,
} from './store.js';
import {
  cleanValue, LIMITS, validDate, checkRecord, guard, sanitizeBackup, decodeImageDataUrl, sniffImage,
} from './validate.js';
import { entryText } from './zip.js';
import {
  seal, open as openBox, newRecoveryCode, normCode, deriveKek,
} from './crypto.js';
import * as vault from './vault.js';
import * as dashboard from './dashboard.js';
import * as training from './training.js';
import * as knee from './knee.js';
import * as nutrition from './nutrition.js';
import * as calendar from './calendar.js';
import * as more from './more.js';

/** Rohdaten eines Bereichs der Test-Datenbank – ohne Entschlüsselung (prüft, was wirklich gespeichert ist) */
const rawStore = (store) => new Promise((res, rej) => {
  const rq = indexedDB.open('comeback-tracker-test');
  rq.onsuccess = () => {
    const d = rq.result;
    const r = d.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => { d.close(); res(r.result); };
    r.onerror = () => { d.close(); rej(r.error); };
  };
  rq.onerror = () => rej(rq.error);
});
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

// ---------- Performance Intelligence: Referenz, Trend, Datenlage, Einflussfaktoren ----------
section('Persönliche Referenz & Trend');
eq('Quantile 25/50/75 %', [quantile([5, 1, 4, 2, 3], 0.25), quantile([5, 1, 4, 2, 3], 0.5), quantile([5, 1, 4, 2, 3], 0.75)], [2, 3, 4]);
eq('Quantil interpoliert', quantile([10, 20], 0.5), 15);
eq('Quantil leer → null', quantile([], 0.5), null);
{
  const list = dateRange(addDays(T, -20), addDays(T, -1)).map((date, i) => ({ date, hrv: 60 + i }));
  const r = personalRef(mk([...list, { date: T, hrv: 500 }]), 'hrv', T);
  ok('Normalbereich ab 14 Werten = persönlich', r?.source === 'personal' && r.n === 20, JSON.stringify(r));
  eq('Normalbereich = 25.–75. Perzentil, heute zählt nicht mit', [r.lo, r.median, r.hi], [64.75, 69.5, 74.25]);
  eq('Lage zum Normalbereich', [refPosition(r, 60), refPosition(r, 70), refPosition(r, 80), refPosition(r, null)], ['below', 'in', 'above', null]);
  const few = personalRef(mk(list.slice(-5)), 'hrv', T);
  ok('unter 14 Werten kein Bereich, klar gekennzeichnet', few && few.lo == null && few.source !== 'personal', JSON.stringify(few));
  eq('ohne Werte und ohne festen Ausgangswert → null', personalRef({}, 'pain', T), null);
}
{
  const lin = mk(dateRange(addDays(T, -89), T).map((date, i) => ({ date, rhr: 60 - i * 0.1 })));
  const t = trend(lin, 'rhr', T, 90);
  ok('Trend: −0,1 bpm/Tag ≈ −3 pro Monat', Math.abs(t.perMonth + 3) < 0.001 && t.reliable && t.r2 > 0.99, JSON.stringify(t));
  const short = trend(mk(dateRange(addDays(T, -9), T).map((date, i) => ({ date, rhr: 50 + i }))), 'rhr', T, 90);
  ok('Trend über nur 10 Tage → nicht verlässlich', short.perMonth != null && !short.reliable);
  eq('unter 5 Werten kein Trend', trend(mk([{ date: T, rhr: 50 }]), 'rhr', T).perMonth, null);
  eq('Lücken zählen nicht als 0', trend(mk([{ date: addDays(T, -60), rhr: 50 }, { date: addDays(T, -40), rhr: 50 }, { date: addDays(T, -20), rhr: 50 }, { date: addDays(T, -10), rhr: 50 }, { date: T, rhr: 50 }]), 'rhr', T).perMonth, 0);
}
{
  const q = (n) => dataQuality(mk(dateRange(addDays(T, -(n - 1)), T).map((date) => ({ date, hrv: 60 }))), 'hrv', T, 30).level;
  eq('Datenlage gut / lückenhaft / zu wenig', [q(20), q(10), q(3)], ['gut', 'lückenhaft', 'zu wenig']);
}
section('Einflussfaktoren der Tagesform');
{
  const prev = dateRange(addDays(T, -34), addDays(T, -7)).map((date) => ({ date, mood: 3, pain: 2, sleepMin: 420 }));
  const cur = dateRange(addDays(T, -6), T).map((date) => ({ date, mood: 5, pain: 2, sleepMin: 420 }));
  const { factors, missing } = scoreDrivers(mk([...prev, ...cur]), T);
  ok('besseres Befinden ist der stärkste Faktor', factors[0]?.k === 'mood' && factors[0].impact > 0, JSON.stringify(factors[0]));
  ok('unveränderte Teile ≈ 0 Punkte', factors.filter((f) => f.k !== 'mood').every((f) => Math.abs(f.impact) < 0.001));
  ok('Teile ohne Werte werden als „fehlt“ gemeldet, nicht als 0', missing.some((m) => m.k === 'hrv') && !factors.some((f) => f.k === 'hrv'));
  eq('ohne Daten keine Faktoren', scoreDrivers({}, T).factors.length, 0);
}
section('Insights: Pflichtangaben');
{
  const prev = dateRange(addDays(T, -34), addDays(T, -7)).map((date) => ({ date, rhr: 50, hrv: 70, sleepMin: 450, mood: 4, pain: 1 }));
  const cur = dateRange(addDays(T, -6), T).map((date) => ({ date, rhr: 56, hrv: 55, sleepMin: 330, mood: 3, pain: 3 }));
  const ws = weekStart(T);
  const sessions = [1, 2, 3, 4].flatMap((i) => [0, 2].map((k) => ({ date: addDays(addDays(ws, -7 * i), k), kind: 'strength' })));
  const list = insights(mk([...prev, ...cur]), sessions, T);
  const FIELDS = ['title', 'change', 'period', 'n', 'reference', 'text', 'uncertainty'];
  ok('mehrere Erkenntnisse erzeugt', list.length >= 5, String(list.length));
  ok('jede Erkenntnis hat alle 7 Pflichtangaben', list.every((x) => FIELDS.every((f) => typeof x[f] === 'string' && x[f].trim())), JSON.stringify(list.map((x) => FIELDS.filter((f) => !x[f]))));
  ok('persönliche Referenz wird genannt', /Normalbereich/.test(list.find((x) => x.icon === '❤️')?.reference || ''));
  ok('keine Diagnose-Sprache', list.every((x) => !/\b(du hast|Diagnose|krank|Übertraining)\b/i.test(`${x.title} ${x.text}`)));
  const sparse = insights(mk([...prev, ...cur.filter((_, i) => i % 2 === 0)]), [], T).find((x) => x.icon === '❤️');
  ok('wenige Werte → Unsicherheit nennt „nur x von 7 Tagen“', /nur 4 von 7 Tagen/.test(sparse?.uncertainty || ''), sparse?.uncertainty);
}

// ---------- Zusammenhänge ----------
section('Zusammenhänge (Statistik)');
eq('Ränge mit Gleichstand', ranks([10, 20, 20, 30]), [1, 2.5, 2.5, 4]);
eq('Spearman: gleiche Reihenfolge = 1', spearman([1, 2, 3, 4, 5], [10, 30, 40, 80, 90]), 1);
eq('Spearman: umgekehrte Reihenfolge = −1', spearman([1, 2, 3, 4, 5], [9, 7, 5, 3, 1]), -1);
eq('konstanter Wert → keine Aussage (null)', spearman([1, 2, 3, 4], [5, 5, 5, 5]), null);
ok('Spearman bekanntes Beispiel ≈ 0,8', Math.abs(spearman([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]) - 0.8) < 1e-9);
eq('Stärke in Worten', [0.05, -0.2, 0.4, -0.7].map((r) => strength(r).key), ['none', 'weak', 'mid', 'strong']);
{
  const d0 = addDays(T, -2); const d1 = addDays(T, -1);
  const days = mk([{ date: d0, pain: 1 }, { date: d1, hrv: 60 }, { date: T, hrv: 70 }]);
  const p = pairs(days, [{ date: d1, kind: 'strength', duration: 45 }], { x: 'load', y: 'hrv', lag: 1 }, addDays(T, -2), T);
  eq('Belastung → HRV am Folgetag; Tag mit Check ohne Training zählt als 0', p.map((q) => [q.date, q.x, q.y]), [[d0, 0, 60], [d1, 45, 70]]);
  const p2 = pairs(mk([{ date: d1, hrv: 60 }]), [], { x: 'load', y: 'hrv', lag: 1 }, addDays(T, -2), T);
  eq('Tag ganz ohne Eintrag zählt NICHT als 0 Minuten', p2.length, 0);
}
{
  const mkDays = (n) => mk(dateRange(addDays(T, -(n - 1)), T).map((date, i) => ({ date, sleepMin: 360 + i * 5, hrv: 50 + i })));
  const def = PAIRS.find((x) => x.id === 'sleep-hrv');
  ok(`unter ${MIN_PAIRS} Paaren keine Aussage`, !analyzePair(mkDays(13), [], def, addDays(T, -89), T).enough);
  const r = analyzePair(mkDays(14), [], def, addDays(T, -89), T);
  ok(`ab ${MIN_PAIRS} Paaren Aussage`, r.enough && r.n === 14 && r.rho === 1);
  ok('Beschreibung ohne Ursache-Wirkungs-Sprache', !/(verursacht|führt zu|wegen|weil|bewirkt|sorgt für)/i.test(describe(r)), describe(r));
  ok('Hinweis „kein Ursache-Wirkungs-Beleg“ vorhanden', /nicht, dass das eine das andere verursacht/.test(NOT_CAUSAL));
}
{
  const nut = (map) => (d) => map[d] || null;
  const dates = dateRange(addDays(T, -11), T);
  const map = Object.fromEntries(dates.map((d, i) => [d, { protein: i % 2 ? 140 : 100, kcal: 2200, complete: i !== 0 }]));
  const sessions = dates.filter((_, i) => i % 2).map((date) => ({ date, kind: 'strength', duration: 40 }));
  const r = nutritionVsTraining({}, sessions, dates[0], T, nut(map));
  eq('Ernährung: Trainingstage vs. ohne Training', [r.train.n, r.rest.n, r.train.protein.avg, r.rest.protein.avg, r.incomplete, r.enough], [6, 5, 140, 100, 1, true]);
  ok('zu wenige vollständige Tage → keine Aussage', !nutritionVsTraining({}, sessions, dates[0], T, nut({})).enough);
}

// ---------- Diagramme: Normalbereich, Synchron, Streu, Ereignisse ----------
section('Diagramme (neu)');
{
  const svg = lineChart({ labels: ['2026-12-01', '2026-12-02', '2026-12-03'], values: [60, null, 70], band: { lo: 62, hi: 68, label: 'normal' }, sync: 'g' });
  ok('Normalbereich wird als Fläche gezeichnet', /class="cband"/.test(svg) && /Normalbereich 62 bis 68/.test(svg));
  ok('synchronisiertes Diagramm trägt Gruppe und Achse', /data-sync="g"/.test(svg) && /data-n="3"/.test(svg) && /data-dx=/.test(svg));
  const box = document.createElement('div');
  box.innerHTML = svg;
  eq('Tooltip-Punkte kennen ihren Tag (Index), Lücke bleibt Lücke', JSON.parse(box.querySelector('svg').dataset.pts).map((p) => p[3]), [0, 2]);
  ok('Balken können ebenfalls synchron sein', /data-sync="g"/.test(barChart({ labels: ['a', 'b'], values: [1, 2], sync: 'g' })));
  ok('leeres synchrones Diagramm bleibt beschriftet', /Keine Werte/.test(lineChart({ labels: ['a'], values: [null], sync: 'g' })));
  const sc = scatterChart({ points: [{ x: 1, y: 2, label: 'a' }, { x: 3, y: 4, label: 'b' }], xLabel: 'Schlaf', yLabel: 'HRV' });
  ok('Streudiagramm: ein Punkt pro Tag, keine Ausgleichsgerade', (sc.match(/<circle/g) || []).length === 2 && !/<path/.test(sc));
  const es = eventStrip({ labels: ['2026-12-01', '2026-12-02'], events: [{ i: 1, text: 'Physio' }], sync: 'g' });
  ok('Ereignisleiste markiert Termine', /<rect/.test(es) && /1 Termine/.test(es));
  ok('Mini-Verlauf braucht mind. 2 Werte', sparkline([1]) === '' && /<path/.test(sparkline([1, null, 3])));
}

// ---------- Zeitachse & Personalisierung ----------
section('Zeitachse & Dashboard-Ansicht');
{
  const dates = ['2026-12-01', '2026-12-02'];
  const t = trainingByDay([{ date: '2026-12-01', kind: 'strength', duration: 40 }, { date: '2026-12-01', kind: 'cardio', cardio: { minutes: 30 } }, { date: '2026-12-02', kind: 'cardio', cardio: { minutes: 20 } }], dates, (s) => s.kind === 'cardio');
  eq('Training und Cardio getrennt pro Tag', [t.train, t.cardio], [[40, 0], [30, 20]]);
  eq('Physio-Termine auf der Zeitachse', physioEvents(dates, [{ date: '2026-12-02', time: '10:00' }, { date: '2026-11-01' }]), [{ i: 1, text: 'Physio 10:00' }]);
  const l = dashLayout({ dashLayout: { order: ['refs', 'gibtsnicht', 'form'], favs: ['hrv', 'rhr', 'mood', 'pain', 'steps', 'xx'], seen: ['refs', 'form'] } });
  ok('Ansicht: unbekannte Karten ignoriert, neue Karten hinten angehängt', l.order[0] === 'refs' && l.order[1] === 'form' && !l.order.includes('gibtsnicht') && l.order.includes('charts'));
  eq('Favoriten: höchstens 4, unbekannte ignoriert', l.favs, ['hrv', 'rhr', 'mood', 'pain']);
  const hidden = dashLayout({ dashLayout: { order: ['form'], seen: DASH_CARDS.map(([k]) => k) } });
  eq('ausgeblendete Karten bleiben ausgeblendet', hidden.order, ['form']);
  eq('ohne gespeicherte Ansicht: alle Karten', dashLayout({}).order.length, DASH_CARDS.length);
}

// ---------- Sicherheit: API-Zugang ----------
section('KI-Zugang: direkt oder Proxy');
{
  const direct = requestTarget(aiAuth({ aiKey: 'sk-ant-x' }));
  ok('direkt: Schlüssel im Header, an Anthropic', direct.url.startsWith('https://api.anthropic.com/') && direct.headers['x-api-key'] === 'sk-ant-x');
  const prox = requestTarget(aiAuth({ aiKey: 'sk-ant-x', aiProxyUrl: 'https://p.example.workers.dev', aiProxyToken: 'tok-1234567890abcdef' }));
  ok('Proxy hat Vorrang; kein API-Schlüssel verlässt das Gerät', prox.url === 'https://p.example.workers.dev' && !('x-api-key' in prox.headers) && prox.headers['x-app-token'] === 'tok-1234567890abcdef');
  ok('Proxy nur mit https', !validProxyUrl('http://p.example.com') && validProxyUrl('https://p.example.com') && !validProxyUrl('kein-link'));
  eq('nichts eingerichtet → null', aiAuth({}), null);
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

section('Import: Garmin über Claude');
{
  const opt = { from: '2026-12-01', today: '2026-12-09', typeLabel: garminTypeLabel };
  const wrap = (d, a = []) => `Hier sind deine Werte:\n\`\`\`\nGARMIN-TAGE\n${DAY_HEAD}\n${d.join('\n')}\nGARMIN-AKTIVITAETEN\n${ACT_HEAD}\n${a.join('\n')}\n\`\`\`\nViel Erfolg; bis bald!`;
  const r = parseGarminReply(wrap(
    ['2026-12-07;52;61;80;431;30;85;8400;51,64;35', '2026-12-08;;;;;;;;;', '2026-12-09;53;60;75;420;40;70;1200;;5'],
    ['1234567890;2026-12-07;17:00;road_biking;Runde, locker;45;18.3;126;410', '1234567891;2026-12-08;08:15;stop_watch;;41;0.0;;'],
  ), opt);
  eq('Tageswerte gelesen', r.days['2026-12-07'], { rhr: 52, hrv: 61, sleepScore: 80, sleepMin: 431, stress: 30, bodyBattery: 85, steps: 8400, vo2max: 51.6, activeMin: 35 });
  ok('leerer Tag bleibt leer (nichts erfunden)', !('2026-12-08' in r.days));
  eq('heute: unvollständige Tageswerte werden nicht übernommen', [r.days['2026-12-09'], r.partial], [{ rhr: 53, hrv: 60, sleepScore: 75, sleepMin: 420 }, 4]);
  eq('Aktivitäten gelesen', r.activities.map((a) => [a.id, a.type, a.name, a.min, a.km, a.avgHr, a.kcal]), [
    ['garmin:1234567890', 'Radfahren', 'Runde, locker', 45, 18.3, 126, 410], ['garmin:1234567891', 'Aktivität (ohne Sportart)', '', 41, null, null, null]]);
  eq('Text vor und nach dem Codeblock stört nicht', r.skipped, 0);
  eq('Windows-Zeilenenden', Object.keys(parseGarminReply(wrap(['2026-12-07;52;;;;;;;;']).replace(/\n/g, '\r\n'), opt).days), ['2026-12-07']);

  const bad = parseGarminReply(wrap([
    '2026-12-07;520;61;101;9999;;;8.432;;', // unmöglich bzw. Tausenderpunkt
    '2026-12-06;52;61',                      // Spalten fehlen
    '2026-12-10;52;;;;;;;;',                 // Zukunft
    '2026-11-30;52;;;;;;;;',                 // vor dem Zeitraum
    '2026-02-30;52;;;;;;;;',
  ], ['abc;2026-12-07;17:00;running;x;30;5;150;300']), opt);
  eq('unmögliche und mehrdeutige Werte werden weggelassen, nicht geraten', bad.days, { '2026-12-07': { hrv: 61 } });
  eq('… und gezählt', [bad.skipped, bad.activities.length], [9, 0]);

  const fails = (t) => { try { parseGarminReply(t, opt); return 'ok'; } catch (e) { return e.message; } };
  ok('leerer Text → klare Meldung', /kein Text/.test(fails('  ')));
  ok('fremder Text → klare Meldung', /Keine Garmin-Werte/.test(fails('Dein Schlaf war gut.')));
  ok('vertauschte Spalten → Abbruch statt falscher Zuordnung', /Spalten passen nicht/.test(fails(`GARMIN-TAGE\n${DAY_HEAD.replace('Ruhepuls;HRV', 'HRV;Ruhepuls')}\n2026-12-07;61;52;;;;;;;`)));
  ok('zu langer Text wird abgelehnt', /zu lang/.test(fails('x'.repeat(200001))));
  ok('die leere Vorlage aus der Frage liefert keine Werte', (() => { const q = parseGarminReply(garminPrompt('2026-12-01', '2026-12-09').split('\nRegeln:')[0], opt); return !Object.keys(q.days).length && !q.activities.length; })());

  const p = garminPrompt('2026-12-03', '2026-12-09');
  ok('Frage: Zeitraum, Format und „nichts erfinden“', p.includes('2026-12-03 bis 2026-12-09') && p.includes(DAY_HEAD) && p.includes(ACT_HEAD) && /Erfinde keine Werte/.test(p) && /Nur lesen/.test(p));
  const pa = garminPrompt(null, '2026-12-09');
  ok('Frage „Alles“: ohne festes Startdatum, mit Format und Regeln', /alle meine Werte/.test(pa) && !/null|undefined/.test(pa) && pa.includes(DAY_HEAD) && pa.includes(ACT_HEAD) && /Erfinde keine Werte/.test(pa) && /mit dem neuesten beginnen/.test(pa));
  ok('Frage mit Zeitraum enthält die Zusatzregeln für „Alles“ nicht', !/Ersten Tag finden/.test(p));
  const many = Array.from({ length: 400 }, (_, i) => `${addDays('2026-12-08', -i)};52;61;80;431;30;85;8400;;35`);
  const ra = parseGarminReply(wrap(many), { today: '2026-12-09' });
  eq('„Alles“: 400 Tage ohne Startgrenze gelesen', [Object.keys(ra.days).length, ra.skipped], [400, 0]);
  eq('mehrere Codeblöcke in einem Text', Object.keys(parseGarminReply(`${wrap(['2026-12-07;52;;;;;;;;'])}\n${wrap(['2026-12-06;53;;;;;;;;'])}`, opt).days).sort(), ['2026-12-06', '2026-12-07']);
  eq('Zeitraum-Vorschlag: nie / gestern / vor 6 / vor 10 / vor 60 Tagen', [null, '2026-12-08', '2026-12-03', '2026-11-29', '2026-10-10'].map((d) => suggestDays(d, '2026-12-09')), [14, 7, 14, 14, 28]);
  eq('letzter Abgleich: nur Garmin zählt', lastSync([{ src: 'apple', to: '2026-12-09' }, { src: 'garmin', to: '2026-12-05' }, { src: 'garmin', to: '2026-12-07' }]), '2026-12-07');

  const stored = { '2026-12-07': { date: '2026-12-07', rhr: 49, ext: [{ id: 'garmin:2026-12-07 17:00:12:Radfahren', src: 'garmin', date: '2026-12-07', time: '17:00' }] } };
  const pl = planImport(stored, [], r);
  eq('eigener Ruhepuls bleibt', pl.per.rhr.manual, 1);
  eq('Aktivität aus früherem CSV-Import wird am Startzeitpunkt erkannt', [pl.acts.known, pl.acts.add.length], [1, 1]);
  for (const [date, v] of Object.entries(r.days)) ok(`Tag ${date} besteht die Speicher-Prüfung`, !!guard('days', { date, ...v, ext: r.activities.filter((a) => a.date === date) }));
}

section('Trainingsplan mit Datum');
{
  const {
    parsePlan, planText, planEntry, planCovers, movedPlan, withPlanExercises,
  } = await import('./plan.js');
  const { plannedItems } = await import('./workouts.js');
  const txt = (...l) => ['COMEBACK-PLAN;Testplan;2026-01-05;2026-01-11', ...l].join('\n');
  const T = 'TAG;2026-01-07;kraft-x;Kraft X;Kraft;40;Hinweis';
  const U = 'UE;ueb-1;Übung 1;3;8;10;Wdh;ja;12,5;75;langsam';
  const { plan, errors } = parsePlan(`Hier ist dein Plan:\n\`\`\`\n${txt(T, U, 'UE;ueb-2;Übung 2;2;30;30;s;nein;;;', 'TAG;2026-01-10;rad;Rad;Cardio;20;')}\n\`\`\`\nViel Spaß!`);
  eq('Plan aus Antwort mit Codeblock gelesen', [errors, plan?.days.length], [[], 2]);
  eq('Werte der Übung', plan.days[0].exercises[0], { id: 'ueb-1', name: 'Übung 1', sets: 3, min: 8, max: 10, unit: 'reps', side: true, kg: 12.5, rest: 75, tip: 'langsam' });
  eq('leeres Gewicht und leere Pause bleiben leer', [plan.days[0].exercises[1].kg, plan.days[0].exercises[1].rest], [null, null]);
  eq('Plan → Text → Plan ergibt dasselbe', parsePlan(planText(plan)).plan, plan);
  const bad = (...l) => parsePlan(txt(...l)).plan === null;
  ok('Datum außerhalb des Plans wird abgelehnt', bad('TAG;2026-02-07;kraft-x;Kraft X;Kraft;40;', U));
  ok('unmögliches Datum wird abgelehnt', bad('TAG;2026-01-32;kraft-x;Kraft X;Kraft;40;', U));
  ok('unklares Gewicht wird abgelehnt', bad(T, U.replace('12,5', 'ca. 12')));
  ok('fehlendes Feld wird abgelehnt', bad(T, 'UE;ueb-1;Übung 1;3;8;10;Wdh;ja;12'));
  ok('Übung ohne Tag wird abgelehnt', bad(U));
  ok('Kraft ohne Übungen wird abgelehnt', bad(T));
  ok('doppeltes Training am selben Tag wird abgelehnt', bad(T, U, T, U));
  ok('fremder Text ist kein Plan', parsePlan('Hallo').plan === null && parsePlan(null).plan === null);

  const tpls = [{ id: 'fest', name: 'Fest', kind: 'strength', cat: 'kraft', days: [1, 2, 3, 4, 5, 6, 7] }];
  const names = (d) => plannedItems(d, tpls, plan).map((x) => x.name);
  eq('im Zeitraum gilt der Plan, davor und danach die festen Tage', [names('2026-01-04'), names('2026-01-06'), names('2026-01-07'), names('2026-01-12')], [['Fest'], [], ['Kraft X'], ['Fest']]);
  eq('ohne Plan gelten die festen Tage', plannedItems('2026-01-07', tpls, null).map((x) => x.name), ['Fest']);
  const D = (d, sessions = []) => dayInfo(d, { templates: tpls, sessions, plan, today: '2026-01-06' });
  eq('Kalender: Planeinheit und Pause', [D('2026-01-07').markers, D('2026-01-08').planRest, D('2026-01-07').planRest], [['plan'], true, false]);
  eq('Kalender: erledigte Einheit ist nicht mehr offen', D('2026-01-07', [{ date: '2026-01-07', tplId: 'kraft-x', kind: 'strength', exercises: [] }]).planned.length, 0);
  eq('Wochenplan zählt Planeinheiten', weekPlan('2026-01-05', tpls, [{ date: '2026-01-07', tplId: 'kraft-x' }], plan).flatMap((d) => d.items).map((x) => x.done), [true, false]);

  const mv = movedPlan(plan, '2026-01-07', 'kraft-x', '2026-01-13');
  eq('Verschieben: neuer Tag, Zeitraum wächst mit, Original bleibt', [!!planEntry(mv, '2026-01-13', 'kraft-x'), planEntry(mv, '2026-01-07', 'kraft-x'), mv.to, plan.to], [true, null, '2026-01-13', '2026-01-11']);
  ok('verschobener Plan bleibt gültig', planCovers(mv, '2026-01-13') && parsePlan(planText(mv)).plan !== null);
  const old = { id: 'kraft-x', name: 'Kraft X', kind: 'strength', exercises: [{ id: 'alt', name: 'Alt', sets: 5 }, { id: 'ueb-1', name: 'Übung 1', sets: 4 }, { id: 'ende', name: 'Ende', sets: 1 }] };
  const merged = withPlanExercises(plan, [old, { id: 'rad', name: 'Rad', kind: 'cardio' }]);
  eq('neue Plan-Übung kommt an passender Stelle in die Vorlage', [merged.list[0].exercises.map((x) => x.id), merged.added.length], [['alt', 'ueb-1', 'ueb-2', 'ende'], 1]);
  eq('vorhandene Übungen der Vorlage bleiben unverändert', [merged.list[0].exercises[1], old.exercises.length], [old.exercises[1], 3]);
  eq('zweites Mal ergänzt nichts', withPlanExercises(plan, merged.list).added, []);

  let err = '';
  try { movedPlan(movedPlan(plan, '2026-01-07', 'kraft-x', '2026-01-08'), '2026-01-08', 'kraft-x', '2026-01-08'); } catch (e) { err = e.message; }
  ok('Verschieben auf belegten Tag wird abgelehnt', /schon im Plan/.test(err));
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
  {
    const keep = { u: S.meta.aiProxyUrl, t: S.meta.aiProxyToken };
    S.meta.aiProxyUrl = 'https://test-proxy.example.workers.dev';
    S.meta.aiProxyToken = 'PROXY-TOKEN-TEST-nie-ins-backup';
    const b2 = JSON.stringify(await buildBackup({ withPhotos: false }));
    for (const [k, v] of [['aiProxyUrl', keep.u], ['aiProxyToken', keep.t]]) { if (v == null) delete S.meta[k]; else S.meta[k] = v; }
    ok('Proxy-Adresse und App-Token sind nie im Backup', !b2.includes('PROXY-TOKEN-TEST') && !b2.includes('test-proxy') && !b2.includes('"aiProxyToken"'));
  }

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
  let c3 = '';
  try { await decryptText({ ...env, kdf: { ...env.kdf, iterations: 1e10 } }, 'test-passwort-123'); } catch (e) { c3 = e.code; }
  eq('manipulierte Rundenzahl (Geräte-Blockade) wird abgelehnt', c3, 'damaged');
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

// =====================================================================
// Sicherheit (v20) – ausschließlich künstliche Testdaten
// =====================================================================
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const XSS = '"\'><img src=x data-x onerror="window.__xssHit=(window.__xssHit||0)+1"><svg data-x onload="window.__xssHit=(window.__xssHit||0)+1">';

section('Sicherheit: Eingabeprüfung & Prototype Pollution');
{
  const probe = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}},"a":{"__proto__":{"polluted":3}},"ok":1}');
  const problems = [];
  const c = cleanValue(probe, problems, 'x');
  ok('verbotene Schlüssel werden entfernt', !Object.prototype.hasOwnProperty.call(c, '__proto__') && !Object.prototype.hasOwnProperty.call(c, 'constructor') && c.ok === 1);
  ok('… auch verschachtelt', !Object.prototype.hasOwnProperty.call(c.a, '__proto__'));
  eq('… und gezählt', problems.forbidden, 3);
  ok('Object.prototype bleibt sauber', ({}).polluted === undefined && Object.prototype.polluted === undefined);
  const deep = JSON.parse(`${'{"a":'.repeat(20)}1${'}'.repeat(20)}`);
  const p2 = [];
  cleanValue(deep, p2);
  ok('zu tiefe Verschachtelung erkannt', p2.some((x) => /tief/.test(x)));
  const p3 = [];
  cleanValue({ t: 'x'.repeat(LIMITS.str + 1) }, p3);
  ok('zu langer Text erkannt', p3.some((x) => /zu lang/.test(x)));
  const p4 = [];
  cleanValue({ l: new Array(LIMITS.arr + 1).fill(0) }, p4);
  ok('zu lange Liste erkannt', p4.some((x) => /Liste zu lang/.test(x)));
  const p5 = [];
  cleanValue({ d: new Date(), f: () => 1 }, p5);
  ok('fremde Datentypen (Date, Funktion) erkannt', p5.length === 2);

  ok('gültiges Datum', validDate('2026-12-09') && !validDate('2026-02-30') && !validDate('09.12.2026') && !validDate(20261209));
  eq('Tag: Schmerz 12 ist unmöglich', checkRecord('days', { date: '2026-12-09', pain: 12 }).length, 1);
  eq('Tag: Text statt Zahl', checkRecord('days', { date: '2026-12-09', rhr: '55' }).length, 1);
  eq('Tag: gültig', checkRecord('days', { date: '2026-12-09', pain: 3, rhr: 55, note: 'ok' }), []);
  ok('Training ohne Übungsliste ist ungültig', checkRecord('sessions', { id: 1, date: '2026-12-09', kind: 'strength' }).length > 0);
  ok('Cardio ohne Cardio-Angaben ist ungültig', checkRecord('sessions', { id: 1, date: '2026-12-09', kind: 'cardio' }).length > 0);
  ok('Satz mit Text statt Zahl ist ungültig', checkRecord('sessions', { id: 1, date: '2026-12-09', kind: 'strength', exercises: [{ sets: [{ weight: '20kg' }] }] }).length > 0);
  ok('Mahlzeit mit negativen kcal ist ungültig', checkRecord('meals', { id: 1, date: '2026-12-09', kcal: -5 }).length > 0);
  ok('Gewicht 900 kg ist unmöglich', checkRecord('weeks', { week: '2026-12-07', weight: 900 }).length > 0);
  ok('Plan ohne Kennung ist ungültig', checkRecord('templates', { name: 'x' }).length > 0);

  let thrown = '';
  try { guard('days', { date: '2026-12-09', pain: 11 }); } catch (e) { thrown = e.name; }
  eq('Speichern unmöglicher Werte wird verweigert', thrown, 'ValidationError');
  thrown = '';
  try { guard('meals', JSON.parse('{"date":"2026-12-09","__proto__":{"x":1}}')); } catch (e) { thrown = e.name; }
  eq('Speichern mit verbotenem Feldnamen wird verweigert', thrown, 'ValidationError');
  eq('undefined-Felder fallen weg wie bei JSON', guard('physio', { date: '2026-12-09', note: undefined }), { date: '2026-12-09' });

  const evil = {
    app: 'comeback-tracker', version: 2, junk: 'x',
    days: [JSON.parse('{"date":"2026-12-08","pain":2,"__proto__":{"isAdmin":true}}')],
    sessions: [{ id: 1, date: '2026-12-08', kind: 'activity' }], templates: [], weeks: [], progressions: [], meals: [], physio: [], meta: {}, photos: [],
  };
  const san = sanitizeBackup(evil);
  ok('manipuliertes Backup: Fehler für verbotene Feldnamen', san.errors.some((x) => /verbotene/.test(x)));
  ok('manipuliertes Backup: Training ohne Übungsliste erkannt', san.errors.some((x) => /sessions/.test(x)));
  ok('unbekannte Felder oben werden verworfen', !('junk' in san.data) && san.notes.some((x) => /ignoriert/.test(x)));
  let rbErr = '';
  try { await restoreBackup(evil); } catch (e) { rbErr = e.code; }
  eq('restoreBackup verweigert manipulierte Daten (nichts wird geschrieben)', rbErr, 'invalid');
  let big = '';
  try { parseBackupText(`{"app":"comeback-tracker","x":"${'a'.repeat(10)}"}`.padEnd(LIMITS.fileBytes + 10, ' ')); } catch (e) { big = e.code; }
  eq('zu große Backup-Datei wird abgelehnt', big, 'large');
}

section('Sicherheit: Fotos im Backup');
{
  ok('echtes PNG wird erkannt', decodeImageDataUrl(PNG)?.type === 'image/png');
  const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')}`;
  eq('SVG (kann Skripte enthalten) wird abgelehnt', decodeImageDataUrl(svg), null);
  eq('HTML als Foto wird abgelehnt', decodeImageDataUrl(`data:text/html;base64,${btoa('<script>alert(1)</script>')}`), null);
  eq('falscher Typ: HTML-Bytes als „PNG“ getarnt', decodeImageDataUrl(`data:image/png;base64,${btoa('<html><script>x</script>')}`), null);
  eq('kaputtes Base64', decodeImageDataUrl('data:image/png;base64,@@@'), null);
  ok('Signaturen JPEG/GIF/WebP/HEIC', sniffImage([0xff, 0xd8, 0xff, 0]) === 'image/jpeg' && sniffImage([...'GIF8'].map((c) => c.charCodeAt(0))) === 'image/gif'
    && sniffImage([...'RIFF____WEBP'].map((c) => c.charCodeAt(0))) === 'image/webp' && sniffImage([0, 0, 0, 0, ...[...'ftypheic'].map((c) => c.charCodeAt(0))]) === 'image/heic');
  const withSvg = {
    app: 'comeback-tracker', version: 2, days: [], sessions: [], templates: [], weeks: [], progressions: [], meals: [], physio: [], meta: {},
    photos: [{ id: 1, date: '2026-12-08', dataUrl: svg }],
  };
  ok('Backup mit SVG-„Foto“ wird blockiert', sanitizeBackup(withSvg).errors.some((x) => /kein gültiges Bild/.test(x)));
}

section('Sicherheit: ZIP-Bombe');
{
  // Archiv mit gefälschter Größenangabe: „size“ klein, Inhalt groß (unkomprimiert gespeichert)
  const content = new Uint8Array(3000).fill(65);
  const name = new TextEncoder().encode('a.json');
  const head = new Uint8Array(30 + name.length);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, 0x04034b50, true); dv.setUint16(26, name.length, true);
  head.set(name, 30);
  const file = new Blob([head, content]);
  let msg = '';
  try { await entryText(file, { name: 'a.json', method: 0, offset: 0, compSize: content.length, size: 10 }, 1000); } catch (e) { msg = e.message; }
  ok('entpackte Menge wird gezählt und begrenzt', /zu groß/.test(msg));
  eq('… normale Größe funktioniert', (await entryText(file, { name: 'a.json', method: 0, offset: 0, compSize: content.length, size: 3000 })).length, 3000);
}

section('Sicherheit: Verschlüsselung (Bausteine)');
{
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const rec = { date: '2026-12-09', note: 'Knie geheim ä', n: 3, img: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) };
  const box = await seal(dek, 'days', rec);
  const ct = new TextDecoder().decode(box.ct);
  ok('Datensatz verschlüsselt (kein Klartext)', !ct.includes('Knie') && !ct.includes('note'));
  const back = await openBox(dek, 'days', box);
  ok('Entschlüsseln liefert den Datensatz samt Bild zurück', back.note === rec.note && back.n === 3 && back.img instanceof Blob && (await back.img.arrayBuffer()).byteLength === 3);
  const box2 = await seal(dek, 'days', rec);
  ok('jede Verschlüsselung hat einen eigenen IV', !box.iv.every((b, i) => b === box2.iv[i]));
  let swapped = false;
  try { await openBox(dek, 'meals', box); } catch { swapped = true; }
  ok('Datensatz lässt sich nicht in einen anderen Bereich verschieben', swapped);
  const bad = { ...box, ct: new Uint8Array(box.ct).map((b, i) => (i === 5 ? b ^ 1 : b)).buffer };
  let tamper = false;
  try { await openBox(dek, 'days', bad); } catch { tamper = true; }
  ok('veränderte verschlüsselte Daten werden erkannt (GCM)', tamper);
  const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  let wrongKey = false;
  try { await openBox(other, 'days', box); } catch { wrongKey = true; }
  ok('falscher Schlüssel kann nicht entschlüsseln', wrongKey);
  const codes = new Set(Array.from({ length: 50 }, newRecoveryCode));
  ok('Wiederherstellungscodes: Format und Zufall', codes.size === 50 && [...codes].every((c) => /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{1,4}){6}$/.test(c)));
  eq('Code-Eingabe ist tolerant (klein, Leerzeichen)', normCode('ab2c-d3ef gh'), 'AB2CD3EFGH');
  let iterErr = false;
  try { await deriveKek('x', new Uint8Array(16), 1e9); } catch { iterErr = true; }
  ok('manipulierte Rundenzahl wird abgelehnt', iterErr);
}

section('Sicherheit: Datentresor (Test-Datenbank)');
{
  await loadAll();
  await saveDay({ date: '2026-12-08', pain: 3, note: 'Tresor-Notiz' });
  await saveMeal({ date: '2026-12-08', type: 'Snack', desc: 'Tresor-Essen', kcal: 200 });
  const code = await vault.enable('Test-Passwort-123');
  const rawDays = await rawStore('days');
  ok('nach dem Einschalten ist nichts mehr im Klartext', rawDays.every((r) => r.__vault) && !JSON.stringify(await rawStore('meals'), (k, v) => (ArrayBuffer.isView(v) || v instanceof ArrayBuffer ? 0 : v)).includes('Tresor-Essen'));
  const hdr = JSON.stringify(await rawStore('vault'));
  ok('Passwort und Code stehen nirgends', !hdr.includes('Test-Passwort-123') && !hdr.includes(code.replace(/-/g, '')));
  await loadAll();
  eq('entsperrt: Daten lesbar', [S.days['2026-12-08']?.note, S.meals.some((m) => m.desc === 'Tresor-Essen')], ['Tresor-Notiz', true]);
  await saveDay({ date: '2026-12-09', pain: 1 });
  ok('neue Einträge werden verschlüsselt gespeichert', (await rawStore('days')).every((r) => r.__vault));
  await saveMeal({ ...S.meals[0], kcal: 250 });
  await deleteMeal(S.meals[0]);
  ok('Papierkorb ist ebenfalls verschlüsselt', (await rawStore('trash')).every((r) => r.__vault));
  db.setDataKey(null);
  let locked = '';
  try { await db.getAll('days'); } catch (e) { locked = e.name; }
  eq('gesperrt: kein Lesen möglich', locked, 'LockedError');
  eq('falsches Passwort', await vault.unlock('falsch-falsch'), false);
  eq('richtiges Passwort', await vault.unlock('Test-Passwort-123'), true);
  db.setDataKey(null);
  eq('Wiederherstellungscode', await vault.unlock(code, { withCode: true }), true);
  await vault.changePassword('Test-Passwort-123', 'Neu-Passwort-456');
  db.setDataKey(null);
  eq('nach Passwortwechsel gilt nur das neue', [await vault.unlock('Test-Passwort-123'), await vault.unlock('Neu-Passwort-456')], [false, true]);
  const code2 = await vault.newCode('Neu-Passwort-456');
  db.setDataKey(null);
  eq('neuer Code ersetzt den alten', [await vault.unlock(code, { withCode: true }), await vault.unlock(code2, { withCode: true })], [false, true]);
  let offErr = false;
  try { await vault.disable('falsch-falsch'); } catch { offErr = true; }
  ok('Ausschalten nur mit Passwort', offErr);
  await vault.disable('Neu-Passwort-456');
  await loadAll();
  ok('nach dem Ausschalten: alles wieder lesbar und unverschlüsselt', (await rawStore('days')).every((r) => !r.__vault) && S.days['2026-12-08']?.note === 'Tresor-Notiz');
  eq('Tresor-Status aus', (await vault.status()).enabled, false);
  await db.closeDb();
  await db.deleteDatabase();
  ok('Datenbank lässt sich vollständig löschen', !(await indexedDB.databases()).some((d) => d.name === 'comeback-tracker-test'));
}

section('Sicherheit: XSS mit gespeicherten Daten (Test-Datenbank)');
{
  window.__xssHit = 0;
  await loadAll();
  await saveDay({ date: T, pain: 2, note: XSS, activities: [XSS] });
  await saveSession({ date: T, kind: 'strength', name: XSS, duration: 30, exercises: [{ exId: 'x', name: XSS, sets: [{ weight: 10, reps: 5, secs: null, pain: 1 }] }] });
  await saveMeal({ date: T, type: XSS, desc: XSS, note: XSS, kcal: 100, items: [{ name: XSS, amount: XSS, kcal: 100 }] });
  await savePhysio({ date: T, type: XSS, content: XSS, feedback: XSS, clearance: XSS, restrictions: XSS });
  await setMeta('profile', XSS);
  const views = { Verlauf: dashboard.render, Training: training.renderList, Reha: knee.render, Essen: (el) => nutrition.render(el, T), Kalender: (el) => calendar.render(el, T), Mehr: more.render };
  const box = document.createElement('div');
  box.hidden = true;
  document.body.append(box);
  let injected = 0;
  const failed = [];
  const shown = [];
  for (const [name, fn] of Object.entries(views)) {
    const el = document.createElement('div');
    box.append(el);
    try { await fn(el); } catch (e) { failed.push(`${name}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 200));
    injected += el.querySelectorAll('[data-x]').length;
    if ((el.textContent + [...el.querySelectorAll('textarea,input')].map((i) => i.value).join('')).includes('onerror=')) shown.push(name);
  }
  box.remove();
  eq('alle 6 Ansichten zeichnen fehlerfrei', failed, []);
  // Verlauf und Kalender zeigen Namen/Notizen erst in Detailansichten – dort wurde im Browser per Klick-Test geprüft
  ok('präparierter Text erscheint in Training, Reha, Essen, Mehr nur als Text', ['Training', 'Reha', 'Essen', 'Mehr'].every((n) => shown.includes(n)), shown.join(', '));
  eq('kein eingeschleustes Element in 6 Ansichten', injected, 0);
  eq('kein Schadcode ausgeführt', window.__xssHit, 0);
  ok('esc() maskiert alle HTML-Sonderzeichen', esc('<a href="x" onclick=\'y\'>&</a>') === '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  await db.closeDb();
  await db.deleteDatabase();
}

section('Sicherheit: Service Worker & Content Security Policy');
{
  const sw = await (await fetch('./sw.js', { cache: 'no-store' })).text();
  const assets = [...sw.matchAll(/'\.\/([\w.-]+\.(?:js|css|html|png|webmanifest))'/g)].map((m) => m[1]);
  const missing = [];
  for (const a of assets) if (!(await fetch(`./${a}`, { method: 'HEAD', cache: 'no-store' })).ok) missing.push(a);
  eq('alle Offline-Dateien existieren', missing, []);
  const html = await (await fetch('./index.html', { cache: 'no-store' })).text();
  const mods = [...html.matchAll(/src="([\w.-]+\.js)"/g)].map((m) => m[1]);
  ok('index.html: alle Skripte sind offline verfügbar', mods.every((m) => assets.includes(m)));
  const appJs = await (await fetch('./app.js', { cache: 'no-store' })).text();
  const imported = new Set();
  const queue = ['app.js'];
  while (queue.length) {
    const f = queue.pop();
    if (imported.has(f)) continue;
    imported.add(f);
    const src = f === 'app.js' ? appJs : await (await fetch(`./${f}`, { cache: 'no-store' })).text();
    for (const m of src.matchAll(/(?:from|import\()\s*'\.\/([\w.-]+\.js)'/g)) queue.push(m[1]);
  }
  eq('jedes von der App geladene Modul ist im Offline-Cache', [...imported].filter((f) => !assets.includes(f)), []);
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] || '';
  ok('CSP vorhanden: keine Inline-Skripte/Styles, kein object, base-uri self', /script-src 'self';/.test(csp) && /style-src 'self';/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp) && !/unsafe/.test(csp));
  ok('Netzwerk nur zu eigener Seite und Nährwert-Schätzung', /connect-src 'self' https:\/\/api\.anthropic\.com https:\/\/\*\.workers\.dev;/.test(csp));
  ok('keine Inline-Skripte oder -Handler in index.html', !/<script>(?!<\/script>)|<script(?![^>]*src=)[^>]*>|\son\w+="/i.test(html));
  const allSrc = await Promise.all(assets.filter((a) => a.endsWith('.js')).map(async (a) => [a, await (await fetch(`./${a}`, { cache: 'no-store' })).text()]));
  eq('keine style="…"-Attribute in Vorlagen (CSP)', allSrc.filter(([, t]) => /\sstyle="/.test(t)).map(([a]) => a), []);
  eq('keine Inline-Handler (onclick=…) in Vorlagen (CSP)', allSrc.filter(([, t]) => /\son(click|load|error|change|input|submit)="/.test(t)).map(([a]) => a), []);
  ok('keine fremden Skripte/CDNs', !/<script[^>]+src="https?:/i.test(html) && !allSrc.some(([, t]) => /import[^;]*['"]https?:/.test(t)));
}

// ---------- Ausgabe ----------
const pass = results.filter((r) => r.pass).length;
const out = document.getElementById('out');
const groups = [...new Set(results.map((r) => r.group))];
out.innerHTML = `<h1 class="${pass === results.length ? 'ok' : 'bad'}">${pass} von ${results.length} Tests bestanden</h1>${
  groups.map((g) => `<h2>${g}</h2><ul>${results.filter((r) => r.group === g).map((r) => `<li class="${r.pass ? 'ok' : 'bad'}">${r.pass ? '✓' : '✗'} ${r.name}${r.info ? ` <small>${r.info.replace(/</g, '&lt;')}</small>` : ''}</li>`).join('')}</ul>`).join('')}`;
window.testResults = { pass, total: results.length, failed: results.filter((r) => !r.pass) };
