import { describe, it, expect } from 'vitest';
import zlib from 'zlib';

import { insertPngText, readPngText } from '../../../app/fpb/embed/png.js';
import { insertSvgModel, readSvgModel } from '../../../app/fpb/embed/svg.js';
import { readPdfModel } from '../../../app/fpb/embed/pdf.js';
import { extractModel } from '../../../app/fpb/embed/index.js';
import { exportPDF, exportMultiLayerPDF } from '../../../app/fpb/export/PdfExporter.js';
import { packText } from '../../../app/fpb/share/codec.js';

/**
 * Pictures that carry the model (034): a text block in PNG (iTXt), an
 * element in SVG (<metadata>), XMP metadata in PDF (jsPDF addMetadata).
 */

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG = new Uint8Array(Buffer.from(PNG_BASE64, 'base64'));
const PNG_DATA_URL = 'data:image/png;base64,' + PNG_BASE64;
const MODEL = JSON.stringify([{ $type: 'fpb:Project', name: 'Wärmetauscher Ölpumpe ß 😀' }, { process: { id: 'p' } }]);
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** The chunks of a PNG with their stored and their computed CRC */
function chunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const list = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    const stored = view.getUint32(at + 8 + length);
    const computed = zlib.crc32(Buffer.from(bytes.subarray(at + 4, at + 8 + length)));
    list.push({ type, data: Buffer.from(data), stored, computed });
    at += 12 + length;
  }
  return list;
}

describe('PNG (iTXt)', () => {

  it('adds a valid text block before the pixels and leaves the image as it was', async () => {
    const out = await insertPngText(PNG, 'fpbjs', MODEL);
    expect(Array.from(out.subarray(0, 8))).toEqual(SIGNATURE);
    const before = chunks(PNG);
    const after = chunks(out);
    expect(after.map((c) => c.type)).toEqual(['IHDR', 'iTXt', 'IDAT', 'IEND']);
    after.forEach((c) => expect(c.stored, c.type).toBe(c.computed));
    expect(after.find((c) => c.type === 'IDAT').data.equals(before.find((c) => c.type === 'IDAT').data)).toBe(true);
  });

  it('gives the text back, umlauts and characters beyond Latin-1 too', async () => {
    const out = await insertPngText(PNG, 'fpbjs', MODEL);
    expect(await readPngText(out, 'fpbjs')).toBe(MODEL);
    expect(await readPngText(out, 'other')).toBeNull();
  });

  it('finds nothing in a PNG without the block or in bytes that are no PNG', async () => {
    expect(await readPngText(PNG, 'fpbjs')).toBeNull();
    expect(await readPngText(new Uint8Array([1, 2, 3]), 'fpbjs')).toBeNull();
  });
});

describe('SVG (<metadata>)', () => {

  const SVG = '<?xml version="1.0" encoding="utf-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="5" height="5"/></svg>';

  it('stays well-formed and gives the packed model back', async () => {
    const packed = await packText(MODEL);
    const out = insertSvgModel(SVG, packed);
    const doc = new DOMParser().parseFromString(out, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.localName).toBe('svg');
    expect(readSvgModel(out)).toBe(packed);
  });

  it('finds nothing in an SVG without the model', () => {
    expect(readSvgModel(SVG)).toBeNull();
  });
});

describe('PDF (XMP)', () => {

  it('carries the packed model in one page and in several', async () => {
    const packed = await packText(MODEL);
    const one = new Uint8Array(await exportPDF(PNG_DATA_URL, { title: 'T', model: packed }).arrayBuffer());
    expect(readPdfModel(one)).toBe(packed);
    const many = exportMultiLayerPDF([{ name: 'A', pngDataUrl: PNG_DATA_URL }, { name: 'B', pngDataUrl: PNG_DATA_URL }], { model: packed });
    expect(readPdfModel(new Uint8Array(await many.arrayBuffer()))).toBe(packed);
  });

  it('finds nothing in a PDF without the model', async () => {
    const plain = new Uint8Array(await exportPDF(PNG_DATA_URL, { title: 'T' }).arrayBuffer());
    expect(readPdfModel(plain)).toBeNull();
  });
});

/** A PNG with the model whose compressed text is damaged in the middle */
async function damagedPng() {
  const png = await insertPngText(PNG, 'fpbjs', MODEL.repeat(20));
  const at = Buffer.from(png).indexOf('iTXt') + 4 + 'fpbjs'.length + 5 + 20;
  png.fill(0xff, at, at + 12);
  return png;
}

describe('damaged models', () => {

  it('are reported as damaged, not taken for a picture without a model', async () => {
    await expect(readPngText(await damagedPng(), 'fpbjs')).rejects.toThrow('The model in the picture is damaged.');
    await expect(extractModel(new File([await damagedPng()], 'model.png'))).rejects.toThrow(Error);
    const svg = insertSvgModel('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'AAAAAAAAAAAA');
    await expect(extractModel(new File([svg], 'model.svg'))).rejects.toThrow(Error);
  });
});

describe('extractModel', () => {

  it('reads the model of a PNG, an SVG and a PDF file, null without one', async () => {
    const png = await insertPngText(PNG, 'fpbjs', MODEL);
    expect(await extractModel(new File([png], 'model.png', { type: 'image/png' }))).toBe(MODEL);
    const packed = await packText(MODEL);
    const svg = insertSvgModel('<svg xmlns="http://www.w3.org/2000/svg"></svg>', packed);
    expect(await extractModel(new File([svg], 'model.svg', { type: 'image/svg+xml' }))).toBe(MODEL);
    const pdf = exportPDF(PNG_DATA_URL, { title: 'T', model: packed });
    expect(await extractModel(new File([pdf], 'model.pdf', { type: 'application/pdf' }))).toBe(MODEL);
    expect(await extractModel(new File([PNG], 'plain.png', { type: 'image/png' }))).toBeNull();
  });
});
