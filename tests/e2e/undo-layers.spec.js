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
