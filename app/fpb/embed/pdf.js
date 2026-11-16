/**
 * The model in a PDF (034): XMP metadata, written by jsPDF `addMetadata`
 * with the namespace of FPB.js, uncompressed, so it is found in the bytes:
 * <jspdf:metadata>fpbjs1:PACKED</jspdf:metadata>. A tool that writes the
 * PDF anew may pack or drop the stream; then the model is not found.
 */

export const PDF_NAMESPACE = 'https://fpbjs.net/model#';
export const PDF_PREFIX = 'fpbjs1:';

/** For PdfExporter: the value to pass to addMetadata */
export function pdfMetadata(packed) {
  return PDF_PREFIX + packed;
}

/**
 * The packed model of a PDF, or null.
 *
 * @param {Uint8Array} bytes
 * @return {string|null}
 */
export function readPdfModel(bytes) {
  let text = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  const found = /xmlns:jspdf="https:\/\/fpbjs\.net\/model#"><jspdf:metadata>fpbjs1:([A-Za-z0-9_-]+)<\/jspdf:metadata>/.exec(text);
  return found ? found[1] : null;
}
