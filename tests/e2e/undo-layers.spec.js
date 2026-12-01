// tests/e2e/undo-layers.spec.js
import { test, expect } from './support/test';

import { ImportPage } from './pages/ImportPage';
import { install } from './helpers/layerCheck';
import basis from './fixtures/temperieren.json';
import { exportiere, nachIds } from './helpers/modelExport';

/**
 * Undo across layers (043): the history of every layer stays when the layer
 * changes. Ctrl+Z on a layer without steps of its own goes back to the layer
 * of the step before and takes it back there; Ctrl+Y goes forward the same
 * way. Decomposing, composing and confirmed questions still end the history.
 */

const clone = () => JSON.parse(JSON.stringify(basis));

async function start(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  const importer = new ImportPage(page);
  await importer.goto();
  await importer.import(clone());
  await install(page);
  return { importer, errors };
}

const root = (page) => page.evaluate(() => window.fpbjs.get('canvas').getRootElement().id);
const top = (page) => page.evaluate(() => window.fpbjs.getProcesses().find((p) => p && p.process && !p.process.isDecomposedProcessOperator).process.id);

/** A command on the layer on the canvas: renames the element named `from` */
const rename = (page, from, to) => page.evaluate(({ from, to }) => {
  const element = window.fpbjs.get('elementRegistry').filter((e) => e.businessObject && e.businessObject.name === from && e.type !== 'label' && !e.waypoints)[0];
  window.fpbjs.get('modeling').updateLabel(element, to);
}, { from, to });

const names = (page) => page.evaluate(() => window.fpbjs.get('elementRegistry')
  .filter((e) => e.businessObject && e.businessObject.name && e.type !== 'label' && !e.waypoints).map((e) => e.businessObject.name).sort());

/** A key on the canvas, as a user presses it */
async function press(page, key) {
  await page.evaluate(() => window.fpbjs.get('canvas').focus());
  await page.keyboard.press(key);
  await page.waitForTimeout(200);
}

async function toParent(page) {
  await page.evaluate(async () => {
    const child = window.fpbjs.get('canvas').getRootElement();
    window.fpbjs.get('modeling').switchProcess(child.businessObject.parent);
    await new Promise((r) => setTimeout(r, 300));
  });
}

const layersConsistent = (page) => page.evaluate(() => window.__lr.issues());

