// tests/unit/layout/quality.test.js
import { describe, it, expect } from 'vitest';
import fs from 'fs';

import { layoutImportData } from '../../../app/fpb/layout/AutoLayout';
import { measureModel } from './layoutMetrics';
import { loadCorpus } from './corpus';

/**
 * Layout quality over the corpus. The hard rules hold for every process; the
 * counts (crossings, shared lines, lines through names) go to the file named
 * by LAYOUT_REPORT (the unit test setup keeps the console quiet).
 */

const corpus = loadCorpus();
const reportFile = process.env.LAYOUT_REPORT || null;
const lines = [];

function log(text) {
  lines.push(text);
  if (reportFile) {
    fs.writeFileSync(reportFile, lines.join('\n') + '\n');
  }
}

function strict(model) {
  return layoutImportData(model, { mode: 'all' }).data;
}

function table(title, rows) {
  log('\n' + title);
  rows.forEach((r) => log([
    r.name.padEnd(20), String(r.process).slice(0, 8),
    'crossings ' + String(r.crossings).padStart(3) + ' (usage ' + String(r.usageCrossings).padStart(2) + ')',
    'shared ' + String(r.ambiguous).padStart(3),
    'names hit ' + String(r.labelHits).padStart(3),
    'names on ' + String(r.labelOverlaps).padStart(3),
    'bends ' + String(r.bends).padStart(3),
    'detour ' + String(r.detour).padStart(5),
    r.width + 'x' + r.height
  ].join('  ')));
  rows.filter((r) => r.problems.length).forEach((r) => {
    log(`  ${r.name} ${String(r.process).slice(0, 8)}: ${r.problems.join('; ')}`);
  });
  const sum = (key) => rows.reduce((total, r) => total + r[key], 0);
  log(`total: crossings ${sum('crossings')} (usage ${sum('usageCrossings')}), shared ${sum('ambiguous')}, names hit ${sum('labelHits')}, names on ${sum('labelOverlaps')}, bends ${sum('bends')}, detour ${sum('detour')}`);
}

const HARD = (problem) => problem.startsWith('overlap') || problem.startsWith('line ') || problem.startsWith('boundary');

describe('layout quality (strict)', () => {
  const rows = [];
  corpus.forEach(({ name, model }) => {
    const metrics = measureModel(strict(model));
    metrics.forEach((m) => rows.push({ name, ...m }));

    it(`${name}: nothing on top of each other, no line through an element, boundary states on the border`, () => {
      metrics.forEach((m) => {
        expect(m.problems.filter(HARD), m.process).toEqual([]);
      });
    });
  });

  // Measured on 2026-11-14 (feature/relayout): the layouter before drew 27
  // crossings (17 of them with usage lines), 2 lines through names and 198
  // bends over this corpus.
  it('stays at the counts reached so far', () => {
    table('strict', rows);
    const sum = (key) => rows.reduce((total, r) => total + r[key], 0);
    expect(sum('crossings')).toBeLessThanOrEqual(4);
    expect(sum('ambiguous')).toBe(0);
    expect(sum('labelHits')).toBe(0);
    expect(sum('labelOverlaps')).toBe(0);
    expect(sum('bends')).toBeLessThanOrEqual(178);
    expect(sum('opposed')).toBe(0);
  });
});
