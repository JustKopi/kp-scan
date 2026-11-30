// Riftbound deck codes (as used by RiftAtlas, Piltover Archive, …) → card lists.
// Decoder ported from @piltoverarchive/riftbound-deck-codes 1.5.0 (Apache-2.0,
// https://piltoverarchive.com), format 1, versions 1–6. Decoding only.

const SETS = ['OGN', 'OGS', 'ARC', 'SFD', 'UNL', 'VEN', 'RAD'];
const VARIANTS = {0: '', 1: 'a', 2: 's', 3: 'b'};
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(text) {
  const bytes = [];
  let buffer = 0, bits = 0;
  for (const char of text.trim()) {
    const value = ALPHABET.indexOf(char.toUpperCase());
    if (value < 0) throw new Error('Invalid character in deck code: ' + char);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 0xff); }
  }
  return bytes;
}

class Reader {
  constructor(bytes) { this.bytes = bytes; this.i = 0; }
  byte() {
    if (this.i >= this.bytes.length) throw new Error('Deck code ended early');
    return this.bytes[this.i++];
  }
  varint() {
    let result = 0, shift = 0;
    for (;;) {
      const b = this.byte();
      result |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return result;
      shift += 7;
    }
  }
}

function setOf(id) {
  const set = SETS[id];
  if (!set) throw new Error('Unknown set id ' + id);
  return set;
}
function variantOf(id) {
  if (!(id in VARIANTS)) throw new Error('Unknown variant id ' + id);
  return VARIANTS[id];
}
function number(reader, flagged) {
  if (!flagged) return String(reader.varint()).padStart(3, '0');
  const flag = reader.byte();
  const n = reader.varint();
  if (flag === 0) return String(n).padStart(3, '0');
  if (flag === 1) return 'R' + String(n).padStart(2, '0');
  if (flag === 2) return 'SP' + n;
  throw new Error('Unknown number flag ' + flag);
}
function group(reader, flagged, count, out) {
  const cards = reader.varint();
  const set = setOf(reader.byte());
  const variant = variantOf(reader.byte());
  for (let j = 0; j < cards; j++) out.push({code: `${set}-${number(reader, flagged)}${variant}`, count});
}
function fixedSection(reader, maxCount, flagged) {
  const out = [];
  for (let count = maxCount; count >= 1; count--) {
    const groups = reader.varint();
    for (let g = 0; g < groups; g++) group(reader, flagged, count, out);
  }
  return out;
}
function sparseSection(reader, flagged) {
  const out = [];
  const counts = reader.varint();
  for (let c = 0; c < counts; c++) {
    const count = reader.varint();
    const groups = reader.varint();
    for (let g = 0; g < groups; g++) group(reader, flagged, count, out);
  }
  return out;
}
function cardRef(reader, flagged) {
  const set = setOf(reader.byte());
  const variant = variantOf(reader.byte());
  return `${set}-${number(reader, flagged)}${variant}`;
}

// → {main: [{code, count}], sideboard: [...], champion, legends}
export function decodeDeck(code) {
  const reader = new Reader(base32(code));
  const head = reader.byte();
  const format = head >> 4, version = head & 0x0f;
  if (format !== 1 || version < 1 || version > 6) throw new Error(`Unsupported deck code (format ${format}, version ${version})`);
  let flagged = version >= 4;
  if (version >= 5) flagged = reader.byte() === 1;
  const main = version >= 5 ? sparseSection(reader, flagged) : fixedSection(reader, 12, flagged);
  const sideboard = version >= 5 ? sparseSection(reader, flagged) : version >= 2 ? fixedSection(reader, 3, flagged) : [];
  let champion = null;
  if (version >= 3 && reader.i < reader.bytes.length && reader.byte() === 1) champion = cardRef(reader, flagged);
  const legends = [];
  if (version >= 6 && reader.i < reader.bytes.length) {
    const n = reader.varint();
    for (let i = 0; i < n; i++) legends.push(cardRef(reader, flagged));
  }
  return {main, sideboard, champion, legends};
}

// Accepts a bare code or any link containing ?code= / ?deckCode=.
export function extractDeckCode(text) {
  const value = String(text || '').trim();
  const fromUrl = value.match(/[?&](?:code|deckCode)=([A-Z2-7]+)/i);
  if (fromUrl) return fromUrl[1].toUpperCase();
  const bare = value.match(/^[A-Z2-7]{10,}$/i);
  return bare ? value.toUpperCase() : null;
}
