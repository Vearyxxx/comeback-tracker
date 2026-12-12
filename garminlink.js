// Garmin-Abgleich über Claude: Die App erstellt eine fertige Frage, Claude holt die Werte über den
// Garmin-Konnektor, die Antwort wird hier eingefügt. Reine Funktionen ohne DOM und Datenbank (getestet).
//
// Warum nicht direkt? Der Konnektor gehört zum Claude-Konto, nicht zu dieser Webseite, und Garmin gibt seine
// Schnittstelle nur an zugelassene Firmen mit eigenem Server frei. Die App selbst überträgt hier nichts.
//
// Die Antwort ist fremder Text und wird streng gelesen: feste Überschriften, feste Spaltenzahl, feste Grenzen.
// Was nicht passt, wird weggelassen und gezählt – nie geraten.

import { DAY_NUM, validDate } from './validate.js';
import { addDays } from './utils.js';

export const DAY_HEAD = 'Datum;Ruhepuls;HRV;Sleep Score;Schlafminuten;Stress;Body Battery;Schritte;VO2max;Aktive Minuten';
export const ACT_HEAD = 'ID;Datum;Uhrzeit;Art;Name;Minuten;Kilometer;Puls;Kalorien';
const DAY_KEYS = ['rhr', 'hrv', 'sleepScore', 'sleepMin', 'stress', 'bodyBattery', 'steps', 'vo2max', 'activeMin'];
/** Diese Werte stehen erst am Tagesende fest – für heute werden sie nicht übernommen */
const PARTIAL = ['stress', 'bodyBattery', 'steps', 'activeMin'];
export const SYNC_DAYS = [7, 14, 28];
const MAX_CHARS = 200000;

/** Datum des letzten übernommenen Garmin-Imports (oder null) */
export const lastSync = (imports) => (imports || []).filter((l) => l.src === 'garmin' && validDate(l.to)).map((l) => l.to).sort().at(-1) || null;

/** Kleinster Zeitraum, der alles seit dem letzten Abgleich abdeckt (inkl. des Tages davor, der noch unvollständig war) */
export function suggestDays(last, today) {
  if (!last) return 14;
  return SYNC_DAYS.find((n) => addDays(today, -n + 1) < last) || SYNC_DAYS.at(-1);
}

/** Die Frage an Claude. Enthält nur den Zeitraum, keine Gesundheitsdaten. from = null: alles seit Beginn der Aufzeichnung. */
export function garminPrompt(from, to) {
  const range = from ? `meine Werte vom ${from} bis ${to}` : `alle meine Werte vom ersten aufgezeichneten Tag bis ${to}`;
  const all = from ? '' : `
- Ersten Tag finden: get_weekly_steps mit 52 Wochen, weiter zurück, bis keine Daten mehr kommen. Nenne keine Tage davor.
- Abfragen mit Höchstdauer in Abschnitte teilen (Schlaf und VO2max je 90 Tage). Schritte darfst du aus get_stats_range nehmen (je 28 Tage).
- get_stats für jeden Tag abrufen, mit dem neuesten beginnen. Schaffst du nicht alle, lass die fehlenden Felder leer und schreibe unter den Codeblock, ab welchem Tag sie fehlen.
- Wird die Antwort zu lang, teile sie in mehrere Codeblöcke, jeder mit beiden Überschriften und Spaltenzeilen.`;
  return `Hole über den Garmin-Konnektor ${range}. Nur lesen, bei Garmin nichts ändern.

${from ? 'Antworte ausschließlich mit einem Codeblock' : 'Antworte mit einem Codeblock'} in genau diesem Format (Semikolon als Trennzeichen, Überschriften unverändert):

GARMIN-TAGE
${DAY_HEAD}
GARMIN-AKTIVITAETEN
${ACT_HEAD}

Regeln:
- Erfinde keine Werte. Was Garmin nicht liefert, bleibt leer (die Semikolons bleiben stehen).
- Eine Zeile pro Tag und eine pro Aktivität, jeweils unter der passenden Überschrift. Datum als JJJJ-MM-TT, Uhrzeit als HH:MM.
- Zahlen ohne Einheit und ohne Tausenderpunkt.
- Ruhepuls, HRV (avg_overnight_hrv), Sleep Score und Schlafminuten (sleep_seconds / 60, ganze Zahl): get_sleep_summary_range.
- Stress (avg_stress_level), Body Battery (body_battery_highest), Schritte (total_steps) und Aktive Minuten (moderate + vigorous_intensity_minutes): get_stats pro Tag. Für ${to} diese vier Felder leer lassen, falls der Tag noch läuft.
- VO2max: get_vo2max_trend, nur an Tagen mit echter Messung (nicht „carried_forward“).
- Aktivitäten: get_activities_by_date, alle Seiten. Art = type unverändert, Minuten ganzzahlig, Kilometer mit einer Nachkommastelle, Semikolons im Namen durch Komma ersetzen.${all}`;
}

