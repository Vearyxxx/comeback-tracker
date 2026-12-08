// Physio-Bericht, „Für Claude zusammenfassen“, Export/Import (JSON, CSV) und Garmin-CSV-Import.
// Leere Felder bleiben leer und fließen nicht in Durchschnitte ein.

import { S, getPhotos, replaceAll, saveDay, setMeta } from './store.js';
import {
  isoDate, addDays, dateRange, fmtDate, fmtNum, fmtMin, avg, blobToDataUrl, dataUrlToBlob, weekStart,
} from './utils.js';
import {
  ampel, alarmsOf, morningLabel, BASELINE, AMPEL_LABEL, loadHints, LOCATIONS, mobilityLabel, CAPACITY,
} from './logic.js';
import { sessionsDesc, entrySummary, cardioSummary } from './progress.js';
import { currentPhase, criterionState } from './phases.js';
import {
  dayTotals, mealsOf, hasFood, targetsOf, MACROS,
} from './nutrition.js';
import { formScore, moodLabel } from './insights.js';
import { sessionVolume, setVolume } from './trainstats.js';
import { incompleteReasons } from './foods.js';

const rnd = (v) => (v == null ? '?' : Math.round(v));

/** "E 120 · KH 300 · F 80 g · 2600 kcal (3/3 Mahlzeiten)" oder null */
function nutritionText(date) {
  const t = dayTotals(date);
  if (!t.count && !t.fromDay) return null;
  if (!t.has) return `${t.count} Mahlzeiten ohne Werte`;
  return `E ${rnd(t.protein)} · KH ${rnd(t.carbs)} · F ${rnd(t.fat)} g${t.fiber != null ? ` · Ba ${rnd(t.fiber)} g` : ''} · ${rnd(t.kcal)} kcal (${t.fromDay ? 'Tageswerte' : `${t.counted}/${t.count} Mahlzeiten`})`;
}

const A = { green: 'G', yellow: 'Y', red: 'R' };
export const locText = (d) => (d.painLoc || []).map((v) => LOCATIONS.find((l) => l.v === v)?.label || v).join('/');

/** Reha-Tagebuch eines Tages als Textteile (nur erfasste Felder) */
export function rehaParts(d) {
  const p = [];
  if (d.painWhen?.length) p.push(`Schmerz bei: ${d.painWhen.join(', ')}`);
  if (d.mobility) p.push(`Beweglichkeit: ${mobilityLabel(d.mobility)}`);
  if (d.loadCap != null) p.push(`Belastbarkeit ${d.loadCap}/5 (${CAPACITY[d.loadCap - 1]})`);
  if (d.romFlex != null) p.push(`Beugung ${d.romFlex}°`);
  if (d.romExt != null) p.push(`Streckdefizit ${d.romExt}°`);
  if (d.girth != null) p.push(`Umfang ${fmtNum(d.girth, 1)} cm`);
  return p;
}

/** Physio-Einträge eines Zeitraums als Zeilen */
function physioLines(from, to) {
  const out = [];
  const list = S.physio.filter((p) => p.date >= from && p.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const p of list) {
    out.push(`${fmtDate(p.date)}${p.time ? ` ${p.time}` : ''} ${p.type || 'Termin'}${p.content ? `: ${p.content.replace(/\s+/g, ' ')}` : ''}`);
    if (p.feedback) out.push(`   Rückmeldung: ${p.feedback.replace(/\s+/g, ' ')}`);
    if (p.exercises) out.push(`   Übungen: ${p.exercises.replace(/\s+/g, ' ')}`);
    if (p.restrictions) out.push(`   Einschränkungen: ${p.restrictions.replace(/\s+/g, ' ')}`);
    if (p.clearance) out.push(`   Freigabe laut Physio: ${p.clearance.replace(/\s+/g, ' ')}`);
  }
  return out;
}

function periodData(nDays) {
  const to = isoDate();
  const from = addDays(to, -(nDays - 1));
  const dates = dateRange(from, to);
  const days = dates.map((d) => S.days[d]).filter(Boolean);
  const sessions = sessionsDesc().filter((s) => s.date >= from && s.date <= to).reverse();
  const progs = S.progressions.filter((p) => p.date >= from && p.date <= to);
  const weights = Object.values(S.weeks).filter((w) => (w.date || w.week) >= from).sort((a, b) => (a.week < b.week ? -1 : 1));
  return { from, to, dates, days, sessions, progs, weights };
}

function avgLine(days) {
  const parts = [];
  const add = (label, key, base, unit = '', f = (v) => fmtNum(v, 0)) => {
    const v = days.map((d) => d[key]).filter((x) => x != null);
    if (v.length) parts.push(`${label} ${f(avg(v))}${unit} (Basis ${f(base)}${unit}, n=${v.length})`);
  };
  add('Ruhepuls', 'rhr', BASELINE.rhr);
  add('HRV', 'hrv', BASELINE.hrv, ' ms');
  add('Schlaf', 'sleepMin', BASELINE.sleepMin, '', fmtMin);
  add('Sleep Score', 'sleepScore', BASELINE.sleepScore);
  add('Stress', 'stress', BASELINE.stress);
  const bb = days.map((d) => d.bodyBattery).filter((x) => x != null);
  if (bb.length) parts.push(`Body Battery ${fmtNum(avg(bb), 0)} (n=${bb.length})`);
  return parts;
}

function sessionLines(sessions) {
  const out = [];
  for (const s of sessions) {
    const vol = sessionVolume(s);
    const head = `${fmtDate(s.date)} ${s.name}${s.duration ? ` (${s.duration} min)` : ''}`;
    if (s.kind === 'cardio') {
      out.push(`${head}: ${cardioSummary(s)}`);
    } else {
      out.push(`${head}${vol != null ? ` · Volumen ${fmtNum(vol, 0)} kg` : ''}`);
      for (const e of s.exercises) out.push(`   ${e.name}: ${entrySummary(e)}`);
    }
    if (s.note) out.push(`   Notiz: ${s.note}`);
  }
  return out;
}

