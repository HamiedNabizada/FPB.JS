// tests/unit/lessons/lessons.test.js
//
// The checks of the seven lessons (037): for every step a model that meets
// the column "Erledigt, wenn" of the spec, and one just beside it.
import { describe, it, expect } from 'vitest';

import { LESSONS } from '../../../app/fpb/lessons/content.js';
import { progressOf } from '../../../app/fpb/lessons/progress.js';
import { createView } from '../../../app/fpb/lessons/view.js';
import { buildModel } from '../../../app/fpb/lessons/buildModel.js';
import { NAMES } from '../../../app/fpb/lessons/names.js';
import {
  german, english, product, energy, information, operator, resource, connect, process, decompose,
  UPPER, BOTTOM, INSIDE, ABOVE
} from './shapes.js';

const lesson = (id) => LESSONS.find((l) => l.id === id);
const OPENED = { checkOpened: true };

/** The ticks of `id` for the model: processes (entry point first) and the layer on the canvas */
function ticks(id, processes, current = processes[0], state = OPENED) {
  return progressOf(lesson(id), createView(processes, current, german), state).done;
}

// --- lesson 1 ---------------------------------------------------------------

function io(change = {}) {
  const raw = product(change.rawName || 'Rohteil', ...(change.raw || [UPPER.x, UPPER.y]));
  const drill = operator(change.drillName || 'Bohren', ...(change.drill || [225, 200]));
  const part = product('Bauteil', ...(change.part || [BOTTOM.x, BOTTOM.y]));
  const flows = [connect('fpb:Flow', raw, drill)];
  if (!change.noOutFlow) {
    flows.push(connect('fpb:Flow', drill, part));
  }
  const inner = [raw, drill, part, ...flows];
  const p = change.noLimit ? process([], inner, { limit: false }) : process(inner);
  return { p, raw, drill, part };
}

describe('the lessons', () => {

  it('are seven, in the order of the spec', () => {
    expect(LESSONS.map((l) => l.id)).toEqual(['io', 'energy-information', 'resource', 'steps', 'branching', 'decomposition', 'errors']);
    expect(LESSONS.map((l) => l.steps.length)).toEqual([5, 3, 2, 3, 2, 4, 4]);
    expect(LESSONS.map((l) => l.order)).toEqual(['sequence', 'sequence', 'sequence', 'sequence', 'sequence', 'sequence', 'any']);
  });

  it('speak German as the spec writes it', () => {
    expect(german(lesson('io').title)).toBe('Eingang und Ausgang');
    expect(german(lesson('io').steps[2].text)).toBe('Produkt „Rohteil“ auf den oberen Rand legen');
    expect(german(lesson('branching').steps[0].hint)).toBe('Bohren anklicken und im Menü den parallelen Fluss wählen. „Typ ändern“ am Fluss wechselt später.');
    expect(german(lesson('errors').outro)).toBe('Die Modellprüfung kennt noch mehr Regeln und prüft bei jeder Änderung mit. Alle Lektionen sind erledigt.');
    LESSONS.forEach((l) => {
      [l.title, l.intro, l.outro, ...l.steps.flatMap((s) => [s.text, s.hint])].forEach((text) => {
        expect(typeof text).toBe('string');
        expect(german(text), text).not.toBe(text);
      });
    });
  });

  it('show tools that have a fixed place', () => {
    expect(lesson('io').steps.map((s) => s.show)).toEqual([
      '.djs-palette .entry[data-action="fpb-systemlimit"]',
      '.djs-palette .entry[data-action="fpb-processoperator"]',
      '.djs-palette .entry[data-action="fpb-product"]',
      '.djs-palette .entry[data-action="fpb-product"]',
      null
    ]);
    expect(lesson('energy-information').steps[1].show).toBe('.djs-palette .entry[data-action="fpb-information"]');
    expect(lesson('resource').steps[0].show).toBe('.djs-palette .entry[data-action="fpb-technicalresource"]');
    expect(lesson('decomposition').steps[3].show).toBe('.fpb-breadcrumbs');
    expect(lesson('errors').steps[0].show).toBe('#openValidationButton');
  });

  it('bring start models with the names their steps ask for', () => {
    expect(lesson('io').start).toBe(null);
    LESSONS.filter((l) => l.start).forEach((l) => {
      const model = buildModel(l.start, german);
      expect(model[0].name, l.id).toBe(german(l.title));
      l.start.nodes.forEach((node) => expect(Object.values(NAMES), l.id).toContain(node.name));
    });
  });

  const node = (id, key) => lesson(id).start.nodes.find((n) => n.key === key);

  it('lesson 5: the flow from drilling to the chips keeps clear of inspecting', () => {
    // the flow leaves drilling at its centre (operators are 150 wide)
    const drillCentre = node('branching', 'drill').x + 75;
    const inspectRight = node('branching', 'inspect').x + 150;
    expect(drillCentre - inspectRight).toBeGreaterThanOrEqual(40);
  });

  it('lesson 7: the drilling machine leaves to the left, away from the list of the model check', () => {
    const machine = node('errors', 'machine');
    const drill = node('errors', 'drill');
    expect(machine.x + 150).toBeLessThanOrEqual(drill.x);
    expect(german(lesson('errors').steps[2].hint)).toMatch(/^Links ist Platz/);
  });
});