/** „422“, „51,6“ → Zahl; leer → null; alles andere (z. B. „8.432“ = unklar) → NaN */
function num(s) {
  s = s.trim();
  if (!s || /^(-+|–|null|n\/a)$/i.test(s)) return null;
  return /^\d{1,6}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}
const norm = (s) => s.toLowerCase().replace(/\s+/g, '');
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Antwort von Claude lesen.
 * @param opts.from,opts.today erlaubter Zeitraum  @param opts.typeLabel Garmin-Typ → deutscher Name
 * @returns { src, days, activities, skipped, partial } – skipped = weggelassene Werte/Zeilen, partial = laufender Tag
 */
export function parseGarminReply(text, { from = '0000-00-00', today, typeLabel = (t) => t } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Es wurde kein Text eingefügt.');
  if (text.length > MAX_CHARS) throw new Error('Der Text ist zu lang.');
  const days = {};
  const acts = new Map();
  let skipped = 0;
  let partial = 0;
  let part = null;    // 'days' | 'acts'
  let ready = false;  // Spaltenüberschrift gelesen?
  let heads = 0;

  /** Zahl prüfen: außerhalb der Grenzen oder unlesbar → null und gezählt */
  const field = (raw, lo, hi) => {
    const v = num(raw);
    if (v == null) return null;
    if (Number.isNaN(v) || v < lo || v > hi) { skipped++; return null; }
    return v;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^GARMIN-TAGE$/i.test(line)) { part = 'days'; ready = false; continue; }
    if (/^GARMIN-AKTIVIT(AE|Ä)TEN$/i.test(line)) { part = 'acts'; ready = false; continue; }
    if (!part) continue;
    if (line.startsWith('```')) { part = null; continue; }
    if (!ready) {
      if (norm(line) !== norm(part === 'days' ? DAY_HEAD : ACT_HEAD)) throw new Error('Die Spalten passen nicht. Bitte die Frage neu kopieren und Claude noch einmal fragen.');
      ready = true;
      heads++;
      continue;
    }
    if (!line.includes(';')) continue; // Text nach der Tabelle
    const c = line.split(';').map((x) => x.trim());
    const date = part === 'days' ? c[0] : c[1];
    if (c.length !== (part === 'days' ? 10 : 9) || !validDate(date) || date < from || date > today) { skipped++; continue; }

    if (part === 'days') {
      const out = {};
      DAY_KEYS.forEach((k, i) => {
        const v = field(c[i + 1], ...DAY_NUM[k]);
        if (v == null || (v === 0 && k !== 'stress')) return; // 0 = nicht gemessen
        if (date === today && PARTIAL.includes(k)) { partial++; return; }
        out[k] = k === 'vo2max' ? r1(v) : Math.round(v);
      });
      if (Object.keys(out).length) days[date] = out;
    } else {
      if (!/^\d{5,20}$/.test(c[0])) { skipped++; continue; }
      const min = field(c[5], 0, 2880);
      const km = field(c[6], 0, 1000);
      const hr = field(c[7], 20, 250);
      const kcal = field(c[8], 0, 20000);
      const type = /^[a-z0-9_]{1,40}$/.test(c[3]) ? c[3] : '';
      acts.set(c[0], {
        id: `garmin:${c[0]}`, // gleiche Kennung wie im Garmin-Datenexport → keine Doppelten
        src: 'garmin',
        date,
        time: /^([01]\d|2[0-3]):[0-5]\d$/.test(c[2]) ? c[2] : '',
        type: typeLabel(type),
        name: c[4].slice(0, 120),
        min: min ? Math.round(min) : null,
        km: km && r1(km) ? r1(km) : null,
        avgHr: hr ? Math.round(hr) : null,
        kcal: kcal ? Math.round(kcal) : null,
      });
    }
  }
  if (!heads) throw new Error('Keine Garmin-Werte erkannt. Bitte den ganzen Codeblock aus Claudes Antwort kopieren.');
  return { src: 'garmin', days, activities: [...acts.values()], skipped, partial };
}
