// tests/unit/build/amlEngineChunk.test.js
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * The AutomationML engine is about 2 MB. The web app loads it with the first
 * AML import or export (AmlSupport._load, group amlEngine in
 * webpack.config.js). One static import of 'amlengine-js' anywhere below
 * app/app.js puts it into the vendors chunk, which every page loads at the
 * start; webpack builds without an error then. This walks the static imports
 * the way webpack does and leaves out import().
 */

const ROOT = path.resolve(__dirname, '../../..');

const STATIC_IMPORT = /^\s*(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;

function resolveFile(from, specifier) {
  const base = path.resolve(path.dirname(from), specifier);
  for (const candidate of [base, base + '.js', path.join(base, 'index.js')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

/** Files and packages reachable from an entry through static imports */
function staticGraph(entry) {
  const files = new Set();
  const packages = new Set();
  const queue = [path.join(ROOT, entry)];
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) {
      continue;
    }
    files.add(file);
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(STATIC_IMPORT)) {
      const specifier = match[1];
      if (specifier.startsWith('.')) {
        const target = resolveFile(file, specifier);
        if (target && target.endsWith('.js')) {
          queue.push(target);
        }
      } else {
        packages.add(specifier);
      }
    }
  }
  return { files, packages };
}

describe('AML engine chunk', () => {

  it('stays out of the start of the web app', () => {
    const { files, packages } = staticGraph('app/app.js');

    // the walk reaches the AML module, so the check below means something
    expect(files).toContain(path.join(ROOT, 'app/fpb/aml/AmlSupport.js'));
    expect([...packages]).not.toContain('amlengine-js');
  });
});
