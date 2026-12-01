// tests/unit/export/fitScale.test.js
//
// The scale of a PNG (038): as asked, unless the picture would pass what a
// browser can draw. Safari stops at about 16.7 megapixels per canvas.
import { describe, it, expect } from 'vitest';

import { fitScale, MAX_PIXELS, MAX_SIDE } from '../../../app/fpb/export/PngExporter.js';

describe('fitScale', () => {

  it('keeps the asked scale for an ordinary layer', () => {
    expect(fitScale(1200, 800, 2, 20)).toEqual({ scale: 2, reduced: false });
  });

  it('stays below the pixel limit of Safari', () => {
    expect(MAX_PIXELS).toBeLessThan(16777216);
    const { scale, reduced } = fitScale(6000, 4000, 2, 20);
    expect(reduced).toBe(true);
    expect((6000 + 40) * scale * (4000 + 40) * scale).toBeLessThanOrEqual(MAX_PIXELS);
    expect(scale).toBeGreaterThan(0.6);
  });

  it('keeps every side below the longest side a canvas takes', () => {
    const { scale, reduced } = fitScale(30000, 200, 2, 20);
    expect(reduced).toBe(true);
    expect((30000 + 40) * scale).toBeLessThanOrEqual(MAX_SIDE);
  });

  it('never asks for more than was asked', () => {
    expect(fitScale(100, 100, 1, 0)).toEqual({ scale: 1, reduced: false });
  });
});