function phaseLines() {
  const p = currentPhase();
  const lines = [`Phase ${p.id} – ${p.name}${p.startedAt ? ` (seit ${fmtDate(p.startedAt)})` : ''}`];
  for (const c of p.criteria) lines.push(`   [${criterionState(c).done ? 'x' : ' '}] ${c.text}`);
  lines.push(`   [${p.physioOk ? 'x' : ' '}] Okay der Physiotherapeutin`);
  return lines;
}

// =====================================================================
// Physio-Bericht (14 Tage)
// =====================================================================
export function physioReport() {
  const P = periodData(14);
  const L = [];
  L.push('PHYSIO-BERICHT – Knie rechts');
  L.push(`Zeitraum: ${fmtDate(P.from)} – ${fmtDate(P.to)} (14 Tage), erstellt ${fmtDate(isoDate())}`);
  L.push('');
  L.push('AKTUELLE PHASE');
  L.push(...phaseLines());

  // Ampel
  const counts = { green: 0, yellow: 0, red: 0 };
  const seq = P.dates.map((d) => {
    const a = ampel(S.days[d]);
    if (a.color) counts[a.color]++;
    return `${fmtDate(d, { day: '2-digit', month: '2-digit' })} ${a.color ? A[a.color] + (a.provisional ? '?' : '') : '–'}`;
  });
  const pains = P.days.map((d) => d.pain).filter((x) => x != null);
  L.push('');
  L.push('KNIE-AMPEL');
  L.push(`Grün ${counts.green} · Gelb ${counts.yellow} · Rot ${counts.red} · ohne Eintrag ${14 - counts.green - counts.yellow - counts.red}  (G/Y/R, ? = Morgen-Check fehlt)`);
  L.push(`Verlauf: ${seq.join(' | ')}`);
  if (pains.length) L.push(`Knie-Schmerz (Abend): Ø ${fmtNum(avg(pains), 1)} · max ${Math.max(...pains)} · erfasst an ${pains.length} Tagen`);
  const sw = P.days.filter((d) => d.swelling === true).length;
  const limp = P.days.filter((d) => d.limp === true).length;
  L.push(`Schwellung an ${sw} Tagen · Hinken an ${limp} Tagen`);
  const locs = {};
  P.days.forEach((d) => (d.painLoc || []).forEach((l) => { locs[l] = (locs[l] || 0) + 1; }));
  if (Object.keys(locs).length) L.push(`Schmerzort: ${Object.entries(locs).map(([k, v]) => `${LOCATIONS.find((l) => l.v === k)?.label || k} ${v}×`).join(', ')}`);
  const whens = {};
  P.days.forEach((d) => (d.painWhen || []).forEach((w) => { whens[w] = (whens[w] || 0) + 1; }));
  if (Object.keys(whens).length) L.push(`Schmerz bei: ${Object.entries(whens).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}×`).join(', ')}`);
  const mobs = {};
  P.days.forEach((d) => { if (d.mobility) mobs[d.mobility] = (mobs[d.mobility] || 0) + 1; });
  if (Object.keys(mobs).length) L.push(`Beweglichkeit: ${Object.entries(mobs).map(([k, v]) => `${mobilityLabel(k)} ${v}×`).join(', ')}`);
  const measured = (key, label, unit, dig = 0) => {
    const v = P.days.filter((d) => d[key] != null);
    if (v.length) L.push(`${label}: ${v.map((d) => `${fmtDate(d.date, { day: '2-digit', month: '2-digit' })} ${fmtNum(d[key], dig)}${unit}`).join(' · ')}`);
  };
  measured('loadCap', 'Belastbarkeit (1–5, subjektiv)', '');
  measured('romFlex', 'Beugung', '°');
  measured('romExt', 'Streckdefizit', '°');
  measured('girth', 'Knieumfang', ' cm', 1);
  const kn = P.days.filter((d) => d.kneeNote);
  if (kn.length) {
    L.push('Beschwerden (eigene Notizen):');
    kn.forEach((d) => L.push(`   ${fmtDate(d.date)}: ${d.kneeNote.replace(/\s+/g, ' ')}`));
  }

  // Physio-Termine im Zeitraum
  const pl = physioLines(P.from, P.to);
  if (pl.length) {
    L.push('');
    L.push('PHYSIO-TERMINE & RÜCKMELDUNGEN');
    L.push(...pl);
  }

  // Training
  L.push('');
  L.push(`TRAININGSEINHEITEN (${P.sessions.length})`);
  L.push(...(P.sessions.length ? sessionLines(P.sessions) : ['keine']));

  // Steigerungen
  L.push('');
  L.push('STEIGERUNGEN');
  const acc = P.progs.filter((p) => p.status === 'accepted');
  L.push(...(acc.length ? acc.map((p) => `${fmtDate(p.date)} ${p.name}: ${p.text}`) : ['keine']));

  // Auffälligkeiten
  const flags = [];
  const recoveryDays = [];
  for (const d of P.dates) {
    if (loadHints(S.days, d).length) recoveryDays.push(fmtDate(d, { day: '2-digit', month: '2-digit' }));
  }
  if (recoveryDays.length) flags.push(`Erholung schwach (wenig Schlaf bzw. HRV niedrig + Ruhepuls hoch) an ${recoveryDays.length} Tagen: ${recoveryDays.join(', ')}`);
  for (const d of P.dates) {
    const day = S.days[d];
    if (!day) continue;
    const a = ampel(day);
    const al = alarmsOf(day);
    if (al.length) flags.push(`${fmtDate(d)} WARNZEICHEN: ${al.map((x) => x.label).join(', ')}`);
    if (a.color === 'red') flags.push(`${fmtDate(d)} Rot: ${a.reasons.join(', ')}${day.activities?.length ? ` · Tag: ${day.activities.join(', ')}` : ''}${day.note ? ` · Notiz: ${day.note}` : ''}`);
    else if (day.morning === 'worse') flags.push(`${fmtDate(d)} morgens danach etwas schlechter${day.activities?.length ? ` (Tag: ${day.activities.join(', ')})` : ''}`);
  }
  for (const s of P.sessions) {
    for (const e of s.exercises || []) {
      const mx = Math.max(-1, ...e.sets.map((x) => x.pain ?? -1));
      if (mx >= 3) flags.push(`${fmtDate(s.date)} ${e.name}: Knie-Schmerz ${mx} während der Übung`);
    }
  }
  L.push('');
  L.push('AUFFÄLLIGKEITEN');
  L.push(...(flags.length ? flags : ['keine']));

  // Erholung & Gewicht
  const al = avgLine(P.days);
  L.push('');
  L.push('ERHOLUNG (Garmin, Ø im Zeitraum)');
  L.push(al.length ? al.join(' · ') : 'keine Werte erfasst');
  const lastW = Object.values(S.weeks).sort((a, b) => (a.week < b.week ? 1 : -1))[0];
  if (lastW) L.push(`Gewicht: ${fmtNum(lastW.weight, 1)} kg (${fmtDate(lastW.date || lastW.week)})`);

  const notes = P.days.filter((d) => d.note).map((d) => `${fmtDate(d.date)}: ${d.note}`);
  if (notes.length) {
    L.push('');
    L.push('NOTIZEN');
    L.push(...notes);
  }
  L.push('');
  L.push('Selbst erfasste Daten. Keine medizinische Bewertung.');
  return L.join('\n');
}

// =====================================================================
// Ein Tag für Claude (Text; Fotos werden beim Teilen angehängt)
// photoIds = Mahlzeiten-IDs, deren Foto mitgeschickt wird – in dieser Reihenfolge „Foto 1, 2 …“
// =====================================================================
export function daySummary(date, photoIds = []) {
  const d = S.days[date] || {};
  const L = [];
  const meals = mealsOf(date);
  const nPh = photoIds.length;
  L.push(`TAGESZUSAMMENFASSUNG – ${new Date(`${date}T12:00`).toLocaleDateString('de-AT', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}`);
  L.push(`Bitte schau dir meinen Tag an (Knie, Erholung, Training, Ernährung) und gib mir kurzes Feedback mit 2–3 konkreten Tipps für morgen.${nPh ? ` ${nPh === 1 ? 'Das angehängte Foto ist meine Mahlzeit' : `Die ${nPh} angehängten Fotos sind meine Mahlzeiten`} (Zuordnung siehe [Foto …] unten) – prüf gern auch, ob die geschätzten Nährwerte plausibel sind.` : ''} Freigaben für Laufen, Sprünge und Fußball entscheidet meine Physiotherapeutin.`);
  L.push(`Phase ${currentPhase().id} – ${currentPhase().name}`);
  L.push('');

  // Befinden & Tagesform
  const fsc = formScore(S.days, date);
  const bf = [];
  if (d.mood != null) bf.push(`Befinden ${d.mood}/5 (${moodLabel(d.mood)?.label || ''})`);
  if (fsc.score != null) bf.push(`Tagesform ${fsc.score}/100 (aus ${fsc.parts.length} von 7 Werten: ${fsc.parts.map((p) => `${p.label} ${p.score}`).join(', ')})`);
  if (bf.length) { L.push('BEFINDEN'); L.push(bf.join(' · ')); L.push(''); }

  // Knie
  L.push('KNIE');
  const a = ampel(S.days[date]);
  const knee = [];
  if (a.color) knee.push(`Ampel: ${AMPEL_LABEL[a.color]}${a.provisional ? ' (vorläufig, Morgen-Check fehlt)' : ''}`);
  if (d.pain != null) knee.push(`Schmerz abends ${d.pain}/10${d.painLoc?.length ? ` (${locText(d)})` : ''}`);
  if (d.swelling != null) knee.push(`Schwellung: ${d.swelling ? 'ja' : 'nein'}`);
  if (d.limp != null) knee.push(`Hinken: ${d.limp ? 'ja' : 'nein'}`);
  if (d.morning) knee.push(`Morgen danach: ${morningLabel(d.morning)}`);
  knee.push(...rehaParts(d));
  L.push(knee.length ? knee.join(' · ') : 'nicht erfasst');
  if (d.kneeNote) L.push(`Beschwerden: ${d.kneeNote.replace(/\s+/g, ' ')}`);
  const todayPhysio = physioLines(date, date);
  if (todayPhysio.length) L.push('Physio heute:', ...todayPhysio);
  const al = alarmsOf(d);
  if (al.length) L.push(`WARNZEICHEN: ${al.map((x) => x.label).join(', ')}`);
  if (d.activities?.length) L.push(`Aktivitäten: ${d.activities.join(', ')}`);
  L.push('');

  // Erholung
  L.push(`ERHOLUNG${d.src ? ' (teils importiert: ' + [...new Set(Object.values(d.src))].map((s) => ({ apple: 'Apple Health', garmin: 'Garmin', csv: 'CSV' })[s] || s).join(', ') + ')' : ''}`);
  const g = [];
  if (d.rhr != null) g.push(`Ruhepuls ${d.rhr} (Basis ${BASELINE.rhr})`);
  if (d.hrv != null) g.push(`HRV ${d.hrv} ms (Basis ${BASELINE.hrv})`);
  if (d.sleepMin != null) g.push(`Schlaf ${fmtMin(d.sleepMin)}`);
  if (d.sleepScore != null) g.push(`Sleep Score ${d.sleepScore}`);
  if (d.stress != null) g.push(`Stress ${d.stress}`);
  if (d.bodyBattery != null) g.push(`Body Battery ${d.bodyBattery}`);
  if (d.steps != null) g.push(`${fmtNum(d.steps, 0)} Schritte`);
  if (d.activeMin != null) g.push(`${d.activeMin} aktive Minuten`);
  if (d.vo2max != null) g.push(`VO2max ${fmtNum(d.vo2max, 1)}`);
  if (d.hrvSdnn != null) g.push(`HRV SDNN (Apple) ${d.hrvSdnn} ms`);
  L.push(g.length ? g.join(' · ') : 'nicht erfasst');
  for (const a of d.ext || []) L.push(`Aufgezeichnet: ${extText(a)}`);
  if (loadHints(S.days, date).length) L.push('Hinweis der App: Erholung schwach – heute eher leichter trainieren.');
  L.push('');

  // Training
  const sess = S.sessions.filter((s) => s.date === date);
  L.push(`TRAINING${sess.length ? ` (${sess.length})` : ''}`);
  L.push(...(sess.length ? sessionLines(sess) : ['kein Training eingetragen']));
  L.push('');

  // Ernährung
  L.push('ERNÄHRUNG (Nährwerte geschätzt)');
  const t = dayTotals(date);
  const tg = targetsOf();
  if (t.has) {
    L.push(`Summe${t.fromDay ? ' (Tageswerte, als Ganzes eingetragen)' : t.counted < t.count ? ` (nur ${t.counted} von ${t.count} Mahlzeiten mit Werten)` : ''}: E ${rnd(t.protein)} · KH ${rnd(t.carbs)} · F ${rnd(t.fat)} g${t.fiber != null ? ` · Ballaststoffe ${rnd(t.fiber)} g` : ''} · ${rnd(t.kcal)} kcal`);
    const goals = MACROS.filter(({ k }) => tg[k].goal != null && t[k] != null).map(({ k, label }) => {
      const v = Math.round(t[k]);
      const { lo, hi } = tg[k];
      const range = lo === hi ? `${lo}` : `${lo}–${hi}`;
      const st = v < lo ? `noch ${lo - v}${hi > lo ? `–${hi - v}` : ''} g` : v <= hi ? 'im Zielbereich' : `${v - hi} g darüber`;
      return `${label} ${v} g (Ziel ${range} g → ${st})`;
    });
    if (goals.length) L.push(`Ziele: ${goals.join(' · ')}`);
    const lastW = Object.values(S.weeks).filter((w) => (w.date || w.week) <= date).sort((x, y) => (x.week < y.week ? 1 : -1))[0];
    if (lastW?.weight && t.protein != null) L.push(`Eiweiß ${fmtNum(t.protein / lastW.weight, 1)} g/kg (bei ${fmtNum(lastW.weight, 1)} kg)`);
  }
  if (meals.length) {
    L.push('Mahlzeiten:');
    for (const m of meals) {
      const what = m.desc?.trim() ? m.desc.replace(/\s+/g, ' ') : m.items?.length ? m.items.map((i) => (i.amount ? `${i.name} (${i.amount})` : i.name)).join(', ') : '';
      const vals = (m.protein != null || m.carbs != null || m.fat != null) ? ` → E ${rnd(m.protein)} · KH ${rnd(m.carbs)} · F ${rnd(m.fat)} g${m.fiber != null ? ` · Ba ${rnd(m.fiber)} g` : ''}${m.kcal != null ? ` · ${rnd(m.kcal)} kcal` : ''}${m.source === 'ki' && m.confidence ? ` (Schätzung, Sicherheit ${m.confidence}${m.rangePct != null ? `, ±${m.rangePct} %` : ''})` : ''}` : '';
      const ph = photoIds.indexOf(m.id);
      L.push(`- ${m.time ? `${m.time} ` : ''}${m.type || 'Mahlzeit'}${what ? `: ${what}` : ''}${vals}${ph >= 0 ? ` [Foto ${ph + 1}]` : m.photoId != null ? ' (Foto nicht angehängt)' : ''}`);
    }
  } else if (!t.has) L.push('nicht erfasst');
  if (d.water != null) L.push(`Getrunken: ${fmtNum(d.water / 1000, 2)} l`);
  const inc = incompleteReasons(S.meals.filter((m) => m.date === date));
  if (inc.length && (meals.length || t.fromDay)) L.push(`Hinweis: Ernährungstag unvollständig (${inc.join(', ')}) – Summen sind zu niedrig.`);
  L.push('');

  if (d.note) { L.push('NOTIZ'); L.push(d.note); L.push(''); }
  L.push('Selbst erfasste Daten. Fehlende Werte = nicht erfasst.');
  return L.join('\n');
}

// =====================================================================
// Für Claude zusammenfassen (2 oder 4 Wochen)
// =====================================================================
export function claudeSummary(weeks) {
  const P = periodData(weeks * 7);
  const L = [];
  L.push(`Hier ist mein Comeback-Tracker der letzten ${weeks} Wochen (${P.from} bis ${P.to}). Bitte bewerte den Verlauf und schlag konkrete Verbesserungen für die nächsten 2 Wochen vor (Training, Steigerung, Erholung, Ernährung). Freigaben für Laufen, Sprünge und Fußball entscheidet meine Physiotherapeutin.`);
  L.push('');
  L.push('PROFIL');
  L.push(S.meta.profile || '');
  L.push('');
  L.push('PHASE');
  L.push(...phaseLines());
  L.push('');
  L.push('LEGENDE: Ampel G/Y/R (? = vorläufig, Morgen-Check fehlt) · S = Knie-Schmerz abends 0–10 · M = Morgen-Check am Folgetag · RP = Ruhepuls · HRV ms · SS = Sleep Score · Schlaf h:mm · St = Stress · BB = Body Battery · Befinden 1–5 (eigene Angabe) · Form = Tagesform 0–100 (aus vorhandenen Werten berechnet) · Essen = Tagessumme Eiweiß/Kohlenhydrate/Fett (geschätzt, nur eingetragene Mahlzeiten). Fehlende Werte = nicht erfasst.');
  L.push('');
  L.push('TAGE');
  for (const date of P.dates) {
    const d = S.days[date];
    if (!d) { L.push(`${date} –${nutritionText(date) ? ` | Essen: ${nutritionText(date)}` : ''}`); continue; }
    const a = ampel(d);
    const f = [];
    f.push(a.color ? A[a.color] + (a.provisional ? '?' : '') : '-');
    const knee = [];
    if (d.pain != null) knee.push(`S${d.pain}${d.painLoc?.length ? ` ${locText(d)}` : ''}`);
    if (d.swelling) knee.push('Schwellung');
    if (d.limp) knee.push('Hinken');
    const al = alarmsOf(d);
    if (al.length) knee.push(`WARNZEICHEN: ${al.map((x) => x.label).join(', ')}`);
    if (d.morning) knee.push(`M: ${morningLabel(d.morning)}`);
    knee.push(...rehaParts(d));
    if (d.kneeNote) knee.push(`Beschwerden: "${d.kneeNote.replace(/\s+/g, ' ')}"`);
    if (knee.length) f.push(knee.join(', '));
    if (d.activities?.length) f.push(d.activities.join(', '));
    const g = [];
    if (d.rhr != null) g.push(`RP${d.rhr}`);
    if (d.hrv != null) g.push(`HRV${d.hrv}`);
    if (d.sleepScore != null) g.push(`SS${d.sleepScore}`);
    if (d.sleepMin != null) g.push(`Schlaf ${Math.floor(d.sleepMin / 60)}:${String(d.sleepMin % 60).padStart(2, '0')}`);
    if (d.stress != null) g.push(`St${d.stress}`);
    if (d.bodyBattery != null) g.push(`BB${d.bodyBattery}`);
    if (d.steps != null) g.push(`${d.steps} Schritte`);
    if (d.activeMin != null) g.push(`AM${d.activeMin}`);
    if (d.vo2max != null) g.push(`VO2 ${fmtNum(d.vo2max, 1)}`);
    if (d.hrvSdnn != null) g.push(`SDNN${d.hrvSdnn}`);
    if (g.length) f.push(g.join(' '));
    if (d.ext?.length) f.push(`Aufgezeichnet: ${d.ext.map(extText).join('; ')}`);
    if (d.mood != null) f.push(`Befinden ${d.mood}/5`);
    const fs = formScore(S.days, date).score;
    if (fs != null) f.push(`Form ${fs}`);
    const nut = nutritionText(date);
    if (nut) f.push(`Essen: ${nut}`);
    if (d.note) f.push(`"${d.note.replace(/\s+/g, ' ')}"`);
    L.push(`${date} ${f.join(' | ')}`);
  }
  L.push('');
  L.push(`TRAININGS (${P.sessions.length})`);
  L.push(...(P.sessions.length ? sessionLines(P.sessions) : ['keine']));
  const pl = physioLines(P.from, P.to);
  if (pl.length) {
    L.push('');
    L.push('PHYSIO-TERMINE & RÜCKMELDUNGEN');
    L.push(...pl);
  }
  L.push('');
  L.push('STEIGERUNGSVORSCHLÄGE');
  L.push(...(P.progs.length ? P.progs.map((p) => `${p.date} ${p.name}: ${p.text} → ${p.status === 'accepted' ? 'übernommen' : 'abgelehnt'}`) : ['keine']));
  L.push('');
  L.push('ERNÄHRUNG (Mahlzeiten, Nährwerte geschätzt)');
  const mealDays = P.dates.filter(hasFood);
  if (!mealDays.length) L.push('nicht erfasst');
  for (const d of mealDays) {
    const t = dayTotals(d);
    const parts = t.fromDay ? [`Tageswerte (E${rnd(t.protein)}/KH${rnd(t.carbs)}/F${rnd(t.fat)})`] : [];
    parts.push(...mealsOf(d).map((m) => {
      const v = m.protein != null ? ` (E${m.protein}/KH${m.carbs ?? '?'}/F${m.fat ?? '?'})` : '';
      return `${m.type || 'Mahlzeit'}${m.desc ? `: ${m.desc.replace(/\s+/g, ' ')}` : m.items?.length ? `: ${m.items.map((i) => i.name).join(', ')}` : ''}${v}`;
    }));
    L.push(`${d} ${parts.join(' · ')}`);
  }
  L.push('');
  L.push('GEWICHT (wöchentlich)');
  L.push(P.weights.length ? P.weights.map((w) => `${w.date || w.week}: ${fmtNum(w.weight, 1)} kg`).join(' · ') : 'nicht erfasst');
  L.push('');
  L.push('KENNZAHLEN');
  const counts = { green: 0, yellow: 0, red: 0 };
  P.dates.forEach((d) => { const c = ampel(S.days[d]).color; if (c) counts[c]++; });
  L.push(`Ampel: ${Object.entries(counts).map(([k, v]) => `${AMPEL_LABEL[k]} ${v}`).join(', ')}, ohne Eintrag ${P.dates.length - counts.green - counts.yellow - counts.red}`);
  const al = avgLine(P.days);
  if (al.length) L.push(`Ø ${al.join(' · ')}`);
  const perWeek = {};
  P.sessions.forEach((s) => { const w = weekStart(s.date); perWeek[w] = (perWeek[w] || 0) + 1; });
  if (P.sessions.length) L.push(`Einheiten pro Woche: ${Object.entries(perWeek).map(([w, n]) => `ab ${w}: ${n}`).join(', ')}`);
  return L.join('\n');
}

// =====================================================================
// Nur Ernährung für Claude (1, 2 oder 4 Wochen)
// =====================================================================
export function nutritionSummary(weeks) {
  const P = periodData(weeks * 7);
  const L = [];
  const r = (v) => (v == null ? '?' : Math.round(v));
  L.push(`Hier ist mein Ernährungs-Tagebuch der letzten ${weeks === 1 ? 'Woche' : `${weeks} Wochen`} (${P.from} bis ${P.to}). Die Nährwerte sind Schätzungen aus Fotos/Beschreibungen. Bitte bewerte meine Ernährung (Eiweiß, Kalorien, Verteilung über den Tag, Lebensmittelauswahl) für Kraft-/Reha-Training und Fußball-Comeback und gib mir konkrete, einfache Verbesserungen für die nächsten 2 Wochen. Fokus: ausreichende Versorgung und Regeneration – kein Kalorien- oder Gewichtsdruck. Unvollständige Tage bitte nicht als „zu wenig gegessen“ werten.`);
  L.push('');
  const lastW = Object.values(S.weeks).sort((a, b) => (a.week < b.week ? 1 : -1))[0];
  const ctx = [];
  if (lastW?.weight != null) ctx.push(`Gewicht ${fmtNum(lastW.weight, 1)} kg (${fmtDate(lastW.date || lastW.week)})`);
  const t = S.meta.nutritionTargets || {};
  const goals = [['Eiweiß', t.protein, ' g'], ['Kohlenhydrate', t.carbs, ' g'], ['Fett', t.fat, ' g'], ['kcal', t.kcal, '']]
    .filter(([, v]) => v != null).map(([k, v, u]) => `${k} ${v}${u}`);
  if (goals.length) ctx.push(`meine Tagesziele: ${goals.join(', ')}`);
  if (ctx.length) { L.push(`KONTEXT: ${ctx.join(' · ')}`); L.push(''); }

  const mealDays = P.dates.filter(hasFood);
  if (!mealDays.length) {
    L.push('Im Zeitraum sind keine Mahlzeiten erfasst.');
    return L.join('\n');
  }
  L.push('LEGENDE: E = Eiweiß, KH = Kohlenhydrate, F = Fett, Ba = Ballaststoffe (g). UNVOLLSTÄNDIG = an diesem Tag fehlen vermutlich Mahlzeiten oder Werte – Summen sind dann zu niedrig. Fehlende Mahlzeiten = nicht erfasst, nicht „nichts gegessen“.');
  L.push('');
  const totals = [];
  for (const d of mealDays) {
    const tot = dayTotals(d);
    if (tot.has) totals.push(tot);
    const note = tot.fromDay ? ' (Tageswerte, als Ganzes eingetragen)' : tot.counted < tot.count ? ` (nur ${tot.counted} von ${tot.count} Mahlzeiten mit Werten)` : '';
    L.push(`${fmtDate(d)} (${d})${tot.has ? ` – Summe: E ${r(tot.protein)} · KH ${r(tot.carbs)} · F ${r(tot.fat)} g${tot.fiber != null ? ` · Ba ${r(tot.fiber)} g` : ''} · ${r(tot.kcal)} kcal${note}` : ''}${S.days[d]?.water != null ? ` · getrunken ${fmtNum(S.days[d].water / 1000, 1)} l` : ''}${incompleteReasons(S.meals.filter((m) => m.date === d)).length ? ' · UNVOLLSTÄNDIG' : ''}`);
    for (const m of mealsOf(d)) {
      const what = m.desc?.trim() ? m.desc.replace(/\s+/g, ' ') : '';
      const items = m.items?.length ? m.items.map((i) => (i.amount ? `${i.name} (${i.amount})` : i.name)).join(', ') : '';
      const desc = [what, items && items !== what ? items : ''].filter(Boolean).join(' – ') || (m.photoId != null ? 'nur Foto' : '');
      const vals = (m.protein != null || m.carbs != null || m.fat != null)
        ? ` → E ${r(m.protein)} · KH ${r(m.carbs)} · F ${r(m.fat)} g${m.kcal != null ? ` · ${r(m.kcal)} kcal` : ''}`
        : ' → keine Werte';
      L.push(`  ${m.time ? `${m.time} ` : ''}${m.type || 'Mahlzeit'}: ${desc}${vals}`);
    }
  }
  L.push('');
  if (totals.length) {
    // nur Tage mitzählen, an denen der jeweilige Wert erfasst ist (leere Felder zählen nicht als 0)
    const av = (k) => { const v = totals.map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    let line = `DURCHSCHNITT (${totals.length} ${totals.length === 1 ? 'Tag' : 'Tage'} mit Werten): E ${r(av('protein'))} · KH ${r(av('carbs'))} · F ${r(av('fat'))} g${av('fiber') != null ? ` · Ba ${r(av('fiber'))} g` : ''} · ${r(av('kcal'))} kcal`;
    if (lastW?.weight && av('protein') != null) line += ` · Eiweiß ${fmtNum(av('protein') / lastW.weight, 1)} g/kg`;
    L.push(line);
  }
  L.push(`Erfasst an ${mealDays.length} von ${P.dates.length} Tagen, davon ${mealDays.filter((d) => incompleteReasons(S.meals.filter((m) => m.date === d)).length).length} unvollständig (Mahlzeiten ohne Werte oder < 2 Hauptmahlzeiten).`);
  const w = P.dates.map((d) => S.days[d]?.water).filter((x) => x != null);
  if (w.length) L.push(`Getrunken: Ø ${fmtNum(avg(w) / 1000, 1)} l an ${w.length} Tagen mit Eintrag.`);
  return L.join('\n');
}

// =====================================================================
// JSON-Backup
// =====================================================================
export async function exportJson(withPhotos = true) {
  const photos = withPhotos
    ? await Promise.all((await getPhotos()).map(async (p) => ({ id: p.id, date: p.date, added: p.added, ...(p.kind ? { kind: p.kind } : {}), dataUrl: await blobToDataUrl(p.blob) })))
    : [];
  const data = {
    app: 'comeback-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    days: Object.values(S.days),
    sessions: S.sessions,
    templates: S.templates,
    weeks: Object.values(S.weeks),
    progressions: S.progressions,
    meals: S.meals,
    physio: S.physio,
    // API-Schlüssel kommt nie ins Backup
    meta: Object.fromEntries(Object.entries(S.meta).filter(([k]) => !['lastBackup', 'aiKey'].includes(k))),
    photos,
  };
  await setMeta('lastBackup', isoDate());
  return JSON.stringify(data, null, 1);
}

export async function importJson(text) {
  const data = JSON.parse(text);
  if (data.app !== 'comeback-tracker') throw new Error('Das ist keine Sicherung dieser App.');
  const photos = [];
  for (const p of data.photos || []) {
    photos.push({ id: p.id, date: p.date, added: p.added, ...(p.kind ? { kind: p.kind } : {}), blob: await dataUrlToBlob(p.dataUrl) });
  }
  const keep = { aiKey: S.meta.aiKey, aiEnabled: S.meta.aiEnabled };
  await replaceAll({ ...data, photos });
  for (const [k, v] of Object.entries(keep)) if (v != null) await setMeta(k, v);
  if (data.exportedAt) await setMeta('lastBackup', isoDate(new Date(data.exportedAt)));
}

// =====================================================================
// CSV-Export (Semikolon, Dezimalkomma – öffnet sauber in Excel/Numbers auf Deutsch)
// =====================================================================
function csv(rows) {
  const cell = (v) => {
    if (v == null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${rows.map((r) => r.map(cell).join(';')).join('\r\n')}`;
}