test.describe('Undo across layers (043)', () => {

  test('Ctrl+Z on a layer without own steps goes back to the layer before and takes back its last step', async ({ page }) => {
    const { importer, errors } = await start(page);
    const topId = await top(page);
    const before = await exportiere(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    await importer.switchToChildLayer();
    expect(await root(page)).not.toBe(topId);

    await press(page, 'Control+z');
    expect(await root(page)).toBe(topId);
    expect(await names(page)).toContain('Prüfen');
    expect(nachIds(await exportiere(page))).toEqual(nachIds(before));
    expect(await layersConsistent(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('Ctrl+Y goes forward again, onto the layer of the step', async ({ page }) => {
    const { importer } = await start(page);
    const topId = await top(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    const renamed = await exportiere(page);
    await importer.switchToChildLayer();
    const childId = await root(page);
    await press(page, 'Control+z');
    expect(await root(page)).toBe(topId);
    // back on the child layer, nothing to redo there: forward to the step
    await importer.switchToChildLayer();
    expect(await root(page)).toBe(childId);
    await press(page, 'Control+y');
    expect(await root(page)).toBe(topId);
    expect(nachIds(await exportiere(page))).toEqual(nachIds(renamed));
  });

  test('steps on two layers go back in reverse order, across both', async ({ page }) => {
    const { importer, errors } = await start(page);
    const topId = await top(page);
    const before = await exportiere(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    await importer.switchToChildLayer();
    const childId = await root(page);
    const childNames = await names(page);
    await rename(page, childNames.find((n) => n !== 'Rohstoff' && n !== 'Warmprodukt') || childNames[0], 'Neu auf der Kind-Ebene');

    await press(page, 'Control+z');
    expect(await root(page)).toBe(childId);
    expect(await names(page)).not.toContain('Neu auf der Kind-Ebene');
    await press(page, 'Control+z');
    expect(await root(page)).toBe(topId);
    expect(nachIds(await exportiere(page))).toEqual(nachIds(before));
    expect(await layersConsistent(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('a new step after going back drops the steps ahead', async ({ page }) => {
    const { importer } = await start(page);
    const topId = await top(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    await importer.switchToChildLayer();
    await press(page, 'Control+z');
    expect(await root(page)).toBe(topId);
    await rename(page, 'Prüfen', 'Testen');
    const now = await exportiere(page);
    await press(page, 'Control+y');
    await press(page, 'Control+y');
    expect(nachIds(await exportiere(page))).toEqual(nachIds(now));
    expect(await root(page)).toBe(topId);
  });

  test('switching back and forth without steps keeps the history', async ({ page }) => {
    const { importer } = await start(page);
    const before = await exportiere(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    for (let i = 0; i < 3; i++) {
      await importer.switchToChildLayer();
      await toParent(page);
    }
    await importer.switchToChildLayer();
    await press(page, 'Control+z');
    expect(nachIds(await exportiere(page))).toEqual(nachIds(before));
    await press(page, 'Control+z');
    expect(nachIds(await exportiere(page))).toEqual(nachIds(before));
  });

  // --- final review of 043: the name labels of states ---

  /** A new named state inside the limit of the layer on the canvas */
  const newState = (page, name) => page.evaluate((n) => {
    const registry = window.fpbjs.get('elementRegistry');
    const limit = registry.filter((e) => e.type === 'fpb:SystemLimit')[0];
    const shape = window.fpbjs.get('elementFactory').createShape({ type: 'fpb:Product' });
    const state = window.fpbjs.get('modeling').createShape(shape, { x: limit.x + 90, y: limit.y + limit.height / 2 }, limit);
    if (n) {
      window.fpbjs.get('modeling').updateLabel(state, n);
    }
    return state.id;
  }, name);

  /** The label of a state: one, on the canvas, under its state, showing `name` */
  const labelOf = (page, id) => page.evaluate((stateId) => {
    const registry = window.fpbjs.get('elementRegistry');
    const state = registry.get(stateId);
    const label = state.labels && state.labels[0];
    const gfx = label && registry.getGraphics(label);
    return {
      count: state.labels ? state.labels.length : 0,
      onCanvas: !!(label && registry.get(label.id) === label),
      text: gfx ? gfx.textContent : null,
      // where the label sits beside its state, rounded
      offset: label ? [Math.round(label.x - state.x), Math.round(label.y - state.y)].join(',') : null
    };
  }, id);

  test('moving a named state on a child layer and taking it back from the parent keeps its label with it', async ({ page }) => {
    const { importer, errors } = await start(page);
    await importer.switchToChildLayer();
    const id = await newState(page, 'Zwischenstand');
    const { offset } = await labelOf(page, id);
    await page.evaluate((stateId) => {
      const state = window.fpbjs.get('elementRegistry').get(stateId);
      window.fpbjs.get('modeling').moveElements([state], { x: 40, y: 0 });
    }, id);
    await toParent(page);
    await press(page, 'Control+z');
    expect(await labelOf(page, id)).toEqual({ count: 1, onCanvas: true, text: 'Zwischenstand', offset });
    // the next move takes the label along, where it belongs
    await page.evaluate((stateId) => {
      const state = window.fpbjs.get('elementRegistry').get(stateId);
      window.fpbjs.get('modeling').moveElements([state], { x: 0, y: 30 });
    }, id);
    expect((await labelOf(page, id)).offset).toBe(offset);
    expect(errors).toEqual([]);
  });

  test('naming a state on a child layer, then undo and redo from the parent, shows the name', async ({ page }) => {
    const { importer, errors } = await start(page);
    await importer.switchToChildLayer();
    const id = await newState(page, null);
    await page.evaluate((stateId) => {
      const state = window.fpbjs.get('elementRegistry').get(stateId);
      window.fpbjs.get('modeling').updateLabel(state, 'Benannt');
    }, id);
    await toParent(page);
    await press(page, 'Control+z');
    await press(page, 'Control+y');
    expect(await labelOf(page, id)).toMatchObject({ count: 1, onCanvas: true, text: 'Benannt' });
    await toParent(page);
    await importer.switchToChildLayer();
    expect(await labelOf(page, id)).toMatchObject({ count: 1, onCanvas: true, text: 'Benannt' });
    expect(errors).toEqual([]);
  });

  test('renaming a state through its label, then undo from the parent, shows the old name', async ({ page }) => {
    const { importer, errors } = await start(page);
    await importer.switchToChildLayer();
    const id = await newState(page, 'Alt');
    await page.evaluate((stateId) => {
      const state = window.fpbjs.get('elementRegistry').get(stateId);
      window.fpbjs.get('modeling').updateLabel(state.labels[0], 'Neu');
    }, id);
    await toParent(page);
    await press(page, 'Control+z');
    expect(await labelOf(page, id)).toMatchObject({ count: 1, onCanvas: true, text: 'Alt' });
    expect(errors).toEqual([]);
  });

  test('a PDF export in between keeps the steps to redo on other layers', async ({ page }) => {
    const { importer } = await start(page);
    const topId = await top(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    await importer.switchToChildLayer();
    const childNames = await names(page);
    await rename(page, childNames.find((n) => n !== 'Rohstoff' && n !== 'Warmprodukt') || childNames[0], 'Neu auf der Kind-Ebene');
    const renamed = await exportiere(page);
    // both taken back: the step of the child layer waits there to be redone
    await press(page, 'Control+z');
    await press(page, 'Control+z');
    expect(await root(page)).toBe(topId);
    // the export passes through every layer and comes back (keepHistory)
    await page.evaluate(async () => {
      const history = window.fpbjs.get('layerUndoBoundary');
      const canvas = window.fpbjs.get('canvas');
      const start = canvas.getRootElement();
      const child = window.fpbjs.getProcesses().find((p) => p && p.process && p.process.isDecomposedProcessOperator);
      await history.keepHistory(async () => {
        window.fpbjs.get('modeling').switchProcess(child.process.isDecomposedProcessOperator.decomposedView, { fpbTransient: true });
        window.fpbjs.get('modeling').switchProcess(start, { fpbTransient: true });
      });
    });
    await press(page, 'Control+y');
    await press(page, 'Control+y');
    expect(nachIds(await exportiere(page))).toEqual(nachIds(renamed));
  });

  test('decomposing still ends the history', async ({ page }) => {
    await start(page);
    await rename(page, 'Prüfen', 'Kontrollieren');
    const renamed = await exportiere(page);
    await page.evaluate(async () => {
      const op = window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:ProcessOperator' && !e.businessObject.decomposedView)[0];
      window.fpbjs.get('modeling').decomposeProcessOperator(op);
      await new Promise((r) => setTimeout(r, 300));
    });
    await press(page, 'Control+z');
    await toParent(page);
    await press(page, 'Control+z');
    const after = await exportiere(page);
    expect(JSON.stringify(after)).not.toEqual(JSON.stringify(renamed).replace('Kontrollieren', 'Prüfen'));
    expect(await names(page)).toContain('Kontrollieren');
  });
});
