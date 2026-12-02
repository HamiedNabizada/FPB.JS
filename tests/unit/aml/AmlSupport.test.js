// tests/unit/aml/AmlSupport.test.js
import { describe, it, expect, vi } from 'vitest';
import EventBus from 'diagram-js/lib/core/EventBus';

// the real bus: the order of the listeners (priorities) is what counts here
vi.unmock('diagram-js/lib/core/EventBus');

import AmlSupport from '../../../app/fpb/aml/AmlSupport.js';

/**
 * The kept AML file follows the model: an import replaces it, but only an
 * import that goes through. The importer refuses invalid content while
 * FPBJS.import runs (import.error) and keeps the model it had (B15).
 */
const datei = (name) => ({ text: '<CAEXFile/>', fileName: name + '.aml', hierarchyId: null, hierarchyName: null });

function aufbauen() {
  const eventBus = new EventBus();
  const aml = new AmlSupport(eventBus, {});
  // nachgestellter Importer: lehnt ab, solange `ablehnen` gesetzt ist
  const importer = { ablehnen: false };
  eventBus.on('FPBJS.import', () => {
    if (importer.ablehnen) {
      eventBus.fire('import.error', { message: 'Invalid import data structure' });
    } else {
      eventBus.fire('import.done', {});
    }
  });
  return { eventBus, aml, importer };
}

describe('AmlSupport', () => {

  it('exports into a kept UTF-16 file a UTF-8 document that reads back (B29)', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const { CAEXDocument } = await import('amlengine-js');
    const { findFpdInstanceHierarchies, convertCaexToFpbJson } = await import('../../../app/fpb/aml/mapper/CaexToFpbJson.js');
    const examples = path.join(__dirname, '..', '..', '..', 'app', 'examples');
    const name = fs.readdirSync(examples).find((f) => f.startsWith('Showcase-A'));
    const utf8 = fs.readFileSync(path.join(examples, name), 'utf8');
    const utf16 = '\uFEFF' + utf8.replace(/^\uFEFF?<\?xml([^>]*)encoding="[^"]*"/i, '<?xml$1encoding="utf-16"');
    const read = (text) => {
      const doc = CAEXDocument.loadFromString(text);
      return JSON.parse(convertCaexToFpbJson(doc, findFpdInstanceHierarchies(doc)[0]).value);
    };
    const model = read(utf8);

    const eventBus = new EventBus();
    const aml = new AmlSupport(eventBus, { getProcesses: () => model, newModel() {} }, (text) => text);
    eventBus.on('FPBJS.import', () => eventBus.fire('import.done', {}));
    await aml.importAml(utf16, { fileName: 'plant.aml' });

    const result = await aml.exportAml();
    expect(Array.from(result.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(result.text).toMatch(/^<\?xml[^>]*encoding="utf-8"/i);
    expect(read(result.text).filter((e) => e.process).length).toBe(model.filter((e) => e.process).length);
  });

  it('an AML import keeps its file, an ordinary import drops it', () => {
    const { eventBus, aml } = aufbauen();
    const anlage = datei('Anlage');

    eventBus.fire('FPBJS.import', { data: [], amlSource: anlage });
    expect(aml.getSource()).toBe(anlage);

    eventBus.fire('FPBJS.import', { data: [] });
    expect(aml.getSource()).toBe(null);
  });

  it('a refused import keeps the file of the model that stays', () => {
    const { eventBus, aml, importer } = aufbauen();
    const anlage = datei('Anlage');
    eventBus.fire('FPBJS.import', { data: [], amlSource: anlage });

    importer.ablehnen = true;
    eventBus.fire('FPBJS.import', { data: [{ kaputt: true }] });
    expect(aml.getSource()).toBe(anlage);

    eventBus.fire('FPBJS.import', { data: [{ kaputt: true }], amlSource: datei('Andere') });
    expect(aml.getSource()).toBe(anlage);
  });

  it('tells the panels when a refused import brings the old file back', () => {
    const { eventBus, aml, importer } = aufbauen();
    const anlage = datei('Anlage');
    eventBus.fire('FPBJS.import', { data: [], amlSource: anlage });

    const gemeldet = [];
    eventBus.on('aml.sourceChanged', (event) => gemeldet.push(event.source));
    importer.ablehnen = true;
    eventBus.fire('FPBJS.import', { data: [{ kaputt: true }] });

    expect(gemeldet[gemeldet.length - 1]).toBe(anlage);
    expect(aml.getSource()).toBe(anlage);
  });
});
