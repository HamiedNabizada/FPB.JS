// tests/unit/lessons/view.test.js
import { describe, it, expect } from 'vitest';

import { NAMES, sameName } from '../../../app/fpb/lessons/names.js';
import { createView } from '../../../app/fpb/lessons/view.js';
import {
  english, german, product, energy, operator, resource, connect, process, decompose,
  UPPER, BOTTOM, INSIDE, ABOVE
} from './shapes.js';

describe('sameName', () => {

  it('ignores case and spaces at the edges', () => {
    expect(sameName('  raw PART ', NAMES.RAW_PART, english)).toBe(true);
  });

  it('knows the German name with an English interface and the English one with a German interface', () => {
    expect(sameName('Rohteil', NAMES.RAW_PART, english)).toBe(true);
    expect(sameName('Raw part', NAMES.RAW_PART, german)).toBe(true);
    expect(sameName('gebohrtes teil', NAMES.DRILLED_PART, german)).toBe(true);
  });

  it('refuses another name and an empty one', () => {
    expect(sameName('Rohling', NAMES.RAW_PART, german)).toBe(false);
    expect(sameName('', NAMES.RAW_PART, german)).toBe(false);
    expect(sameName(undefined, NAMES.RAW_PART, german)).toBe(false);
  });

  it('has a German entry for every name of the lessons', () => {
    Object.values(NAMES).forEach((key) => {
      expect(german(key), key).not.toBe(key);
    });
  });
});

describe('createView', () => {

  function model() {
    const rohteil = product('Rohteil', UPPER.x, UPPER.y);
    const bohren = operator('Bohren', 225, 250);
    const bauteil = product('Bauteil', BOTTOM.x, BOTTOM.y);
    const innen = product('Gebohrtes Teil', INSIDE.x, INSIDE.y);
    const strom = energy('Strom', ABOVE.x, ABOVE.y);
    const maschine = resource('Bohrmaschine', 600, 250);
    const f1 = connect('fpb:Flow', rohteil, bohren);
    const f2 = connect('fpb:ParallelFlow', bohren, bauteil);
    const u = connect('fpb:Usage', maschine, bohren);
    const p = process([rohteil, bohren, bauteil, innen, strom, f1, f2], [maschine, u]);
    return { p, rohteil, bohren, bauteil, innen, strom, maschine };
  }

  it('finds an element by type and name in the language of either catalog', () => {
    const m = model();
    const view = createView([m.p], m.p, english);
    expect(view.find('fpb:Product', NAMES.RAW_PART)).toBe(m.rohteil);
    expect(view.find('fpb:ProcessOperator', NAMES.DRILLING)).toBe(m.bohren);
    expect(view.find('fpb:TechnicalResource', NAMES.DRILLING_MACHINE)).toBe(m.maschine);
    expect(view.find('fpb:Product', NAMES.DRILLING)).toBe(null);
    expect(view.top).toBe(m.p);
    expect(view.current).toBe(m.p);
  });

  it('tells where a state lies: upper or bottom border, inside, outside', () => {
    const m = model();
    const view = createView([m.p], m.p, german);
    expect(view.place(m.rohteil)).toBe('upper');
    expect(view.place(m.bauteil)).toBe('bottom');
    expect(view.place(m.innen)).toBe('inside');
    expect(view.place(m.strom)).toBe('outside');
    expect(view.place(m.maschine)).toBe('outside');
    expect(view.place(null)).toBe(null);
  });

  it('a state level with the upper border but beside the limit is outside', () => {
    const beside = product('Rohteil', 700, UPPER.y);
    const p = process([beside]);
    expect(createView([p], p, german).place(beside)).toBe('outside');
  });

  it('a resource or operator that crosses the border is neither inside nor outside (B2, B3)', () => {
    const machine = resource('Bohrmaschine', 430, 250);
    const drill = operator('Bohren', 400, 150);
    const p = process([drill], [machine]);
    const view = createView([p], p, german);
    expect(view.place(machine)).toBe('across');
    expect(view.place(drill)).toBe('across');
    expect(view.place(operator('Bohren', 225, 250))).toBe('inside');
    expect(view.place(resource('Bohrmaschine', 600, 250))).toBe('outside');
  });

  it('has no place without a system limit', () => {
    const lone = product('Rohteil', UPPER.x, UPPER.y);
    const p = process([], [lone], { limit: false });
    const view = createView([p], p, german);
    expect(view.limitOf(p)).toBe(null);
    expect(view.place(lone)).toBe(null);
  });

  it('finds flows with and without a type, never a usage as a flow', () => {
    const m = model();
    const view = createView([m.p], m.p, german);
    expect(view.flow(m.rohteil, m.bohren)).toBe(true);
    expect(view.flow(m.bohren, m.rohteil)).toBe(false);
    expect(view.flow(m.bohren, m.bauteil, 'fpb:ParallelFlow')).toBe(true);
    expect(view.flow(m.bohren, m.bauteil, 'fpb:AlternativeFlow')).toBe(false);
    expect(view.flow(m.maschine, m.bohren)).toBe(false);
    expect(view.flow(null, m.bohren)).toBe(false);
  });

  it('finds a usage in either direction', () => {
    const m = model();
    const view = createView([m.p], m.p, german);
    expect(view.usage(m.bohren, m.maschine)).toBe(true);
    expect(view.usage(m.maschine, m.bohren)).toBe(true);
    expect(view.usage(m.rohteil, m.bohren)).toBe(false);
  });

  it('follows a decomposition and looks into its layer', () => {
    const fertigen = operator('Fertigen', 225, 250);
    const top = process([fertigen]);
    const bohren = operator('Bohren', 225, 200);
    const child = decompose(top, fertigen, process([bohren]));
    const view = createView([top, child], child, german);
    expect(view.childOf(fertigen)).toBe(child);
    expect(view.childOf(bohren)).toBe(null);
    expect(view.find('fpb:ProcessOperator', NAMES.DRILLING)).toBe(null);
    expect(view.find('fpb:ProcessOperator', NAMES.DRILLING, child)).toBe(bohren);
    expect(view.current).toBe(child);
  });

  it('runs the model check once per view', () => {
    const m = model();
    const view = createView([m.p], m.p, german);
    const issues = view.issues();
    expect(issues.some((issue) => issue.rule === 'B1' && issue.elementId === m.strom.id)).toBe(true);
    expect(view.issues()).toBe(issues);
  });
});
