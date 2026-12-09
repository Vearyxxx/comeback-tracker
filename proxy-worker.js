// Comeback-Tracker – optionaler Proxy für die Nährwert-Schätzung (Cloudflare Worker).
// Wird NICHT von der App geladen und läuft nicht auf GitHub Pages. Diese Datei kopierst du einmal
// in einen eigenen Cloudflare Worker (Anleitung: README.md → „Sicherheit des API-Schlüssels“).
//
// Zweck: Der echte Anthropic-API-Schlüssel liegt nur hier als Secret – nicht auf dem Handy.
// Die App kennt nur die Worker-Adresse und ein eigenes App-Token, das du jederzeit austauschen kannst.
//
// Einstellungen im Worker (Settings → Variables and Secrets):
//   ANTHROPIC_API_KEY  (Secret)    dein API-Schlüssel sk-ant-…
//   APP_TOKEN          (Secret)    langes Zufallswort, das du auch in der App einträgst
//   ALLOWED_ORIGIN     (Variable)  https://vearyxxx.github.io   (ohne Pfad, ohne / am Ende)
//
// Schutz:
//   - nur POST, nur von ALLOWED_ORIGIN (Browser-Schutz), nur mit gültigem App-Token
//   - Anfrage höchstens 6 MB, nur die Felder der Nährwert-Schätzung werden weitergegeben
//   - Modell und max_tokens sind hier fest – der Proxy taugt nicht als allgemeiner Claude-Zugang
//   - es wird nichts gespeichert oder protokolliert

const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 8000;
const MAX_BYTES = 6_000_000;

export default {
  async fetch(request, env) {
    const allowed = env.ALLOWED_ORIGIN || '';
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, x-app-token',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (status, message) => new Response(JSON.stringify({ error: { message } }), { status, headers: { ...cors, 'content-type': 'application/json' } });

    if (!allowed || origin !== allowed) return reply(403, 'Herkunft nicht erlaubt.');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return reply(405, 'Nur POST.');
    if (!env.APP_TOKEN || !env.ANTHROPIC_API_KEY) return reply(500, 'Proxy nicht fertig eingerichtet.');
    if (!sameText(request.headers.get('x-app-token') || '', env.APP_TOKEN)) return reply(401, 'App-Token ungültig.');

    const raw = await request.arrayBuffer();
    if (raw.byteLength > MAX_BYTES) return reply(413, 'Anfrage zu groß.');
    let body;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return reply(400, 'Ungültige Anfrage.'); }
    if (!Array.isArray(body.messages) || body.messages.length !== 1 || body.messages[0].role !== 'user') return reply(400, 'Unerwartete Anfrage.');

    // Nur die Felder der Nährwert-Schätzung – Modell und Grenzen bestimmt der Proxy
    const forward = {
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: typeof body.system === 'string' ? body.system : undefined,
      messages: body.messages,
      output_config: body.output_config,
      fallbacks: body.fallbacks === 'default' ? 'default' : undefined,
    };

    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify(forward),
    });
    return new Response(res.body, { status: res.status, headers: { ...cors, 'content-type': 'application/json' } });
  },
};

/** Vergleich in konstanter Zeit (verrät nicht, wie viele Zeichen stimmen) */
function sameText(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
