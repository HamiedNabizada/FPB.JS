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
 * connected elements moves some of them past elements of other rows (80 to
 * 100 per cent of the relations stay, arranging anew keeps 58 to 100; measured
 * 2026-11-14 after the review, which removed the drawn start positions).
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
          expect(kept, `kept ${kept.toFixed(3)}`).toBeGreaterThanOrEqual(0.75);
          unchangedByASecondTidy(result);
        });
      });
    });
  });

  // Review 2026-11-14 (C1): an element without flows above or below kept its
  // drawn place while the rest moved, and every tidy pushed them further apart.
  it('a state without flows does not push the layer apart', () => {
    const { model } = corpus.find((c) => c.name === 'Temperieren');
    let current = strict(model);
    const entry = current[1];
    const box = entry.elementVisualInformation.find((v) => v.type === 'fpb:SystemLimit');
    entry.elementDataInformation.push({ $type: 'fpb:Product', id: 'lonely', name: 'New state' });
    entry.elementDataInformation.find((d) => d.$type === 'fpb:SystemLimit').elementsContainer.push('lonely');
    entry.elementVisualInformation.push({ id: 'lonely', type: 'fpb:Product', x: box.x + box.width / 2, y: box.y + box.height / 2, width: 50, height: 50 });
    const widths = [];
    for (let i = 0; i < 3; i++) {
      current = tidy(current);
      widths.push(current[1].elementVisualInformation.find((v) => v.type === 'fpb:SystemLimit').width);
    }
    expect(widths[2]).toBeCloseTo(widths[0], 0);
    unchangedByASecondTidy(current);
  });

  it('a row of elements linked side by side stays where it is', () => {
    const { model } = corpus.find((c) => c.name === 'Temperieren');
    const drawn = strict(model);
    // everything inside the child on one row
    const child = drawn[2];
    const box = child.elementVisualInformation.find((v) => v.type === 'fpb:SystemLimit');
    const middle = box.y + box.height / 2;
    child.elementVisualInformation.filter((v) => !v.waypoints && v.type !== 'fpb:SystemLimit').forEach((v) => {
      const cy = v.y + v.height / 2;
      if (Math.abs(cy - box.y) > 30 && Math.abs(cy - box.y - box.height) > 30) {
        v.y = middle - v.height / 2;
      }
    });
    const once = tidy(drawn);
    unchangedByASecondTidy(once);
  });

  // Review 2026-11-14 (I3, M1): lines must not run on top of each other where
  // one arrives at an element and another leaves it, nor a usage on a flow.
  const single = (data, vis, outer = ['sl']) => [
    { $type: 'fpb:Project', entryPoint: 'p' },
    { process: { $type: 'fpb:Process', id: 'p', elementsContainer: outer }, elementDataInformation: data, elementVisualInformation: vis }
  ];
  const limit = (data) => data.push({ $type: 'fpb:SystemLimit', id: 'sl', name: 'P', elementsContainer: data.map((d) => d.id) });

  it('a flow drawn upwards does not run on the lines into and out of its ends', () => {
    // in -> O1 -> S1 -> O2 -> out, O2 -> Rework drawn upwards, Rework -> O1
    const data = [
      { $type: 'fpb:Product', id: 'in', name: 'A' }, { $type: 'fpb:ProcessOperator', id: 'O1', name: 'O1' },
      { $type: 'fpb:Product', id: 'S1', name: 'S1' }, { $type: 'fpb:ProcessOperator', id: 'O2', name: 'O2' },
      { $type: 'fpb:Product', id: 'out', name: 'C' }, { $type: 'fpb:Product', id: 'S0', name: 'Rework' },
      { $type: 'fpb:Flow', id: 'f1', sourceRef: 'in', targetRef: 'O1' }, { $type: 'fpb:Flow', id: 'f2', sourceRef: 'O1', targetRef: 'S1' },
      { $type: 'fpb:Flow', id: 'f3', sourceRef: 'S1', targetRef: 'O2' }, { $type: 'fpb:Flow', id: 'f4', sourceRef: 'O2', targetRef: 'out' },
      { $type: 'fpb:Flow', id: 'f5', sourceRef: 'O2', targetRef: 'S0' }, { $type: 'fpb:Flow', id: 'f6', sourceRef: 'S0', targetRef: 'O1' }
    ];
    limit(data);
    const vis = [
      { id: 'sl', type: 'fpb:SystemLimit', x: 100, y: 100, width: 600, height: 560 },
      { id: 'in', type: 'fpb:Product', x: 175, y: 75, width: 50, height: 50 },
      { id: 'O1', type: 'fpb:ProcessOperator', x: 125, y: 180, width: 150, height: 80 },
      { id: 'S1', type: 'fpb:Product', x: 175, y: 320, width: 50, height: 50 },
      { id: 'S0', type: 'fpb:Product', x: 420, y: 320, width: 50, height: 50 },
      { id: 'O2', type: 'fpb:ProcessOperator', x: 125, y: 440, width: 150, height: 80 },
      { id: 'out', type: 'fpb:Product', x: 175, y: 635, width: 50, height: 50 }
    ];
    const [m] = measureModel(tidy(single(data, vis)));
    expect(m.problems.filter((p) => p.startsWith('opposed') || p.startsWith('shared'))).toEqual([]);
    expect(m.diagonals).toBe(0);
  });

  it('a flow around an element in its row does not run on the line leaving its target', () => {
    // row: O1, X, S; O1 -> S passes X, S -> O3 below
    const data = [
      { $type: 'fpb:Product', id: 'in', name: 'A' }, { $type: 'fpb:Product', id: 'in2', name: 'B' },
      { $type: 'fpb:ProcessOperator', id: 'O1', name: 'O1' }, { $type: 'fpb:ProcessOperator', id: 'X', name: 'X' },
      { $type: 'fpb:Product', id: 'S', name: 'S' }, { $type: 'fpb:ProcessOperator', id: 'O3', name: 'O3' },
      { $type: 'fpb:Product', id: 'out', name: 'C' }, { $type: 'fpb:Product', id: 'out2', name: 'D' },
      { $type: 'fpb:Flow', id: 'f1', sourceRef: 'in', targetRef: 'O1' }, { $type: 'fpb:Flow', id: 'f2', sourceRef: 'O1', targetRef: 'S' },
      { $type: 'fpb:Flow', id: 'f3', sourceRef: 'S', targetRef: 'O3' }, { $type: 'fpb:Flow', id: 'f4', sourceRef: 'O3', targetRef: 'out' },
      { $type: 'fpb:Flow', id: 'f5', sourceRef: 'in2', targetRef: 'X' }, { $type: 'fpb:Flow', id: 'f6', sourceRef: 'X', targetRef: 'out2' }
    ];
    limit(data);
    const vis = [
      { id: 'sl', type: 'fpb:SystemLimit', x: 100, y: 100, width: 800, height: 450 },
      { id: 'in', type: 'fpb:Product', x: 175, y: 75, width: 50, height: 50 }, { id: 'in2', type: 'fpb:Product', x: 400, y: 75, width: 50, height: 50 },
      { id: 'O1', type: 'fpb:ProcessOperator', x: 125, y: 200, width: 150, height: 80 },
      { id: 'X', type: 'fpb:ProcessOperator', x: 350, y: 200, width: 150, height: 80 },
      { id: 'S', type: 'fpb:Product', x: 600, y: 215, width: 50, height: 50 },
      { id: 'O3', type: 'fpb:ProcessOperator', x: 550, y: 360, width: 150, height: 80 },
      { id: 'out', type: 'fpb:Product', x: 600, y: 525, width: 50, height: 50 }, { id: 'out2', type: 'fpb:Product', x: 400, y: 525, width: 50, height: 50 }
    ];
    const [m] = measureModel(tidy(single(data, vis)));
    expect(m.problems.filter((p) => p.startsWith('opposed') || p.startsWith('shared'))).toEqual([]);
  });

  it('a usage line does not run on a flow to the neighbor in the row', () => {
    // row: O1 -> S side by side; O1 uses a machine drawn on the right
    const data = [
      { $type: 'fpb:Product', id: 'in', name: 'A' }, { $type: 'fpb:ProcessOperator', id: 'O1', name: 'O1' },
      { $type: 'fpb:Product', id: 'S', name: 'S' }, { $type: 'fpb:ProcessOperator', id: 'O3', name: 'O3' },
      { $type: 'fpb:Product', id: 'out', name: 'C' },
      { $type: 'fpb:Flow', id: 'f1', sourceRef: 'in', targetRef: 'O1' }, { $type: 'fpb:Flow', id: 'f2', sourceRef: 'O1', targetRef: 'S' },
      { $type: 'fpb:Flow', id: 'f3', sourceRef: 'S', targetRef: 'O3' }, { $type: 'fpb:Flow', id: 'f4', sourceRef: 'O3', targetRef: 'out' }
    ];
    limit(data);
    data.push({ $type: 'fpb:TechnicalResource', id: 'R', name: 'Machine' }, { $type: 'fpb:Usage', id: 'u1', sourceRef: 'O1', targetRef: 'R' });
    const vis = [
      { id: 'sl', type: 'fpb:SystemLimit', x: 100, y: 100, width: 600, height: 450 },
      { id: 'in', type: 'fpb:Product', x: 175, y: 75, width: 50, height: 50 },
      { id: 'O1', type: 'fpb:ProcessOperator', x: 125, y: 200, width: 150, height: 80 },
      { id: 'S', type: 'fpb:Product', x: 400, y: 215, width: 50, height: 50 },
      { id: 'O3', type: 'fpb:ProcessOperator', x: 350, y: 360, width: 150, height: 80 },
      { id: 'out', type: 'fpb:Product', x: 400, y: 525, width: 50, height: 50 },
      { id: 'R', type: 'fpb:TechnicalResource', x: 800, y: 200, width: 150, height: 80 }
    ];
    const [m] = measureModel(tidy(single(data, vis, ['sl', 'R', 'u1'])));
    expect(m.problems.filter((p) => p.startsWith('opposed') || p.startsWith('shared') || p.startsWith('line '))).toEqual([]);
  });

  // Review 2026-11-14 (M2): the editor counts a state as on the border by its
  // height alone (checkIfOnSystemBorder); tidying must not pull it inside.
  it('a boundary state beside the system limit at the height of its edge stays on that edge', () => {
    const { model } = corpus.find((c) => c.name === 'Temperieren');
    const drawn = strict(model);
    const child = drawn[2];
    const box = child.elementVisualInformation.find((v) => v.type === 'fpb:SystemLimit');
    const onTop = child.elementVisualInformation
      .filter((v) => ['fpb:Product', 'fpb:Energy', 'fpb:Information'].includes(v.type) && Math.abs(v.y + v.height / 2 - box.y) <= 30)
      .sort((a, b) => b.x - a.x)[0];
    onTop.x = box.x + box.width + 150;
    const result = tidy(drawn);
    const after = result[2].elementVisualInformation;
    const limitAfter = after.find((v) => v.type === 'fpb:SystemLimit');
    const state = after.find((v) => v.id === onTop.id);
    expect(Math.abs(state.y + state.height / 2 - limitAfter.y)).toBeLessThanOrEqual(30);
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
