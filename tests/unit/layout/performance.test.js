// tests/unit/layout/performance.test.js
import { describe, it, expect } from 'vitest';

import { layoutImportData } from '../../../app/fpb/layout/AutoLayout';
import { makeModel } from './generate';

/**
 * The layouter runs on the UI thread, on import and on a click on Arrange.
 * Before the rework of 010a a layer of 60 operators, 150 states and 30
 * resources took about 0.1 s; the first rework took 5 to 7 s (review
 * 2026-11-14), now about 0.25 s (80 operators: 31 s, now about 0.6 s). The
 * limits leave room for slow machines and a busy test run.
 */

const time = (fn) => {
  const start = performance.now();
  const result = fn();
  return [performance.now() - start, result];
};

describe('layout timing', () => {

  it('arranges a large layer anew in under a second', () => {
    const model = makeModel({ ops: 60, states: 150, resources: 30 });
    const [ms] = time(() => layoutImportData(model, { mode: 'all' }));
    expect(ms).toBeLessThan(1000);
  });

  it('tidies a small layer quickly even when its decomposed layers are large', () => {
    // a small top layer whose three operators are decomposed into large layers without positions
    const root = makeModel({ ops: 3, states: 6, resources: 1, name: 'Top' });
    const top = root[1];
    const entries = [root[0], top];
    for (let c = 0; c < 3; c++) {
      const big = makeModel({ ops: 30, states: 75, resources: 10, seed: c + 2, name: 'Part ' + c })[1];
      const id = 'child' + c;
      const prefix = (value) => (typeof value === 'string' ? id + '_' + value : value);
      big.process = { $type: 'fpb:Process', id, elementsContainer: big.process.elementsContainer.map(prefix), isDecomposedProcessOperator: 'op' + c, parent: 'proc' };
      big.elementDataInformation = big.elementDataInformation.map((item) => ({
        ...item,
        id: prefix(item.id),
        sourceRef: prefix(item.sourceRef),
        targetRef: prefix(item.targetRef),
        elementsContainer: item.elementsContainer && item.elementsContainer.map(prefix)
      }));
      top.elementDataInformation.find((item) => item.id === 'op' + c).decomposedView = id;
      entries.push(big);
    }
    const laidOut = layoutImportData(entries, { mode: 'all', processes: ['proc'] }).data;
    const [ms] = time(() => layoutImportData(laidOut, { mode: 'tidy', processes: ['proc'] }));
    expect(ms).toBeLessThan(300);
  });
});