describe('lesson 1, input and output', () => {

  it('ticks every step for the finished model', () => {
    expect(ticks('io', [io().p])).toEqual([true, true, true, true, true]);
  });

  it('wants a system limit', () => {
    expect(ticks('io', [io({ noLimit: true }).p])[0]).toBe(false);
  });

  it('wants the operator named Bohren inside the limit', () => {
    expect(ticks('io', [io({ drillName: 'Fräsen' }).p]).slice(1)).toEqual([false, false, false, false]);
    expect(ticks('io', [io({ drill: [600, 200] }).p])[1]).toBe(false);
  });

  it('does not take an operator that sticks out of the limit', () => {
    expect(ticks('io', [io({ drill: [400, 200] }).p])[1]).toBe(false);
  });

  it('wants the raw part on the upper border and stops counting after an open step', () => {
    expect(ticks('io', [io({ raw: [INSIDE.x, INSIDE.y] }).p])).toEqual([true, true, false, false, false]);
  });

  it('wants the part on the lower border', () => {
    expect(ticks('io', [io({ part: [INSIDE.x, INSIDE.y] }).p])[3]).toBe(false);
  });

  it('wants both flows', () => {
    expect(ticks('io', [io({ noOutFlow: true }).p])[4]).toBe(false);
  });

  it('knows the English names too', () => {
    const raw = product('Raw part', UPPER.x, UPPER.y);
    const drill = operator('drilling', 225, 200);
    const part = product('Part', BOTTOM.x, BOTTOM.y);
    const p = process([raw, drill, part, connect('fpb:Flow', raw, drill), connect('fpb:Flow', drill, part)]);
    expect(progressOf(lesson('io'), createView([p], p, english), OPENED).finished).toBe(true);
  });
});

// --- lesson 2 ---------------------------------------------------------------

function energyInformation(change = {}) {
  const m = io();
  const power = energy('Strom', ...(change.power || [175, 75]));
  const program = (change.programAsProduct ? product : information)('Bohrprogramm', 375, 75);
  const inner = m.p.businessObject.elementsContainer[0].businessObject.elementsContainer;
  inner.push(power, program, connect('fpb:Flow', power, m.drill));
  if (!change.noProgramFlow) {
    inner.push(connect('fpb:Flow', program, m.drill));
  }
  return m.p;
}

describe('lesson 2, energy and information', () => {

  it('ticks every step for the finished model', () => {
    expect(ticks('energy-information', [energyInformation()])).toEqual([true, true, true]);
  });

  it('wants electricity on the upper border', () => {
    expect(ticks('energy-information', [energyInformation({ power: [INSIDE.x, INSIDE.y] })])[0]).toBe(false);
  });

  it('wants the drilling program as information', () => {
    expect(ticks('energy-information', [energyInformation({ programAsProduct: true })])[1]).toBe(false);
  });

  it('wants both flows into drilling', () => {
    expect(ticks('energy-information', [energyInformation({ noProgramFlow: true })])[2]).toBe(false);
  });
});

// --- lesson 3 ---------------------------------------------------------------

function withResource(change = {}) {
  const raw = product('Rohteil', UPPER.x, UPPER.y);
  const drill = operator('Bohren', 225, 200);
  const part = product('Bauteil', BOTTOM.x, BOTTOM.y);
  const machine = resource('Bohrmaschine', ...(change.machine || [600, 200]));
  const inner = [raw, drill, part, connect('fpb:Flow', raw, drill), connect('fpb:Flow', drill, part)];
  const outer = [machine];
  if (!change.noUsage) {
    outer.push(connect('fpb:Usage', drill, machine));
  }
  return change.machineInside ? process([...inner, machine]) : process(inner, outer);
}

