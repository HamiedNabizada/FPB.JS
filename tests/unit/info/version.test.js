import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

import { VERSION } from '../../../app/fpb/info/version.js';

/**
 * The version in "About" (033) comes from package.json when building, in
 * the web app and in the library alike.
 */

describe('VERSION', () => {

  it('is the version of package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf-8'));
    expect(VERSION).toBe(pkg.version);
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
