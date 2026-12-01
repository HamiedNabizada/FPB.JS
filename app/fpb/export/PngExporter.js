/**
 * PNG Exporter - Converts SVG string to PNG data URL via Canvas API.
 * No external dependencies required.
 */

// What a browser can draw on one canvas (038): Safari stops at 16,777,216
// pixels, every browser at a longest side of about 16384 (Chromium 32767).
// Beyond that the canvas stays empty and the export failed without a word.
export const MAX_PIXELS = 16000000;
export const MAX_SIDE = 16384;

/**
 * The scale for a picture of `width` by `height` with `margin` around it:
 * `scale` when the picture fits what a browser can draw, else the largest
 * that fits.
 *
 * @return {{ scale: number, reduced: boolean }}
 */
export function fitScale(width, height, scale, margin) {
  const outerWidth = width + 2 * margin;
  const outerHeight = height + 2 * margin;
  const fit = Math.min(
    scale,
    Math.sqrt(MAX_PIXELS / (outerWidth * outerHeight)),
    MAX_SIDE / outerWidth,
    MAX_SIDE / outerHeight
  );
  if (fit >= scale) {
    return { scale, reduced: false };
  }
  // a hair below, so that rounding up to whole pixels stays within
  return { scale: Math.floor(fit * 1000) / 1000, reduced: true };
}

/**
 * Convert an SVG string to a PNG data URL.
 *
 * @param {string} svgString - The SVG markup to convert
 * @param {Object} [options]
 * @param {number} [options.scale=2] - Scale factor (2 = retina quality)
 * @param {string} [options.backgroundColor='#ffffff'] - Background fill color
 * @param {number} [options.margin=20] - Room around the drawing in pixels before scaling
 * @param {Function} [options.onReduced] - called with the share of the asked
 *   scale (0..1) when the picture had to be made smaller (038)
 * @returns {Promise<string>} PNG as data URL (data:image/png;base64,...)
 */
export async function exportPNG(svgString, options = {}) {
  const { backgroundColor = '#ffffff', margin = 20, onReduced } = options;
  const asked = options.scale || 2;

  // 1. Create an Image from the SVG
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();

  const loadPromise = new Promise((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load SVG as image'));
    img.src = url;
  });

  let canvas = null;
  try {
    await loadPromise;

    // 2. Draw onto a scaled canvas, no larger than a browser can draw
    const { scale, reduced } = fitScale(img.width, img.height, asked, margin);
    if (reduced && onReduced) {
      onReduced(scale / asked);
    }
    canvas = document.createElement('canvas');
    canvas.width = Math.floor((img.width + 2 * margin) * scale);
    canvas.height = Math.floor((img.height + 2 * margin) * scale);

    // Safari on an iPad shares one memory budget among all canvases and
    // gives none once it is spent (final review of 038)
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('The picture is too large for this browser.');
    }
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, margin, margin);

    // 3. Export as PNG data URL; an empty one means the canvas was too large
    const png = canvas.toDataURL('image/png');
    if (!/^data:image\/png[;,]/.test(png) || png.length < 32) {
      throw new Error('The picture is too large for this browser.');
    }
    return png;
  } finally {
    URL.revokeObjectURL(url);
    // give the memory back at once: a PDF draws one canvas per layer
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