describe('lesson 3, technical resource', () => {

  it('ticks every step for the finished model', () => {
    expect(ticks('resource', [withResource()])).toEqual([true, true]);
  });

  it('wants the drilling machine outside the system limit', () => {
    expect(ticks('resource', [withResource({ machineInside: true, machine: [225, 320] })])[0]).toBe(false);
  });

  it('does not take a drilling machine that overlaps the border', () => {
    expect(ticks('resource', [withResource({ machine: [460, 200] })])[0]).toBe(false);
  });

  it('wants the usage', () => {
    expect(ticks('resource', [withResource({ noUsage: true })])[1]).toBe(false);
  });

  it('takes a usage that points from the machine to the operator', () => {
    const raw = product('Rohteil', UPPER.x, UPPER.y);
    const drill = operator('Bohren', 225, 200);
    const machine = resource('Bohrmaschine', 600, 200);
    const p = process([raw, drill], [machine, connect('fpb:Usage', machine, drill)]);
    expect(ticks('resource', [p])).toEqual([true, true]);
  });
});

// --- lesson 4 ---------------------------------------------------------------

function steps(change = {}) {
  const raw = product('Rohteil', UPPER.x, UPPER.y);
  const drill = operator('Bohren', 225, 150);
  const drilled = product('Gebohrtes Teil', ...(change.drilled || [INSIDE.x, INSIDE.y]));
  const deburr = operator(change.deburrName || 'Entgraten', 225, 360);
  const part = product('Bauteil', BOTTOM.x, BOTTOM.y);
  const inner = [raw, drill, drilled, deburr, part,
    connect('fpb:Flow', raw, drill), connect('fpb:Flow', drill, drilled), connect('fpb:Flow', deburr, part)];
  if (!change.noMiddleFlow) {
    inner.push(connect('fpb:Flow', drilled, deburr));
  }
  return process(inner);
}

describe('lesson 4, several steps', () => {

  it('ticks every step for the finished model', () => {
    expect(ticks('steps', [steps()])).toEqual([true, true, true]);
  });

  it('wants the drilled part inside, not on the border', () => {
    expect(ticks('steps', [steps({ drilled: [BOTTOM.x - 100, BOTTOM.y] })])[0]).toBe(false);
  });

  it('wants the operator named Entgraten', () => {
    expect(ticks('steps', [steps({ deburrName: 'Schleifen' })])[1]).toBe(false);
  });

  it('wants the whole chain', () => {
    expect(ticks('steps', [steps({ noMiddleFlow: true })])[2]).toBe(false);
  });
});

// --- lesson 5 ---------------------------------------------------------------

function branching(change = {}) {
  const raw = product('Rohteil', UPPER.x, UPPER.y);
  const drill = operator('Bohren', 225, 130);
  const part = product('Bauteil', 200, 250);
  const chips = product('Späne', 400, BOTTOM.y);
  const inspect = operator('Prüfen', 150, 330);
  const good = product('Gutteil', 150, BOTTOM.y);
  const scrap = product('Ausschuss', 250, BOTTOM.y);
  const inner = [raw, drill, part, chips, inspect, good, scrap,
    connect('fpb:Flow', raw, drill), connect('fpb:Flow', part, inspect),
    connect('fpb:ParallelFlow', drill, part),
    connect(change.chipsNormal ? 'fpb:Flow' : 'fpb:ParallelFlow', drill, chips),
    connect('fpb:AlternativeFlow', inspect, good),
    connect(change.scrapParallel ? 'fpb:ParallelFlow' : 'fpb:AlternativeFlow', inspect, scrap)];
  return process(inner);
}

describe('lesson 5, parallel or alternative', () => {

  it('ticks every step for the finished model', () => {
    expect(ticks('branching', [branching()])).toEqual([true, true]);
  });

  it('wants both flows from drilling parallel', () => {
    expect(ticks('branching', [branching({ chipsNormal: true })])).toEqual([false, false]);
  });

  it('wants both flows from inspecting alternative', () => {
    expect(ticks('branching', [branching({ scrapParallel: true })])).toEqual([true, false]);
  });
});

// --- lesson 6 ---------------------------------------------------------------

function decomposition(change = {}) {
  const raw = product('Rohteil', UPPER.x, UPPER.y);
  const making = operator('Fertigen', 225, 250);
  const part = product('Bauteil', BOTTOM.x, BOTTOM.y);
  const top = process([raw, making, part, connect('fpb:Flow', raw, making), connect('fpb:Flow', making, part)]);
  if (change.noDecomposition) {
    return { top, current: top };
  }
  const rawCopy = product('Rohteil', UPPER.x, UPPER.y);
  const drill = operator('Bohren', 225, 150);
  const drilled = product('Gebohrtes Teil', INSIDE.x, INSIDE.y);
  const deburr = operator(change.noDeburring ? 'Schleifen' : 'Entgraten', 225, 360);
  const partCopy = product('Bauteil', BOTTOM.x, BOTTOM.y);
  const inner = [rawCopy, drill, drilled, deburr, partCopy,
    connect('fpb:Flow', rawCopy, drill), connect('fpb:Flow', drill, drilled), connect('fpb:Flow', deburr, partCopy)];
  if (!change.noChain) {
    inner.push(connect('fpb:Flow', drilled, deburr));
  }
  const child = decompose(top, making, process(inner));
  return { top, child, current: change.stayDown ? child : top };
}

