// tests/e2e/arrange.spec.js
import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';
import basis from './fixtures/temperieren.json';

/**
 * Arranging a layer (010a): the button in the work group of the toolbar
 * tidies the layer up on the first click (the arrangement stays) and arranges
 * it anew on a second click right after it. Each click is one undo step; the
 * names of the states move with them; any change in between makes the next
 * click tidy again.
 */

async function open(page) {
  await page.setViewportSize({ width: 1500, height: 900 });
  const importer = new ImportPage(page);
  await importer.goto();
  await importer.import(JSON.parse(JSON.stringify(basis)));
}

const button = (page) => page.locator('.fpb-toolbar-group[data-group="work"] #arrangeButton');

/** Shapes and lines of the layer on the canvas, rounded */
const drawing = (page) => page.evaluate(() => {
  const result = {};
  window.fpbjs.get('elementRegistry').forEach((element) => {
    if (!element.parent) {
      return;
    }
    result[element.id] = element.waypoints
      ? element.waypoints.map((p) => [Math.round(p.x), Math.round(p.y)])
      : [Math.round(element.x), Math.round(element.y), Math.round(element.width), Math.round(element.height)];
  });
  return result;
});

/** Move two elements by hand so the layer is no longer tidy */
const disarrange = (page) => page.evaluate(() => {
  const registry = window.fpbjs.get('elementRegistry');
  const modeling = window.fpbjs.get('modeling');
  const byName = (name) => registry.find((e) => e.businessObject && e.businessObject.name === name && e.type !== 'label');
  modeling.moveElements([byName('Erhitzen')], { x: 47, y: 23 });
  modeling.moveElements([byName('Prüfen')], { x: -38, y: 31 });
});

/** Problems of the drawing: lines neither level nor upright, elements on top of each other */
const untidy = (page) => page.evaluate(() => {
  const problems = [];
  const registry = window.fpbjs.get('elementRegistry');
  registry.forEach((element) => {
    if (!element.waypoints || element.type === 'fpb:AlternativeFlow') {
      return;
    }
    element.waypoints.slice(1).forEach((p, i) => {
      const q = element.waypoints[i];
      if (Math.abs(p.x - q.x) > 0.5 && Math.abs(p.y - q.y) > 0.5) {
        problems.push('diagonal ' + element.id);
      }
    });
  });
  const shapes = registry.filter((e) => !e.waypoints && e.parent && e.type !== 'label' && e.type !== 'fpb:SystemLimit');
  shapes.forEach((a, i) => shapes.slice(i + 1).forEach((b) => {
    if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
      problems.push('overlap ' + a.businessObject.name + ' / ' + b.businessObject.name);
    }
  }));
  return problems;
});

/** Upper left corner of the SystemLimit */
const corner = (page) => page.evaluate(() => {
  const limit = window.fpbjs.get('elementRegistry').find((e) => e.type === 'fpb:SystemLimit');
  return [Math.round(limit.x), Math.round(limit.y)];
});

/** Offset of every state name from its state */
const labelOffsets = (page) => page.evaluate(() => {
  const result = {};
  window.fpbjs.get('elementRegistry').filter((e) => e.type === 'label' && e.labelTarget).forEach((label) => {
    result[label.labelTarget.id] = [Math.round(label.x - label.labelTarget.x), Math.round(label.y - label.labelTarget.y)];
  });
  return result;
});

test.describe('Arranging a layer', () => {

  test('the first click tidies up, the second arranges anew, each one undo step', async ({ page }) => {
    await open(page);
    await disarrange(page);
    // moved by hand the layer is untidy, else the checks below prove nothing
    expect((await untidy(page)).length).toBeGreaterThan(0);
    const before = await drawing(page);
    const offsets = await labelOffsets(page);
    const where = await corner(page);
    await expect(button(page)).toHaveAttribute('aria-label', 'Tidy up the layer (the arrangement stays)');

    await button(page).click();
    await expect(page.locator('.fpb-notification', { hasText: 'Layer tidied up. Click again to arrange it anew.' })).toBeVisible();
    expect(await untidy(page)).toEqual([]);
    expect(await labelOffsets(page)).toEqual(offsets);
    // the layer stays where it is on the canvas
    expect(await corner(page)).toEqual(where);
    const tidied = await drawing(page);
    expect(tidied).not.toEqual(before);
    await expect(button(page)).toHaveAttribute('aria-label', 'Arrange the layer anew');

    await button(page).click();
    await expect(page.locator('.fpb-notification', { hasText: 'Layer arranged anew.' })).toBeVisible();
    expect(await untidy(page)).toEqual([]);
    expect(await corner(page)).toEqual(where);
    await expect(button(page)).toHaveAttribute('aria-label', 'Tidy up the layer (the arrangement stays)');

    await page.evaluate(() => window.fpbjs.get('commandStack').undo());
    expect(await drawing(page)).toEqual(tidied);
    await page.evaluate(() => window.fpbjs.get('commandStack').undo());
    expect(await drawing(page)).toEqual(before);
    expect(await labelOffsets(page)).toEqual(offsets);
  });

  test('a change after tidying makes the next click tidy again', async ({ page }) => {
    await open(page);
    await disarrange(page);
    await button(page).click();
    await expect(button(page)).toHaveAttribute('aria-label', 'Arrange the layer anew');
    await disarrange(page);
    await expect(button(page)).toHaveAttribute('aria-label', 'Tidy up the layer (the arrangement stays)');
  });

  // some edits are confirmed in a dialog and do not go through the command stack
  test('an edit confirmed in a dialog after tidying makes the next click tidy again', async ({ page }) => {
    await open(page);
    await disarrange(page);
    await button(page).click();
    await expect(button(page)).toHaveAttribute('aria-label', 'Arrange the layer anew');
    await page.evaluate(() => window.fpbjs.get('eventBus').fire('confirmation.confirmed', { action: 'test' }));
    await expect(button(page)).toHaveAttribute('aria-label', 'Tidy up the layer (the arrangement stays)');
  });

  test('works on the layer shown and leaves the other layers as they are', async ({ page }) => {
    await open(page);
    const child = basis[2].process.id;
    const other = await page.evaluate((id) => {
      const process = window.fpbjs.getProcesses().find((p) => p.process && p.process.id === id);
      return JSON.stringify(process.elementVisualInformation.map((e) => [e.id, e.x, e.y, e.waypoints && e.waypoints.length]));
    }, child);
    await disarrange(page);
    await button(page).click();
    await button(page).click();
    const after = await page.evaluate((id) => {
      window.fpbjs.get('eventBus').fire('dataStore.updateAll', {});
      const process = window.fpbjs.getProcesses().find((p) => p.process && p.process.id === id);
      return JSON.stringify(process.elementVisualInformation.map((e) => [e.id, e.x, e.y, e.waypoints && e.waypoints.length]));
    }, child);
    expect(after).toEqual(other);
  });

  test('is off in read-only mode', async ({ page }) => {
    await open(page);
    await expect(button(page)).toBeEnabled();
    await page.evaluate(() => window.fpbjs.get('readOnly').set(true));
    await expect(button(page)).toBeDisabled();
  });

  test('speaks German', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.fpbjs.get('fpbI18n').set('de'));
    await expect(button(page)).toHaveAttribute('aria-label', 'Ebene aufräumen (Anordnung bleibt)');
  });
});
