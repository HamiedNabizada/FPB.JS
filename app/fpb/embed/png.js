import { deflate, inflate } from '../share/codec.js';

/**
 * A text block in a PNG (034): an iTXt chunk (PNG 1.2, section 4.2.3.3),
 * compressed, UTF-8, before the first IDAT. Image viewers skip it; the
 * pixels stay byte for byte.
 *
 * iTXt: keyword, 0, compression flag 1, method 0, language tag "", 0,
 * translated keyword "", 0, then the text as a zlib stream.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

let crcTable = null;

/** CRC-32 of PNG (ISO 3309), over type and data of a chunk */
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isPng(bytes) {
  return bytes && bytes.length >= 8 && SIGNATURE.every((value, i) => bytes[i] === value);
}

/** The chunks of a PNG: { type, start (of the length field), data } */
function chunksOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const list = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    if (at + 12 + length > bytes.length) {
      break;
    }
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    list.push({ type, start: at, data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return list;
}

function latin1(text) {
  return Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
}

/** One chunk: length, type, data, CRC */
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(latin1(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * The PNG with an iTXt block that holds `text` under `keyword`.
 *
 * @param {Uint8Array} bytes a PNG
 * @param {string} keyword 1 to 79 Latin-1 characters
 * @param {string} text
 * @return {Promise<Uint8Array>}
 */
export async function insertPngText(bytes, keyword, text) {
  if (!isPng(bytes)) {
    throw new Error('Not a PNG.');
  }
  const idat = chunksOf(bytes).find((entry) => entry.type === 'IDAT');
  if (!idat) {
    throw new Error('A PNG without image data.');
  }
  const compressed = await deflate(new TextEncoder().encode(text));
  const head = latin1(keyword);
  // keyword, 0, compression flag 1, method 0, language tag "" 0, translated keyword "" 0
  const data = new Uint8Array(head.length + 5 + compressed.length);
  data.set(head, 0);
  data.set([0, 1, 0, 0, 0], head.length);
  data.set(compressed, head.length + 5);
  const block = chunk('iTXt', data);

  const out = new Uint8Array(bytes.length + block.length);
  out.set(bytes.subarray(0, idat.start), 0);
  out.set(block, idat.start);
  out.set(bytes.subarray(idat.start), idat.start + block.length);
  return out;
}

/**
 * The text of the iTXt block with `keyword`, or null when there is no such
 * block (or no PNG). A block that is there but cannot be read rejects: the
 * picture carries a model, damaged.
 *
 * @param {Uint8Array} bytes
 * @param {string} keyword
 * @return {Promise<string|null>}
 */
export async function readPngText(bytes, keyword) {
  if (!isPng(bytes)) {
    return null;
  }
  const wanted = latin1(keyword);
  for (const entry of chunksOf(bytes)) {
    if (entry.type !== 'iTXt' || entry.data.length < wanted.length + 5) {
      continue;
    }
    const data = entry.data;
    if (data[wanted.length] !== 0 || !wanted.every((value, i) => data[i] === value)) {
      continue;
    }
    let at = wanted.length + 1;
    const compressed = data[at] === 1;
    at += 2;
    // language tag and translated keyword, each up to its 0
    for (let skip = 0; skip < 2; skip++) {
      while (at < data.length && data[at] !== 0) {
        at++;
      }
      at++;
    }
    try {
      const body = data.subarray(at);
      return new TextDecoder('utf-8', { fatal: true }).decode(compressed ? await inflate(body) : body);
    } catch (error) {
      throw new Error('The model in the picture is damaged.');
    }
  }
  return null;
}
