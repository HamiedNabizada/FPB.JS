import { packText, unpackText } from '../share/codec.js';
import { insertPngText, readPngText } from './png.js';
import { insertSvgModel, readSvgModel } from './svg.js';
import { readPdfModel } from './pdf.js';

/**
 * Pictures that carry the model (034): PNG, SVG and PDF, written by the
 * export with "Write the model into the file", read when such a file is
 * opened or dropped. The model is the JSON of FPB.js with its layout.
 */

export const PNG_KEYWORD = 'fpbjs';

/** Is the file one of the pictures that may carry a model? */
export function isPictureName(name) {
  return /\.(png|svg|pdf)$/i.test(String(name || ''));
}

/**
 * A picture of the export with the model in it.
 *
 * @param {'svg'|'png'} format (PDF takes the model when it is made: PdfExporter option `model`)
 * @param {string|Blob} content the SVG text or the PNG
 * @param {string} modelText the JSON of the model
 * @return {Promise<string|Blob>}
 */
export async function embedModel(format, content, modelText) {
  if (format === 'svg') {
    return insertSvgModel(content, await packText(modelText));
  }
  if (format === 'png') {
    const bytes = new Uint8Array(await content.arrayBuffer());
    return new Blob([await insertPngText(bytes, PNG_KEYWORD, modelText)], { type: 'image/png' });
  }
  throw new Error(`No model in ${format} pictures.`);
}

/**
 * The JSON of the model a picture carries, or null when it carries none.
 * Rejects when the file cannot be read or its model is damaged, so that
 * the user is not sent to export it again (final review of 2.2).
 *
 * @param {File|Blob} file with a name ending in .png, .svg or .pdf
 * @return {Promise<string|null>}
 */
export async function extractModel(file) {
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.svg')) {
    const packed = readSvgModel(await file.text());
    return packed ? unpackText(packed) : null;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith('.png')) {
    return readPngText(bytes, PNG_KEYWORD);
  }
  if (name.endsWith('.pdf')) {
    const packed = readPdfModel(bytes);
    return packed ? unpackText(packed) : null;
  }
  return null;
}
