// tests/unit/lessons/buildModel.test.js
import { describe, it, expect } from 'vitest';

import { buildModel } from '../../../app/fpb/lessons/buildModel.js';
import { NAMES } from '../../../app/fpb/lessons/names.js';
import { german } from './shapes.js';

const SPEC = {
  name: NAMES.MANUFACTURING,
  limit: { x: 200, y: 100, width: 400, height: 500 },
  nodes: [
    { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 375, y: 75 },
    { key: 'power', type: 'energy', name: NAMES.ELECTRICITY, x: 475, y: 75 },
    { key: 'drill', type: 'operator', name: NAMES.DRILLING, x: 325, y: 220 },
    { key: 'part', type: 'product', name: NAMES.PART, x: 300, y: 575 },
    { key: 'chips', type: 'product', name: NAMES.CHIPS, x: 450, y: 575 },
    { key: 'machine', type: 'resource', name: NAMES.DRILLING_MACHINE, x: 700, y: 220 }
  ],
  flows: [
    { from: 'raw', to: 'drill' },
    { from: 'power', to: 'drill' },
    { from: 'drill', to: 'part', type: 'parallel' },
    { from: 'drill', to: 'chips', type: 'parallel' }
  ],
  usages: [{ operator: 'drill', resource: 'machine' }]
};

const all = (model) => model[1].elementDataInformation;
const byName = (model, name) => all(model).find((d) => d.name === name);
const visual = (model, id) => model[1].elementVisualInformation.find((v) => v.id === id);