/** Aufgezeichnete (importierte) Aktivität als kurzer Text */
export function extText(a) {
  const p = [a.type];
  if (a.min != null) p.push(`${a.min} min`);
  if (a.km != null) p.push(`${fmtNum(a.km, 1)} km`);
  if (a.avgHr != null) p.push(`Ø ${a.avgHr} bpm`);
  return `${p.join(' ')} (${({ apple: 'Apple Health', garmin: 'Garmin' })[a.src] || a.src})`;
}

export function csvDays() {
  const rows = [['Datum', 'Ampel', 'vorläufig', 'Knie-Schmerz', 'Ort', 'Schwellung', 'Hinken', 'Warnzeichen', 'Morgen-Check (Folgetag)', 'Aktivitäten', 'Ruhepuls', 'HRV', 'Sleep Score', 'Schlaf (min)', 'Stress', 'Body Battery', 'Schritte', 'Befinden (1–5)', 'Tagesform (0–100)', 'Notiz',
    'Schmerz bei', 'Beweglichkeit', 'Belastbarkeit (1–5)', 'Beugung (°)', 'Streckdefizit (°)', 'Knieumfang (cm)', 'Beschwerden', 'Getrunken (ml)', 'VO2max', 'Aktive Minuten', 'HRV SDNN Apple (ms)', 'Importiert (Feld:Quelle)', 'Aufgezeichnete Aktivitäten']];
  for (const d of Object.values(S.days).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const a = ampel(d);
    const yn = (v) => (v === true ? 'ja' : v === false ? 'nein' : null);
    rows.push([d.date, a.color ? AMPEL_LABEL[a.color] : null, a.color ? (a.provisional ? 'ja' : 'nein') : null, d.pain, locText(d) || null,
      yn(d.swelling), yn(d.limp), alarmsOf(d).map((x) => x.label).join(', ') || null, d.morning ? morningLabel(d.morning) : null,
      (d.activities || []).join(', ') || null, d.rhr, d.hrv, d.sleepScore, d.sleepMin, d.stress, d.bodyBattery, d.steps, d.mood, formScore(S.days, d.date).score, d.note,
      (d.painWhen || []).join(', ') || null, d.mobility ? mobilityLabel(d.mobility) : null, d.loadCap, d.romFlex, d.romExt, d.girth, d.kneeNote, d.water,
      d.vo2max, d.activeMin, d.hrvSdnn, Object.entries(d.src || {}).map(([k, s]) => `${k}:${s}`).join(', ') || null, (d.ext || []).map(extText).join('; ') || null]);
  }
  return csv(rows);
}

