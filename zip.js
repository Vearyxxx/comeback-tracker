// Minimaler ZIP-Leser für Export-Dateien (Apple Health „export.zip“, Garmin-Datenexport).
// Liest nur das Inhaltsverzeichnis und entpackt einzelne Dateien als Stream – auch große Archive
// (Hunderte MB) werden nicht komplett in den Speicher geladen. Entpacken über DecompressionStream
// (Safari ab iOS 16.4, Chrome, Firefox). Alles passiert lokal auf dem Gerät.

const u32 = (dv, o) => dv.getUint32(o, true);
const u16 = (dv, o) => dv.getUint16(o, true);
const u64 = (dv, o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32;

async function readBytes(file, start, end) {
  return new DataView(await file.slice(start, end).arrayBuffer());
}

/** Ist die Datei ein ZIP-Archiv? (Signatur „PK\x03\x04“) */
export async function isZip(file) {
  if (file.size < 4) return false;
  const dv = await readBytes(file, 0, 4);
  return u32(dv, 0) === 0x04034b50;
}

/** Inhaltsverzeichnis lesen → [{ name, method, compSize, size, offset }] */
export async function listZip(file) {
  const tailLen = Math.min(file.size, 65557);
  const tail = await readBytes(file, file.size - tailLen, file.size);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Kein gültiges ZIP-Archiv (Inhaltsverzeichnis fehlt).');
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOffset = u32(tail, eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff || cdSize === 0xffffffff) {
    // ZIP64: Locator steht 20 Byte vor dem EOCD
    const loc = eocd - 20;
    if (loc < 0 || u32(tail, loc) !== 0x07064b50) throw new Error('ZIP64-Archiv ohne Locator.');
    const z64Off = u64(tail, loc + 8);
    const z = await readBytes(file, z64Off, z64Off + 56);
    if (u32(z, 0) !== 0x06064b50) throw new Error('ZIP64-Verzeichnis nicht gefunden.');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOffset = u64(z, 48);
  }
  const cd = await readBytes(file, cdOffset, cdOffset + cdSize);
  const dec = new TextDecoder();
  const out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const method = u16(cd, p + 10);
    let compSize = u32(cd, p + 20);
    let size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    let offset = u32(cd, p + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    // ZIP64-Zusatzfeld (ID 0x0001): enthält nur die Werte, die im Kopf 0xFFFFFFFF sind
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = u16(cd, e);
      const len = u16(cd, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(cd, q); q += 8; }
        if (compSize === 0xffffffff) { compSize = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, q); q += 8; }
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) out.push({ name, method, compSize, size, offset });
    p = eEnd + commentLen;
  }
  return out;
}

/** Eine Datei aus dem Archiv als Byte-Stream */
export async function entryStream(file, entry) {
  const h = await readBytes(file, entry.offset, entry.offset + 30);
  if (u32(h, 0) !== 0x04034b50) throw new Error(`Defekter Eintrag: ${entry.name}`);
  const start = entry.offset + 30 + u16(h, 26) + u16(h, 28);
  const raw = file.slice(start, start + entry.compSize).stream();
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann ZIP-Dateien nicht entpacken. Bitte die Datei vorher in der Dateien-App entpacken.');
    return raw.pipeThrough(new DecompressionStream('deflate-raw'));
  }
  throw new Error(`Komprimierung ${entry.method} wird nicht unterstützt (${entry.name}).`);
}

/**
 * Eine (kleinere) Datei aus dem Archiv als Text. Die im Archiv angegebene Größe kann gefälscht sein
 * (ZIP-Bombe): darum wird beim Entpacken mitgezählt und bei maxBytes abgebrochen.
 */
export const MAX_ENTRY_TEXT = 80e6;
export async function entryText(file, entry, maxBytes = MAX_ENTRY_TEXT) {
  const reader = (await entryStream(file, entry)).getReader();
  const dec = new TextDecoder();
  let n = 0;
  let out = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > maxBytes) { await reader.cancel().catch(() => {}); throw new Error(`Datei im Archiv ist zu groß (${entry.name}).`); }
    out += dec.decode(value, { stream: true });
  }
  return out + dec.decode();
}

/**
 * Text zeilenweise aus einem Byte-Stream lesen, ohne alles im Speicher zu halten.
 * onLine(line) für jede Zeile, onProgress(bytesGelesen) gelegentlich.
 */
export async function forEachLine(byteStream, onLine, onProgress) {
  const reader = byteStream.getReader();
  const dec = new TextDecoder();
  let rest = '';
  let bytes = 0;
  let lastTick = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    const chunk = rest + dec.decode(value, { stream: true });
    const lines = chunk.split('\n');
    rest = lines.pop();
    for (const l of lines) onLine(l);
    if (onProgress && bytes - lastTick > 4e6) { lastTick = bytes; onProgress(bytes); await new Promise((r) => setTimeout(r, 0)); }
  }
  rest += dec.decode();
  if (rest) onLine(rest);
  if (onProgress) onProgress(bytes);
}
