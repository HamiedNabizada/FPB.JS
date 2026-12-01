// tests/unit/clipboard/systemClipboard.test.js
//
// The copy of FPB.js as text for the clipboard of the system (040), so that
// another tab can paste it.
import { describe, it, expect } from 'vitest';

import { toPayload, parsePayload, toPlain } from '../../../app/fpb/clipboard/systemClipboard.js';
import createModdle from '../../../app/fpb/fpb-moddle/lib/simple.js';
import { cloneModdle } from '../../../app/fpb/help/moddleClone.js';

describe('the copy as text, with the real business objects (final review of 040)', () => {
  const moddle = createModdle();
  const factory = { create: (type, attrs) => moddle.create(type, attrs) };

  function realCopy() {
    const identification = moddle.create('fpb:Identification', { shortName: 'Raw part', versionNumber: '1' });
    const characteristic = moddle.create('fpbch:Characteristics', {
      descriptiveElement: moddle.create('fpbch:DescriptiveElement', { valueDeterminationProcess: 'measured' }),
      relationalElement: moddle.create('fpbch:RelationalElement', { view: 'x' })
    });
    return {
      id: 'r1', left: 0, top: 0, pastes: 0,
      shapes: [{ type: 'fpb:Product', dx: 0, dy: 0, width: 50, height: 50, name: 'Raw part', identification, characteristics: [characteristic] }],
      connections: []
    };
  }

  it('carries characteristics, which are of the package fpbch', () => {
    const back = parsePayload(toPayload(realCopy()));
    expect(back).not.toBe(null);
    const characteristics = cloneModdle(factory, back.shapes[0].characteristics);
    expect(characteristics[0].$type).toBe('fpbch:Characteristics');
    expect(characteristics[0].descriptiveElement.valueDeterminationProcess).toBe('measured');
    expect(cloneModdle(factory, back.shapes[0].identification).$type).toBe('fpb:Identification');
  });

  it('takes no type the business objects do not know, nor the wrong one in a slot', () => {
    const bogus = JSON.parse(toPayload(realCopy()));
    bogus.shapes[0].characteristics[0].$type = 'fpb:Bogus';
    expect(parsePayload(JSON.stringify(bogus))).toBe(null);
    const wrongSlot = JSON.parse(toPayload(realCopy()));
    wrongSlot.shapes[0].identification = { $type: 'fpb:SystemLimit' };
    expect(parsePayload(JSON.stringify(wrongSlot))).toBe(null);
    const list = JSON.parse(toPayload(realCopy()));
    list.shapes[0].identification = [];
    expect(parsePayload(JSON.stringify(list))).toBe(null);
  });

  it('takes no text deeper or longer than a copy can be', () => {
    let deep = { $type: 'fpbch:ValueWithUnit' };
    for (let i = 0; i < 200; i++) {
      deep = { $type: 'fpbch:ValueWithUnit', inner: deep };
    }
    const nested = JSON.parse(toPayload(realCopy()));
    nested.shapes[0].characteristics[0].descriptiveElement = deep;
    expect(parsePayload(JSON.stringify(nested))).toBe(null);
    expect(parsePayload('{' + ' '.repeat(3000000) + '}')).toBe(null);
  });
});

const clipboard = {
  id: 'c1',
  left: 100,
  top: 50,
  pastes: 2,
  shapes: [
    {
      type: 'fpb:Product', dx: 0, dy: 0, width: 50, height: 50, name: 'Raw part',
      identification: { $type: 'fpb:Identification', shortName: 'Raw part', versionNumber: '1' },
      characteristics: [{ $type: 'fpbch:Characteristics', descriptiveElement: { $type: 'fpbch:DescriptiveElement', valueDeterminationProcess: 'm' } }]
    },
    { type: 'fpb:ProcessOperator', dx: 60, dy: 90, width: 150, height: 80, name: 'Drilling', identification: null, characteristics: [] }
  ],
  connections: [{ type: 'fpb:Flow', from: 0, to: 1 }]
};

describe('the copy as text', () => {

  it('goes there and back with names, data and connections', () => {
    const text = toPayload(clipboard);
    expect(typeof text).toBe('string');
    const back = parsePayload(text);
    expect(back.id).toBe('c1');
    expect(back.left).toBe(100);
    expect(back.top).toBe(50);
    expect(back.pastes).toBe(0);
    expect(back.shapes.map((s) => s.name)).toEqual(['Raw part', 'Drilling']);
    expect(back.shapes[0].identification).toEqual({ $type: 'fpb:Identification', shortName: 'Raw part', versionNumber: '1' });
    expect(back.shapes[0].characteristics[0].descriptiveElement.$type).toBe('fpbch:DescriptiveElement');
    expect(back.connections).toEqual([{ type: 'fpb:Flow', from: 0, to: 1 }]);
  });

  it('takes nothing that is not a copy of FPB.js', () => {
    expect(parsePayload('hello')).toBe(null);
    expect(parsePayload('{"a":1}')).toBe(null);
    expect(parsePayload('')).toBe(null);
    expect(parsePayload(null)).toBe(null);
    expect(parsePayload(JSON.stringify({ fpbjs: 'elements', version: 99, shapes: [] }))).toBe(null);
  });

  it('takes no business data of a type outside FPB.js', () => {
    const foreign = JSON.parse(toPayload(clipboard));
    foreign.shapes[0].identification.$type = 'bpmn:Definitions';
    expect(parsePayload(JSON.stringify(foreign))).toBe(null);
  });

  it('takes no element of a type FPB.js does not copy, nor a connection to nowhere', () => {
    const text = JSON.stringify({
      fpbjs: 'elements', version: 1, id: 'x', left: 0, top: 0,
      shapes: [{ type: 'fpb:SystemLimit', dx: 0, dy: 0, width: 10, height: 10 }],
      connections: []
    });
    expect(parsePayload(text)).toBe(null);
    const dangling = JSON.parse(toPayload(clipboard));
    dangling.connections.push({ type: 'fpb:Flow', from: 0, to: 7 });
    expect(parsePayload(JSON.stringify(dangling)).connections).toEqual([{ type: 'fpb:Flow', from: 0, to: 1 }]);
  });

  it('turns business objects into plain data with their type and without references', () => {
    const shared = { $type: 'fpb:Product', id: 'p1' };
    const plain = toPlain({ $type: 'fpb:Identification', shortName: 'a', refObj: shared, list: [{ $type: 'fpb:X', v: 1 }] });
    expect(plain).toEqual({ $type: 'fpb:Identification', shortName: 'a', list: [{ $type: 'fpb:X', v: 1 }] });
  });
});
