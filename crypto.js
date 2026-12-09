// Verschlüsselung für den Datentresor – ausschließlich Web Crypto API (keine eigene Kryptografie).
//
// Schlüssel-Hierarchie:
//   Datenschlüssel (DEK, AES-256-GCM, zufällig) verschlüsselt jeden Datensatz.
//   Der DEK wird zweifach verpackt („wrapKey“, AES-GCM):
//     - mit einem Schlüssel aus dem Passwort (PBKDF2-SHA256, 600 000 Runden, 16 Byte Zufallssalz)
//     - mit einem Schlüssel aus dem Wiederherstellungscode (128 Bit Zufall)
//   Passwort, Code und abgeleitete Schlüssel werden nie gespeichert. Im Speicher liegt nur der
//   entpackte DEK als nicht exportierbarer CryptoKey.
// Jeder Datensatz bekommt einen eigenen zufälligen 96-Bit-IV; der Name des Speicherbereichs ist als
// „additional data“ gebunden, damit verschlüsselte Datensätze nicht zwischen Bereichen vertauscht werden können.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_ITER = 600000;     // OWASP-Empfehlung 2023 für PBKDF2-HMAC-SHA256
export const CODE_ITER = 100000;    // Wiederherstellungscode hat selbst 128 Bit Zufall
const MIN_ITER = 100000;
const MAX_ITER = 5000000;           // Schutz vor manipulierten Kopfdaten (sonst hängt die App)

export const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Passwort/Code → Schlüssel zum Verpacken (nicht exportierbar) */
export async function deriveKek(secret, salt, iterations) {
  if (!Number.isInteger(iterations) || iterations < MIN_ITER || iterations > MAX_ITER) throw new Error('Ungültige Schlüssel-Parameter.');
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

/** Neuer Datenschlüssel – nur kurz exportierbar, um ihn verpacken zu können */
export const newDek = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

export async function wrapDek(dek, kek) {
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv }));
  return { iv: toB64(iv), ct: toB64(ct) };
}

/** Verpackten DEK öffnen. extractable nur beim Passwortwechsel / neuen Code (danach sofort verworfen). */
export async function unwrapDek(w, kek, extractable = false) {
  return crypto.subtle.unwrapKey('raw', fromB64(w.ct), kek, { name: 'AES-GCM', iv: fromB64(w.iv) }, { name: 'AES-GCM' }, extractable, ['encrypt', 'decrypt']);
}

// ---------- Wiederherstellungscode ----------
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne 0/O, 1/I – gut abzuschreiben
/** 128 Bit Zufall → 26 Zeichen in Gruppen, z. B. „K7QH-2MXP-…“ */
export function newRecoveryCode() {
  const bytes = rand(17); // 136 Bit, davon 26 × 5 = 130 Bit genutzt
  let bits = 0; let acc = 0; let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5 && out.length < 26) { bits -= 5; out += ALPHA[(acc >> bits) & 31]; }
  }
  return out.match(/.{1,4}/g).join('-');
}
/** Eingabe normalisieren: Leerzeichen/Bindestriche weg, Großbuchstaben, 0→O-Verwechslung entschärfen */
export const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/0/g, 'O').replace(/1/g, 'I');

// ---------- Datensätze ----------
/**
 * Datensatz verschlüsseln. Blobs (Fotos) werden einzeln mitverschlüsselt.
 * Ergebnis: { iv, ct, b: [{ iv, ct, t }] } – alles ArrayBuffer/Uint8Array (IndexedDB speichert das direkt).
 */
export async function seal(dek, store, value) {
  const blobs = [];
  const json = JSON.stringify(value, (k, v) => (v instanceof Blob ? { __blob: blobs.push(v) - 1, t: v.type } : v));
  const ad = enc.encode(`comeback:${store}`);
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad }, dek, enc.encode(json));
  const b = [];
  for (const blob of blobs) {
    const biv = rand(12);
    b.push({ iv: biv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: biv, additionalData: ad }, dek, await blob.arrayBuffer()), t: blob.type });
  }
  return { iv, ct, b };
}

/** Gegenstück zu seal. Wirft bei falschem Schlüssel oder veränderten Daten (GCM-Prüfung). */
export async function open(dek, store, box) {
  const ad = enc.encode(`comeback:${store}`);
  const parts = [];
  for (const x of box.b || []) parts.push(new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.iv, additionalData: ad }, dek, x.ct)], { type: x.t || '' }));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv, additionalData: ad }, dek, box.ct);
  return JSON.parse(dec.decode(pt), (k, v) => (v && typeof v === 'object' && Number.isInteger(v.__blob) && Object.keys(v).length === 2 ? parts[v.__blob] : v));
}
