/**
 * The model in an SVG (034): a <metadata> element at the start of the
 * drawing, which no program shows, with the packed model (codec.packText,
 * Base64url: nothing to escape in XML).
 */

export const SVG_NAMESPACE = 'https://fpbjs.net/model';

/**
 * The SVG with the packed model in its <metadata>.
 *
 * @param {string} svg
 * @param {string} packed Base64url
 * @return {string}
 */
export function insertSvgModel(svg, packed) {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) {
    throw new Error('Not an SVG.');
  }
  const at = open.index + open[0].length;
  const metadata = `<metadata><fpbjs:model xmlns:fpbjs="${SVG_NAMESPACE}">${packed}</fpbjs:model></metadata>`;
  return svg.slice(0, at) + metadata + svg.slice(at);
}

/**
 * The packed model of an SVG, or null.
 *
 * @param {string} svg
 * @return {string|null}
 */
export function readSvgModel(svg) {
  const found = /<fpbjs:model\b[^>]*xmlns:fpbjs="https:\/\/fpbjs\.net\/model"[^>]*>([A-Za-z0-9_-]+)<\/fpbjs:model>/.exec(String(svg || ''));
  return found ? found[1] : null;
}