export function csvTraining() {
  const rows = [['Datum', 'Einheit', 'Übung', 'Satz', 'kg', 'Wdh.', 'Sek.', 'Knie-Schmerz', 'Dauer (min)', 'Art', 'Intervalle', 'Ø Puls', 'Notiz', 'Volumen Satz (kg)']];
  for (const s of sessionsDesc().reverse()) {
    if (s.kind === 'cardio') {
      const c = s.cardio || {};
      rows.push([s.date, s.name, null, null, null, null, null, c.pain, c.minutes, c.mode, c.intervals, c.avgHr, s.note]);
      continue;
    }
    for (const e of s.exercises) {
      e.sets.forEach((x, i) => rows.push([s.date, s.name, e.name, i + 1, x.weight, x.reps, x.secs, x.pain, s.duration, null, null, null, i === 0 ? s.note : null, setVolume(x)]));
    }
  }
  return csv(rows);
}

export function csvPhysio() {
  const rows = [['Datum', 'Uhrzeit', 'Art', 'Gemacht / getestet', 'Rückmeldung', 'Übungen', 'Einschränkungen', 'Freigabe laut Physio', 'Nächster Termin']];
  for (const p of [...S.physio].sort((a, b) => (`${a.date}${a.time || ''}` < `${b.date}${b.time || ''}` ? -1 : 1))) {
    rows.push([p.date, p.time || null, p.type, p.content, p.feedback, p.exercises, p.restrictions, p.clearance,
      p.nextDate ? `${p.nextDate}${p.nextTime ? ` ${p.nextTime}` : ''}` : null]);
  }
  return csv(rows);
}

