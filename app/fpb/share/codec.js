/**
 * The text a model travels in (034, 035): in the address of a link and in
 * pictures (PNG, SVG, PDF). The model as JSON, packed with deflate (the
 * CompressionStream of the browser, no library), written as Base64url, so it
 * goes into an address unchanged.
 *
 * The ids of FPB.js are UUIDs, which hardly pack; a model travels with short
 * ones ("~0", "~1", ...) and gets new UUIDs where it arrives, as pasted
 * elements do. Only UUIDs that are the `id` of something in the model are
 * shortened, wherever they stand (references); a value a user typed that
 * merely looks like a UUID stays as it is. A model with a text that already looks like a short id
 * travels with its ids as they are, so nothing is mixed up.
 *
 * A code starts with its version: "1" short ids, "0" ids as they are.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT = /^~[0-9a-z]+$/;
const FORMAT = 'deflate';

// unpacked, a model never needs more: a file may have 50 MB (MAX_FILE_SIZE);
// a crafted link or picture that unpacks to more is refused, not unpacked
export const MAX_UNPACKED = 100 * 1024 * 1024;

/** Every string value of a JSON value through `change`, keys stay */
function mapStrings(value, change) {
  if (typeof value === 'string') {
    return change(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => mapStrings(entry, change));
  }
  if (value && typeof value === 'object') {
    const copy = {};
    Object.keys(value).forEach((key) => {
      copy[key] = mapStrings(value[key], change);
    });
    return copy;
  }
  return value;
}

/** The UUIDs that are the `id` of an object of a JSON value */
function idsOf(value, found = new Set()) {
  if (Array.isArray(value)) {
    value.forEach((entry) => idsOf(entry, found));
  } else if (value && typeof value === 'object') {
    Object.keys(value).forEach((key) => {
      const entry = value[key];
      if (key === 'id' && typeof entry === 'string' && UUID.test(entry)) {
        found.add(entry);
      } else {
        idsOf(entry, found);
      }
    });
  }
  return found;
}

/** Does any string value of a JSON value match? */
function anyString(value, test) {
  if (typeof value === 'string') {
    return test(value);
  }
  if (Array.isArray(value)) {
    return value.some((entry) => anyString(entry, test));
  }
  if (value && typeof value === 'object') {
    return Object.keys(value).some((key) => anyString(value[key], test));
  }
  return false;
}

/**
 * The model with short ids instead of UUIDs; unchanged when a text of it
 * already looks like a short id.
 *
 * @param {*} data a JSON value
 * @return {{ data: *, shortened: boolean }}
 */
export function shortenIds(data) {
  if (anyString(data, (text) => SHORT.test(text))) {
    return { data, shortened: false };
  }
  const known = idsOf(data);
  const ids = new Map();
  const shortened = mapStrings(data, (text) => {
    if (!known.has(text)) {
      return text;
    }
    if (!ids.has(text)) {
      ids.set(text, '~' + ids.size.toString(36));
    }
    return ids.get(text);
  });
  return { data: shortened, shortened: true };
}

/**
 * The model with a new UUID for every short id, the same for the same.
 *
 * @param {*} data
 * @param {function(): string} newId
 * @return {*}
 */
export function restoreIds(data, newId) {
  const ids = new Map();
  return mapStrings(data, (text) => {
    if (!SHORT.test(text)) {
      return text;
    }
    if (!ids.has(text)) {
      ids.set(text, newId());
    }
    return ids.get(text);
  });
}

function toBase64Url(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new Error('not Base64url');
  }
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** The bytes through a CompressionStream or DecompressionStream */
async function through(bytes, stream) {
  const buffer = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buffer);
}

/** deflate of UTF-8 bytes (zlib format, as PNG wants it too) */
export function deflate(bytes) {
  return through(bytes, new CompressionStream(FORMAT));
}

/**
 * The bytes of deflate back, at most `limit` of them; more rejects.
 *
 * @param {Uint8Array} bytes
 * @param {number} [limit]
 * @return {Promise<Uint8Array>}
 */
export async function inflate(bytes, limit = MAX_UNPACKED) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(FORMAT)).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('The packed model is too large.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  parts.forEach((part) => {
    out.set(part, at);
    at += part.length;
  });
  return out;
}

/**
 * A text packed and written as Base64url.
 *
 * @param {string} text
 * @return {Promise<string>}
 */
export async function packText(text) {
  return toBase64Url(await deflate(new TextEncoder().encode(text)));
}

/**
 * The text of packText back; rejects with an Error for anything else.
 *
 * @param {string} packed
 * @return {Promise<string>}
 */
export async function unpackText(packed) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await inflate(fromBase64Url(packed)));
  } catch (error) {
    throw new Error('The text cannot be unpacked: ' + ((error && error.message) || error));
  }
}

/** A new UUID; crypto.randomUUID where the browser has it */
function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A model (the JSON value of FPB.js) as one short text.
 *
 * @param {*} data
 * @return {Promise<string>}
 */
export async function encodeModel(data) {
  const { data: compact, shortened } = shortenIds(data);
  return (shortened ? '1' : '0') + await packText(JSON.stringify(compact));
}

/**
 * The model of encodeModel back, with new ids if they were shortened.
 * Rejects with an Error that says it is no model of FPB.js.
 *
 * @param {string} code
 * @param {function(): string} [newId]
 * @return {Promise<*>}
 */
export async function decodeModel(code, newId = uuid) {
  const version = String(code || '').charAt(0);
  if (version !== '0' && version !== '1') {
    throw new Error('This is not a model of FPB.js (unknown version).');
  }
  let data;
  try {
    data = JSON.parse(await unpackText(code.slice(1)));
  } catch (error) {
    throw new Error('This is not a model of FPB.js: ' + error.message);
  }
  return version === '1' ? restoreIds(data, newId) : data;
}
