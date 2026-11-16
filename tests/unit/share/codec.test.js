import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

import { packText, unpackText, shortenIds, restoreIds, encodeModel, decodeModel } from '../../../app/fpb/share/codec.js';

/**
 * The text a model travels in, in a link (035) and in pictures (034):
 * packed (deflate), as Base64url, the long ids of FPB.js made short.
 */

const EXAMPLE = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../app/examples/temperieren.json'), 'utf-8'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every string of a value, in order */
function strings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((v) => strings(v, out));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => strings(v, out));
  }
  return out;
}

/** The value with every id replaced by the place of its first appearance */
function canonical(value) {
  const seen = new Map();
  const walk = (v) => {
    if (typeof v === 'string' && (UUID.test(v) || /^~/.test(v))) {
      if (!seen.has(v)) {
        seen.set(v, '#' + seen.size);
      }
      return seen.get(v);
    }
    if (Array.isArray(v)) {
      return v.map(walk);
    }
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value);
}

describe('packText / unpackText', () => {

  it('give back the text, umlauts and characters beyond Latin-1 too', async () => {
    const text = 'Wärmetauscher Ölpumpe ß 😀 ' + 'x'.repeat(500);
    const packed = await packText(text);
    expect(packed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(packed.length).toBeLessThan(text.length);
    expect(await unpackText(packed)).toBe(text);
  });

  it('refuse a broken text with an error, not a crash', async () => {
    await expect(unpackText('not-a-packed-model')).rejects.toThrow(Error);
  });
});

describe('shortenIds / restoreIds', () => {

  it('make every id short and keep which refers to which', () => {
    const { data, shortened } = shortenIds(EXAMPLE);
    expect(shortened).toBe(true);
    expect(strings(data).some((s) => UUID.test(s))).toBe(false);
    let n = 0;
    const back = restoreIds(data, () => 'aaaaaaaa-0000-4000-8000-' + String(n++).padStart(12, '0'));
    expect(strings(back).some((s) => /^~/.test(s))).toBe(false);
    expect(canonical(back)).toEqual(canonical(EXAMPLE));
  });

  it('leave everything as it is when a name looks like a short id', () => {
    const model = JSON.parse(JSON.stringify(EXAMPLE));
    model[1].elementDataInformation[0].name = '~1';
    const { data, shortened } = shortenIds(model);
    expect(shortened).toBe(false);
    expect(data).toEqual(model);
  });
});

describe('encodeModel / decodeModel', () => {

  it('carry a model with new ids, the same otherwise', async () => {
    const code = await encodeModel(EXAMPLE);
    expect(code).toMatch(/^1[A-Za-z0-9_-]+$/);
    const back = await decodeModel(code);
    expect(canonical(back)).toEqual(canonical(EXAMPLE));
    expect(strings(back).filter((s) => UUID.test(s)).some((id) => strings(EXAMPLE).includes(id))).toBe(false);
  });

  it('keep the example with its layout under 3,200 characters', async () => {
    expect((await encodeModel(EXAMPLE)).length).toBeLessThan(3200);
  });

  it('carry a model whose names look like short ids, without shortening', async () => {
    const model = JSON.parse(JSON.stringify(EXAMPLE));
    model[1].elementDataInformation[0].name = '~1 Ölpumpe 😀';
    model[1].elementDataInformation[1].name = '~1';
    const code = await encodeModel(model);
    expect(code[0]).toBe('0');
    expect(await decodeModel(code)).toEqual(model);
  });

  // final review: a value a user typed that looks like an id must not change
  it('keep a value that looks like a UUID but is no id of the model', async () => {
    const model = JSON.parse(JSON.stringify(EXAMPLE));
    const typed = '0f8fad5b-d9cb-469f-a165-70867728950e';
    model[1].elementDataInformation[0].longName = typed;
    const back = await decodeModel(await encodeModel(model));
    expect(back[1].elementDataInformation[0].longName).toBe(typed);
    // the ids of the elements are new all the same
    expect(back[1].elementDataInformation[0].id).not.toBe(model[1].elementDataInformation[0].id);
  });

  it('refuse an unknown version and a broken code', async () => {
    await expect(decodeModel('9abc')).rejects.toThrow(/not a model of FPB.js/);
    await expect(decodeModel('1%%%')).rejects.toThrow(/not a model of FPB.js/);
  });
});