export function csvNutrition() {
  const rows = [['Datum', 'Uhrzeit', 'Mahlzeit', 'Beschreibung', 'Lebensmittel (Schätzung)', 'Eiweiß (g)', 'Kohlenhydrate (g)', 'Fett (g)', 'kcal', 'Quelle', 'Sicherheit', 'Ballaststoffe (g)', 'Unsicherheit kcal (±%)']];
  const src = { ki: 'Claude', 'ki-korrigiert': 'Claude, korrigiert', manuell: 'manuell', favorit: 'Favorit', claude: 'Claude (Tageswerte)' };
  for (const m of [...S.meals].sort((a, b) => (`${a.date}${a.time || ''}` < `${b.date}${b.time || ''}` ? -1 : 1))) {
    rows.push([m.date, m.time || null, m.type, m.desc || null, (m.items || []).map((i) => `${i.name} (${i.amount})`).join(', ') || null,
      m.protein, m.carbs, m.fat, m.kcal, src[m.source] || null, m.confidence || null, m.fiber, m.rangePct]);
  }
  return csv(rows);
}

export function csvWeights() {
  const rows = [['Woche ab', 'gemessen am', 'Gewicht (kg)']];
  for (const w of Object.values(S.weeks).sort((a, b) => (a.week < b.week ? -1 : 1))) rows.push([w.week, w.date, w.weight]);
  return csv(rows);
}

