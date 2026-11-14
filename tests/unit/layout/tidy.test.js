// tests/unit/layout/tidy.test.js
import { describe, it, expect } from 'vitest';

import { layoutImportData } from '../../../app/fpb/layout/AutoLayout';
import { measureModel, arrangementKept, centers } from './layoutMetrics';
import { loadCorpus, scramble, jitter } from './corpus';

/**
 * Tidying up (the first click of "Rearrange", layoutImportData mode 'tidy').
 *
 * Drawn by hand (every element up to 35 px off a clean layout): the
 * arrangement stays as it is and the lines cross no more than before.
 * Clicked together at random: the rules hold and no line runs diagonally,
 * but tidying keeps the arrangement, so its crossings stay; lining up
 * connected elements moves some of them past elements of other rows (about
 * nine in ten relations stay, the strict layout keeps two in three).
 * Tidying a tidy model changes nothing, so a second tidy after a small edit
 * moves only what the edit made untidy.
 */

const corpus = loadCorpus();
const strict = (model) => layoutImportData(model, { mode: 'all' }).data;
const tidy = (model) => layoutImportData(model, { mode: 'tidy' }).data;
const HARD = (problem) => problem.startsWith('overlap') || problem.startsWith('line ') || problem.startsWith('boundary');
const total = (model, key) => measureModel(model).reduce((sum, m) => sum + m[key], 0);

function hardRulesAndNoDiagonals(model) {
  measureModel(model).forEach((m) => {
    expect(m.problems.filter(HARD), m.process).toEqual([]);
    expect(m.diagonals, m.process).toBe(0);
  });
}

function unchangedByASecondTidy(model) {
  const again = tidy(model);
  const before = centers(model);
  const after = centers(again);
  const moved = [...before].filter(([id, c]) => {
    const d = after.get(id);
    return !d || Math.abs(c.x - d.x) > 1 || Math.abs(c.y - d.y) > 1;
  });
  expect(moved.map(([id]) => id)).toEqual([]);
}

describe('tidy', () => {
  corpus.forEach(({ name, model }) => {
    [3, 7, 11].forEach((seed) => {
      describe(`${name} #${seed}`, () => {
        const laidOut = strict(model);

        it('drawn by hand: keeps the arrangement and crosses no more than before', () => {
          const drawn = jitter(laidOut, seed);
          const result = tidy(drawn);
          hardRulesAndNoDiagonals(result);
          expect(arrangementKept(drawn, result)).toBeGreaterThanOrEqual(0.98);
          expect(total(result, 'crossings')).toBeLessThanOrEqual(total(drawn, 'crossings'));
          unchangedByASecondTidy(result);
        });

        it('clicked together at random: rules hold, no diagonal lines, most of the arrangement stays', () => {
          const wild = scramble(laidOut, seed);
          const result = tidy(wild);
          hardRulesAndNoDiagonals(result);
          const kept = arrangementKept(wild, result);
          expect(kept, `kept ${kept.toFixed(3)}`).toBeGreaterThanOrEqual(0.8);
          unchangedByASecondTidy(result);
        });
      });
    });
  });

  it('only lays out the processes asked for', () => {
    const { model } = corpus.find((c) => c.name === 'Temperieren');
    const drawn = jitter(strict(model), 3);
    const [first, second] = drawn.filter((entry) => entry.process);
    const result = layoutImportData(drawn, { mode: 'tidy', processes: [first.process.id] });
    expect(result.report.find((r) => r.process === second.process.id).mode).toBe('unchanged');
    expect(result.report.find((r) => r.process === first.process.id).mode).toBe('tidy');
    const untouched = result.data.find((entry) => entry.process && entry.process.id === second.process.id);
    expect(untouched.elementVisualInformation).toEqual(second.elementVisualInformation);
  });
});
