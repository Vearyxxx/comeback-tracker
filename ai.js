// Nährwert-Schätzung einer Mahlzeit über die Claude API (optional, nur mit eigenem API-Schlüssel).
// Es werden NUR das Foto und die Beschreibung der Mahlzeit gesendet – keine anderen Daten aus der App.
// Direkter fetch statt SDK, weil die App ohne Build-Schritt und ohne externe Abhängigkeiten läuft.

import { blobToDataUrl } from './utils.js';

export const AI_MODEL = 'claude-opus-5-5';
const API_URL = 'https://api.anthropic.com/v1/messages';

const NUM = { type: 'number' };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'kcal', 'confidence', 'range_pct', 'note'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'amount', 'grams', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'kcal'],
        properties: {
          name: { type: 'string' }, amount: { type: 'string' }, grams: NUM, protein_g: NUM, carbs_g: NUM, fat_g: NUM, fiber_g: NUM, kcal: NUM,
        },
      },
    },
    protein_g: NUM,
    carbs_g: NUM,
    fat_g: NUM,
    fiber_g: NUM,
    kcal: NUM,
    confidence: { type: 'string', enum: ['niedrig', 'mittel', 'hoch'] },
    range_pct: { type: 'integer' },
    note: { type: 'string' },
  },
};

const SYSTEM = `Du schätzt die Nährwerte einer Mahlzeit für ein Ernährungstagebuch.
Vorgehen:
1. Erkenne die einzelnen Lebensmittel auf dem Foto (bzw. aus der Beschreibung).
2. Schätze die Portionsgröße in Gramm oder Stück. Nutze Teller (ca. 26 cm), Besteck, Hände oder Verpackungen als Größenvergleich.
3. Berechne pro Lebensmittel Eiweiß, Kohlenhydrate, Fett und Ballaststoffe in Gramm sowie kcal mit üblichen Nährwerttabellen. Denk an verstecktes Fett (Öl, Butter, Soßen, Käse).
4. Die Summen müssen der Summe der Einzelposten entsprechen. "grams" = geschätzte Menge in Gramm (bei Getränken ml)
5. "range_pct": wie weit die Gesamt-kcal realistisch danebenliegen können, in Prozent (z. B. 15 bei klar erkennbaren, abgewogenen Portionen, 40 bei unklaren Soßen oder verdeckten Zutaten).
Angaben in der Beschreibung des Nutzers (Mengen, Zutaten, Zubereitung) haben Vorrang vor deiner Bildschätzung.
Ist kein Essen erkennbar, gib eine leere Liste, alle Werte 0, Sicherheit "niedrig" und erkläre es in "note".
"note": ein kurzer deutscher Satz zu den größten Unsicherheiten (z. B. Portionsgröße, Soße). Keine Ernährungsratschläge.
Alle Texte auf Deutsch.`;

/**
 * @param {{blob?: Blob, desc?: string, type?: string}} meal
 * @param {string} apiKey
 * @returns {Promise<{items:any[], protein:number, carbs:number, fat:number, fiber:number, kcal:number, confidence:string, rangePct:number|null, note:string, model:string}>}
 */
export async function estimateMeal(meal, apiKey) {
  if (!apiKey) throw new Error('Kein API-Schlüssel hinterlegt.');
  if (!meal.blob && !meal.desc) throw new Error('Foto oder Beschreibung nötig.');

  const content = [];
  if (meal.blob) {
    const dataUrl = await blobToDataUrl(meal.blob);
    const [head, data] = dataUrl.split(',');
    const mediaType = head.match(/data:(.*?);/)?.[1] || 'image/jpeg';
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data } });
  }
  content.push({
    type: 'text',
    text: `Mahlzeit: ${meal.type || 'unbekannt'}.${meal.desc ? `\nBeschreibung vom Nutzer: ${meal.desc}` : '\nKeine Beschreibung.'}\nSchätze die Nährwerte.`,
  });

  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: 8000,
        system: SYSTEM,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        fallbacks: 'default', // springt bei einer Ablehnung durch Sicherheitsfilter automatisch auf ein anderes Modell
        messages: [{ role: 'user', content }],
      }),
    });
  } catch {
    throw new Error('Keine Verbindung. Die Schätzung braucht Internet.');
  }

  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error?.message || ''; } catch { /* leer */ }
    if (res.status === 401) throw new Error('API-Schlüssel ungültig.');
    if (res.status === 402 || /credit|billing/i.test(msg)) throw new Error('Kein Guthaben auf dem API-Konto.');
    if (res.status === 429) throw new Error('Zu viele Anfragen – kurz warten und neu schätzen.');
    if (res.status === 529 || res.status >= 500) throw new Error('Claude ist gerade überlastet – später neu schätzen.');
    throw new Error(`Fehler ${res.status}${msg ? `: ${msg}` : ''}`);
  }

  const data = await res.json();
  if (data.stop_reason === 'refusal') throw new Error('Die Anfrage wurde abgelehnt. Bitte Werte manuell eintragen.');
  if (data.stop_reason === 'max_tokens') throw new Error('Antwort unvollständig – bitte neu schätzen.');
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let out;
  try { out = JSON.parse(text); } catch { throw new Error('Antwort nicht lesbar – bitte neu schätzen.'); }

  // Summen aus den Einzelposten bilden, damit alles zusammenpasst
  const items = (out.items || []).map((i) => ({
    name: i.name, amount: i.amount, grams: round(i.grams) || null, protein: round(i.protein_g), carbs: round(i.carbs_g), fat: round(i.fat_g), fiber: round(i.fiber_g), kcal: round(i.kcal),
  }));
  const sum = (k, fallback) => (items.length ? items.reduce((n, i) => n + i[k], 0) : round(fallback));
  return {
    items,
    protein: sum('protein', out.protein_g),
    carbs: sum('carbs', out.carbs_g),
    fat: sum('fat', out.fat_g),
    fiber: sum('fiber', out.fiber_g),
    kcal: sum('kcal', out.kcal),
    confidence: out.confidence,
    rangePct: Number.isFinite(out.range_pct) ? Math.min(100, Math.max(0, out.range_pct)) : null,
    note: out.note,
    model: data.model || AI_MODEL,
  };
}

const round = (v) => Math.max(0, Math.round(Number(v) || 0));