// =====================================================================
// Garmin-Connect-CSV-Import (experimentell)
// Erkennt Spalten anhand der Überschrift (deutsch/englisch). Füllt nur leere Felder, überschreibt nichts.
// =====================================================================
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0];
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const COLS = {
  date: /^(datum|date|tag|day|kalenderdatum|calendar date)$|datum|date/i,
  rhr: /ruhepuls|ruheherzfrequenz|resting heart|resting hr|^rhr/i,
  hrv: /hrv/i,
  sleepScore: /sleep score|schlafwert|schlaf-?score|schlafindex|^score$|^punkte(stand)?$|qualität|quality/i,
  sleepMin: /schlafdauer|sleep duration|^dauer$|^duration$|total sleep|gesamtschlaf/i,
  stress: /stress/i,
  bodyBattery: /body ?battery/i,
  steps: /^(schritte|steps|total steps|schritte gesamt)$/i,
  vo2max: /vo2|vo₂/i,
  activeMin: /aktive minuten|active minutes|intensit(ät|y) ?min|trainingsminuten|exercise min/i,
};

function parseDateFlexible(s) {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; // US-Format
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : isoDate(new Date(t));
}

function parseNumber(s) {
  const m = String(s).replace(/\./g, (x, i, str) => (/,\d/.test(str) ? '' : x)).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** "7h 12min", "7:12", "7 Std. 12 Min.", "432" (min), "7,2" (h) → Minuten */
function parseDuration(s) {
  s = String(s).trim();
  if (!s || s === '--') return null;
  let m = s.match(/(\d+)\s*(h|std)[^\d]*(\d+)?/i);
  if (m) return Number(m[1]) * 60 + Number(m[3] || 0);
  m = s.match(/^(\d{1,2}):(\d{2})(:\d{2})?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = parseNumber(s);
  if (n == null) return null;
  return n <= 24 ? Math.round(n * 60) : Math.round(n);
}

export function garminPreview(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('Keine Datenzeilen gefunden.');
  const head = rows[0].map((h) => h.trim());
  const map = {};
  for (const [key, re] of Object.entries(COLS)) {
    const idx = head.findIndex((h, i) => re.test(h) && !Object.values(map).includes(i));
    if (idx >= 0) map[key] = idx;
  }
  if (map.date == null) {
    const idx = rows[1].findIndex((c) => parseDateFlexible(c));
    if (idx >= 0) map.date = idx;
  }
  if (map.date == null) throw new Error('Keine Datumsspalte erkannt.');
  const records = [];
  for (const r of rows.slice(1)) {
    const date = parseDateFlexible(r[map.date] || '');
    if (!date) continue;
    const rec = { date };
    for (const key of Object.keys(COLS)) {
      if (key === 'date' || map[key] == null) continue;
      const raw = r[map[key]];
      if (raw == null || raw.trim() === '' || raw.trim() === '--') continue;
      // Schritte sind ganze Zahlen: Tausenderpunkte/-kommas ("8.432", "8,432") entfernen
      const v = key === 'sleepMin' ? parseDuration(raw) : key === 'steps' ? parseNumber(raw.replace(/[.,\s]/g, '')) : parseNumber(raw);
      if (v != null) rec[key] = key === 'sleepMin' ? v : key === 'vo2max' ? Math.round(v * 10) / 10 : Math.round(v);
    }
    if (Object.keys(rec).length > 1) records.push(rec);
  }
  return { columns: Object.fromEntries(Object.entries(map).map(([k, i]) => [k, head[i]])), records };
}

export async function garminApply(records) {
  let filled = 0;
  for (const rec of records) {
    const day = structuredClone(S.days[rec.date] || { date: rec.date });
    let changed = false;
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'date' || day[k] != null) continue;
      day[k] = v;
      changed = true;
      filled++;
    }
    if (changed) await saveDay(day);
  }
  return filled;
}