describe('lesson 6, decomposition', () => {

  const run = (change) => {
    const m = decomposition(change);
    return ticks('decomposition', [m.top, m.child].filter(Boolean), m.current);
  };

  it('ticks every step for the finished model', () => {
    expect(run()).toEqual([true, true, true, true]);
  });

  it('wants a decomposition of Fertigen', () => {
    expect(run({ noDecomposition: true })).toEqual([false, false, false, false]);
  });

  it('wants both operators on the new layer', () => {
    expect(run({ noDeburring: true }).slice(1)).toEqual([false, false, false]);
  });

  it('wants the chain on the new layer', () => {
    expect(run({ noChain: true })).toEqual([true, true, false, false]);
  });

  it('wants the upper layer on the canvas at the end', () => {
    expect(run({ stayDown: true })).toEqual([true, true, true, false]);
  });
});

// --- lesson 7 ---------------------------------------------------------------

function errors(change = {}) {
  const power = change.noPower ? null : energy('Strom', ...(change.power || [175, 75]));
  const raw = product('Rohteil', UPPER.x, UPPER.y);
  const drill = operator('Bohren', 225, 150);
  const machine = change.noMachine ? null : resource('Bohrmaschine', ...(change.machine || [600, 150]));
  const drilled = product('Gebohrtes Teil', INSIDE.x, INSIDE.y);
  const part = product('Bauteil', BOTTOM.x, BOTTOM.y);
  const inner = [raw, drill, drilled, part, connect('fpb:Flow', raw, drill), connect('fpb:Flow', drill, drilled)];
  const outer = [];
  if (power) {
    inner.push(power, connect('fpb:Flow', power, drill));
  }
  if (machine) {
    (change.machine ? inner : outer).push(machine, connect('fpb:Usage', drill, machine));
  }
  if (change.direct) {
    inner.push(connect('fpb:Flow', drilled, part));
  } else {
    const deburr = operator('Entgraten', 225, 360);
    inner.push(deburr, connect('fpb:Flow', drilled, deburr), connect('fpb:Flow', deburr, part));
  }
  return process(inner, outer);
}

describe('lesson 7, finding errors', () => {

  it('ticks every step for the repaired model once the check was open', () => {
    const p = errors();
    expect(ticks('errors', [p])).toEqual([true, true, true, true]);
    expect(createView([p], p, german).issues().filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('wants the check opened once', () => {
    expect(ticks('errors', [errors()], undefined, { checkOpened: false })).toEqual([false, true, true, true]);
  });

  it('ticks the steps in any order', () => {
    expect(ticks('errors', [errors({ power: [ABOVE.x, ABOVE.y] })])).toEqual([true, false, true, true]);
  });

  it('wants electricity in the limit and still flowing into drilling', () => {
    expect(ticks('errors', [errors({ noPower: true })])[1]).toBe(false);
  });

  it('wants the drilling machine outside and still in use', () => {
    expect(ticks('errors', [errors({ machine: [225, 280] })])[2]).toBe(false);
    expect(ticks('errors', [errors({ noMachine: true })])[2]).toBe(false);
  });

  it('wants an operator Entgraten between the drilled part and the part', () => {
    expect(ticks('errors', [errors({ direct: true })])[3]).toBe(false);
  });
});

describe('progressOf', () => {

  const fake = (order, results) => ({
    order,
    steps: results.map((result) => ({ done: () => { if (result === 'throw') throw new Error('broken'); return result; } }))
  });
  const view = createView([], null, german);

  it('counts a step in sequence only when the steps before it are done', () => {
    expect(progressOf(fake('sequence', [true, false, true]), view, OPENED)).toEqual({ done: [true, false, false], current: 1, finished: false });
  });

  it('counts each step for itself in any order', () => {
    expect(progressOf(fake('any', [false, true, true]), view, OPENED)).toEqual({ done: [false, true, true], current: 0, finished: false });
  });

  it('is finished when every step is done', () => {
    expect(progressOf(fake('sequence', [true, true]), view, OPENED)).toEqual({ done: [true, true], current: 2, finished: true });
  });

  it('takes a step whose check throws as not done', () => {
    expect(progressOf(fake('sequence', [true, 'throw']), view, OPENED).done).toEqual([true, false]);
  });
});
