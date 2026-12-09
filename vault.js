// Datentresor: optionale Verschlüsselung aller persönlichen Daten auf dem Gerät + automatische Sperre.
// Kryptografie in crypto.js (Web Crypto API), Ver-/Entschlüsselung der Datensätze in db.js.
//
// Ablauf
//  - Einschalten: Passwort wählen → Wiederherstellungscode wird einmal angezeigt → alle Daten werden in
//    EINEM Schritt verschlüsselt neu geschrieben (scheitert etwas, bleibt alles wie vorher).
//  - Öffnen der App: Sperrbildschirm; entsperren mit Passwort oder Wiederherstellungscode.
//  - Sperre: nach X Minuten ohne Bedienung und nach X Minuten im Hintergrund → Seite wird neu geladen,
//    damit nichts Entschlüsseltes im Speicher bleibt.
//  - Ausschalten: mit Passwort; alle Daten werden in einem Schritt wieder unverschlüsselt geschrieben.

import * as db from './db.js';
import {
  KDF_ITER, CODE_ITER, rand, toB64, fromB64, deriveKek, newDek, wrapDek, unwrapDek, newRecoveryCode, normCode,
} from './crypto.js';

export const LOCK_CHOICES = [1, 5, 15, 30]; // Minuten
export const DEFAULT_LOCK = 5;

export async function status() {
  const h = await db.vaultHeader();
  return { enabled: !!h, unlocked: db.isUnlocked(), lockMin: h?.lockMin ?? DEFAULT_LOCK, createdAt: h?.createdAt || null };
}

async function wrapBoth(dek, password, code, base = {}) {
  const pwSalt = rand(16);
  const rcSalt = rand(16);
  return {
    ...base,
    id: 'main',
    v: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITER, salt: toB64(pwSalt) },
    wrapPw: await wrapDek(dek, await deriveKek(password, pwSalt, KDF_ITER)),
    rc: { iterations: CODE_ITER, salt: toB64(rcSalt), wrap: await wrapDek(dek, await deriveKek(normCode(code), rcSalt, CODE_ITER)) },
  };
}

/** Datenschlüssel mit Passwort öffnen (null = falsch). extractable nur für Passwortwechsel. */
async function dekFromPassword(h, password, extractable = false) {
  try {
    return await unwrapDek(h.wrapPw, await deriveKek(password, fromB64(h.kdf.salt), h.kdf.iterations), extractable);
  } catch { return null; }
}
async function dekFromCode(h, code, extractable = false) {
  try {
    return await unwrapDek(h.rc.wrap, await deriveKek(normCode(code), fromB64(h.rc.salt), h.rc.iterations), extractable);
  } catch { return null; }
}
/** Nicht exportierbare Kopie für den laufenden Betrieb */
async function workingCopy(extractableDek) {
  const raw = await crypto.subtle.exportKey('raw', extractableDek);
  const k = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  new Uint8Array(raw).fill(0);
  return k;
}

/**
 * Tresor einschalten. Gibt den Wiederherstellungscode zurück (nur jetzt sichtbar!).
 * code kann vorgegeben werden (die Oberfläche zeigt ihn vor dem Verschlüsseln an).
 */
export async function enable(password, code = newRecoveryCode(), lockMin = DEFAULT_LOCK) {
  if (await db.vaultHeader()) throw new Error('Der Datentresor ist bereits eingeschaltet.');
  if (typeof password !== 'string' || password.length < 8) throw new Error('Das Passwort braucht mindestens 8 Zeichen.');
  const dek = await newDek();
  const header = await wrapBoth(dek, password, code, { createdAt: new Date().toISOString(), lockMin });
  await db.rewriteAll(header, await workingCopy(dek));
  return code;
}

/** Entsperren mit Passwort oder Code. true = entsperrt */
export async function unlock(secret, { withCode = false } = {}) {
  const h = await db.vaultHeader();
  if (!h) return true;
  const dek = withCode ? await dekFromCode(h, secret) : await dekFromPassword(h, secret);
  if (!dek) return false;
  db.setDataKey(dek);
  try {
    await db.get('meta', 'phases'); // Probe: lassen sich die Daten wirklich lesen?
  } catch {
    db.setDataKey(null);
    return false;
  }
  return true;
}

/** Sperren: Schlüssel vergessen und neu laden (entfernt alle entschlüsselten Daten aus dem Speicher) */
export function lockNow() {
  db.setDataKey(null);
  location.reload();
}

/** Passwort ändern (aktuelles Passwort oder Code nötig). Daten werden nicht neu verschlüsselt, nur der Schlüssel neu verpackt. */
export async function changePassword(current, next, { withCode = false } = {}) {
  const h = await db.vaultHeader();
  if (!h) throw new Error('Der Datentresor ist aus.');
  if (typeof next !== 'string' || next.length < 8) throw new Error('Das neue Passwort braucht mindestens 8 Zeichen.');
  const dek = withCode ? await dekFromCode(h, current, true) : await dekFromPassword(h, current, true);
  if (!dek) throw new Error(withCode ? 'Wiederherstellungscode falsch.' : 'Aktuelles Passwort falsch.');
  const pwSalt = rand(16);
  await db.putVaultHeader({
    ...h,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITER, salt: toB64(pwSalt) },
    wrapPw: await wrapDek(dek, await deriveKek(next, pwSalt, KDF_ITER)),
  });
}

/** Neuen Wiederherstellungscode erzeugen (alter wird ungültig). Gibt den neuen Code zurück. */
export async function newCode(password) {
  const h = await db.vaultHeader();
  if (!h) throw new Error('Der Datentresor ist aus.');
  const dek = await dekFromPassword(h, password, true);
  if (!dek) throw new Error('Passwort falsch.');
  const code = newRecoveryCode();
  const rcSalt = rand(16);
  await db.putVaultHeader({ ...h, rc: { iterations: CODE_ITER, salt: toB64(rcSalt), wrap: await wrapDek(dek, await deriveKek(normCode(code), rcSalt, CODE_ITER)) } });
  return code;
}

/** Tresor ausschalten: alle Daten in einem Schritt wieder unverschlüsselt speichern. */
export async function disable(password) {
  const h = await db.vaultHeader();
  if (!h) return;
  if (!await dekFromPassword(h, password)) throw new Error('Passwort falsch.');
  await db.rewriteAll(null, null);
}

export async function setLockMinutes(min) {
  const h = await db.vaultHeader();
  if (!h || !LOCK_CHOICES.includes(min)) return;
  await db.putVaultHeader({ ...h, lockMin: min });
}

// ---------- Automatische Sperre & Sichtschutz ----------
let timer = null;
let hiddenAt = null;

/**
 * Sichtschutz beim Wechsel in den Hintergrund (iOS macht dabei einen Schnappschuss für den App-Umschalter)
 * und bei aktivem Tresor: Sperre nach Inaktivität bzw. nach Zeit im Hintergrund.
 */
export async function watch() {
  const st = await status();
  const ms = st.lockMin * 60000;
  const cover = (on) => document.documentElement.classList.toggle('privacy', on);
  const arm = () => {
    if (!st.enabled) return;
    clearTimeout(timer);
    timer = setTimeout(lockNow, ms);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cover(true); hiddenAt = Date.now(); clearTimeout(timer); return; }
    if (st.enabled && hiddenAt && Date.now() - hiddenAt >= ms) { lockNow(); return; }
    cover(false);
    arm();
  });
  window.addEventListener('pagehide', () => cover(true));
  window.addEventListener('pageshow', () => { if (!document.hidden) cover(false); });
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) window.addEventListener(ev, arm, { passive: true, capture: true });
  arm();
}