describe('buildModel', () => {

  it('builds a project with one process in the format of the importer', () => {
    const model = buildModel(SPEC, german);
    expect(model).toHaveLength(2);
    expect(model[0]).toMatchObject({ $type: 'fpb:Project', name: 'Fertigen', entryPoint: model[1].process.id });
    const p = model[1].process;
    expect(p.$type).toBe('fpb:Process');
    expect(p.parent).toMatchObject({ $type: 'fpb:Project', entryPoint: p.id });
    const limit = all(model).find((d) => d.$type === 'fpb:SystemLimit');
    expect(p.consistsOfSystemLimit).toBe(limit.id);
    expect(visual(model, limit.id)).toMatchObject({ x: 200, y: 100, width: 400, height: 500 });
    expect(limit.name).toBe('Fertigen');
    const named = buildModel({ ...SPEC, limitName: NAMES.DRILLING }, german);
    expect(all(named).find((d) => d.$type === 'fpb:SystemLimit').name).toBe('Bohren');
    expect(named[0].name).toBe('Fertigen');
  });

  it('puts states, operators and flows in the system limit, resources and usages on the process', () => {
    const model = buildModel(SPEC, german);
    const p = model[1].process;
    const limit = all(model).find((d) => d.$type === 'fpb:SystemLimit');
    const ids = (type) => all(model).filter((d) => d.$type === type).map((d) => d.id);
    expect(p.consistsOfStates.sort()).toEqual([...ids('fpb:Product'), ...ids('fpb:Energy')].sort());
    expect(p.consistsOfProcessOperator).toEqual(ids('fpb:ProcessOperator'));
    expect(p.elementsContainer.sort()).toEqual([limit.id, ...ids('fpb:TechnicalResource'), ...ids('fpb:Usage')].sort());
    expect(limit.elementsContainer).toEqual(expect.arrayContaining([...ids('fpb:Product'), ...ids('fpb:ProcessOperator'), ...ids('fpb:ParallelFlow'), ...ids('fpb:Flow')]));
    expect(limit.elementsContainer).not.toContain(ids('fpb:TechnicalResource')[0]);
  });

  it('names the elements in the language of translate, with version and revision', () => {
    const model = buildModel(SPEC, german);
    const raw = byName(model, 'Rohteil');
    expect(raw).toBeTruthy();
    expect(raw.identification).toMatchObject({ uniqueIdent: raw.id, shortName: 'Rohteil', versionNumber: '1', revisionNumber: '0' });
    expect(byName(model, 'Bohrmaschine').$type).toBe('fpb:TechnicalResource');
    expect(byName(model, 'Späne').$type).toBe('fpb:Product');
    expect(visual(model, raw.id)).toMatchObject({ x: 375, y: 75, width: 50, height: 50, type: 'fpb:Product' });
    expect(visual(model, byName(model, 'Bohren').id)).toMatchObject({ width: 150, height: 80 });
  });

  it('gives every element a new id each time', () => {
    const a = buildModel(SPEC, german);
    const b = buildModel(SPEC, german);
    expect(byName(a, 'Rohteil').id).not.toBe(byName(b, 'Rohteil').id);
    expect(byName(a, 'Rohteil').id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('links flows and usages with incoming, outgoing and isAssignedTo', () => {
    const model = buildModel(SPEC, german);
    const raw = byName(model, 'Rohteil');
    const drill = byName(model, 'Bohren');
    const machine = byName(model, 'Bohrmaschine');
    const flow = all(model).find((d) => d.sourceRef === raw.id);
    expect(flow).toMatchObject({ $type: 'fpb:Flow', targetRef: drill.id });
    expect(raw.outgoing).toEqual([flow.id]);
    expect(drill.incoming).toContain(flow.id);
    expect(raw.isAssignedTo).toEqual([drill.id]);
    expect(drill.isAssignedTo).toEqual([machine.id]);
    expect(machine.isAssignedTo).toEqual([drill.id]);
    const usage = all(model).find((d) => d.$type === 'fpb:Usage');
    expect(usage).toMatchObject({ sourceRef: drill.id, targetRef: machine.id });
  });

  it('makes flows of one type from one source partners of a branching', () => {
    const model = buildModel(SPEC, german);
    const [a, b] = all(model).filter((d) => d.$type === 'fpb:ParallelFlow');
    expect(a.inTandemWith).toEqual([b.id]);
    expect(b.inTandemWith).toEqual([a.id]);
  });

  it('routes a flow from the bottom of the source to the top of the target', () => {
    const model = buildModel(SPEC, german);
    const raw = byName(model, 'Rohteil');
    const flow = all(model).find((d) => d.sourceRef === raw.id);
    const points = visual(model, flow.id).waypoints;
    expect(points[0]).toMatchObject({ x: 400, y: 125 });
    expect(points[points.length - 1]).toMatchObject({ x: 400, y: 220 });
    const power = byName(model, 'Strom');
    const bent = visual(model, all(model).find((d) => d.sourceRef === power.id).id).waypoints;
    expect(bent).toHaveLength(4);
    expect(bent[0]).toMatchObject({ x: 500, y: 125 });
    expect(bent[1].x).toBe(500);
    expect(bent[1].y).toBe(bent[2].y);
    expect(bent[3]).toMatchObject({ x: 400, y: 220 });
  });

  it('lets a flow enter its target at a given x', () => {
    const spec = { ...SPEC, flows: [{ from: 'power', to: 'drill', toX: 450 }], usages: [] };
    const model = buildModel(spec, german);
    const flow = all(model).find((d) => d.$type === 'fpb:Flow');
    const points = visual(model, flow.id).waypoints;
    expect(points[0]).toMatchObject({ x: 500, y: 125 });
    expect(points[points.length - 1]).toMatchObject({ x: 450, y: 220 });
  });

  it('routes a usage between the sides that face each other', () => {
    const model = buildModel(SPEC, german);
    const usage = all(model).find((d) => d.$type === 'fpb:Usage');
    const points = visual(model, usage.id).waypoints;
    expect(points[0]).toMatchObject({ x: 475, y: 260 });
    expect(points[points.length - 1]).toMatchObject({ x: 700, y: 260 });
  });

  it('draws alternative flows apart, each straight from source to target', () => {
    const spec = {
      ...SPEC,
      flows: [{ from: 'drill', to: 'part', type: 'alternative' }, { from: 'drill', to: 'chips', type: 'alternative' }],
      usages: []
    };
    const model = buildModel(spec, german);
    const flows = all(model).filter((d) => d.$type === 'fpb:AlternativeFlow');
    expect(flows).toHaveLength(2);
    flows.forEach((flow) => {
      expect(visual(model, flow.id).waypoints).toHaveLength(2);
    });
  });
});
