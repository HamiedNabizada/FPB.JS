// tests/unit/build/offlineFiles.test.js
//
// The version of the service worker (041, final review): it changes with the
// content of every file it keeps, also of the copied ones (style sheets,
// examples), which the hash of the webpack compilation does not cover.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { versionOf, offlineFileList } = require('../../../build/offlineFiles.js');

describe('the version of the service worker', () => {

  const files = { 'bundle.1.js': 'code', '../css/dark-mode.css': 'body{}', 'examples/a.json': '[]' };

  it('stays the same for the same files', () => {
    expect(versionOf(files)).toBe(versionOf(Object.assign({}, files)));
  });

  it('changes when only a copied style sheet changes', () => {
    expect(versionOf(Object.assign({}, files, { '../css/dark-mode.css': 'body{color:red}' }))).not.toBe(versionOf(files));
  });

  it('changes when only an example changes, or a file comes or goes', () => {
    expect(versionOf(Object.assign({}, files, { 'examples/a.json': '[1]' }))).not.toBe(versionOf(files));
    expect(versionOf(Object.assign({}, files, { 'examples/b.json': '[]' }))).not.toBe(versionOf(files));
  });

  it('keeps the files of the page and leaves maps, licences and other style sheets out', () => {
    const list = offlineFileList(['index.html', 'bundle.1.js', 'bundle.1.js.map', 'bundle.1.js.LICENSE.txt', 'sw.js',
      '../css/fpbjs.css', '../css/dark-mode.css', '../css/fpb/lessons/Lessons.css']);
    expect(list).toEqual(['../css/dark-mode.css', '../css/fpbjs.css', 'bundle.1.js', 'index.html']);
  });
});
