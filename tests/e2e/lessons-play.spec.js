// tests/e2e/lessons-play.spec.js
import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';
import { ModelerPage } from './pages/ModelerPage';

/**
 * Every lesson of 037 played through in the browser, as a student would:
 * tools from the palette, connections from the context pad, names by
 * double click. After each step its tick is checked.
 */

const CARD = '.fpb-lesson';
const KICKER = `${CARD} .fpb-lesson-kicker`;
const STEP = (n) => `${CARD} .fpb-lesson-steps > li:nth-child(${n})`;

async function begin(page, index) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await new ImportPage(page).goto();
  expect(await page.evaluate((i) => window.fpbjs.get('fpbLessons').start(i), index)).toBe(true);
  await expect(page.locator(CARD)).toBeVisible();
  return { errors, modeler: new ModelerPage(page) };
}

/** The canvas point of the model point x, y */
const at = (page, x, y) => page.evaluate((p) => {
  const vb = window.fpbjs.get('canvas').viewbox();
  return { x: Math.round((p.x - vb.x) * vb.scale), y: Math.round((p.y - vb.y) * vb.scale) };
}, { x, y });

/** Bounds of the element of `type` named `name` on the canvas (model coordinates) */
const bounds = (page, type, name) => page.evaluate(({ type, name }) => {
  const element = window.fpbjs.get('elementRegistry').filter((e) => e.type === type
    && (name === undefined || (e.businessObject && e.businessObject.name === name)))[0];
  return element ? { x: element.x, y: element.y, width: element.width, height: element.height } : null;
}, { type, name });

/** The canvas point at the centre of an element */
async function centre(page, type, name) {
  const b = await bounds(page, type, name);
  expect(b, `${type} ${name}`).toBeTruthy();
  return at(page, b.x + b.width / 2, b.y + b.height / 2);
}

async function ticked(page, step, kicker) {
  await expect(page.locator(STEP(step))).toHaveClass(/is-done/);
  if (kicker) {
    await expect(page.locator(KICKER)).toHaveText(kicker);
  }
}

/** Findings of the model check by severity */
const findings = (page) => page.evaluate(() => {
  const issues = window.fpbjs.get('fpbValidation').run();
  const of = (severity) => issues.filter((i) => i.severity === severity).map((i) => i.rule).sort();
  return { errors: of('error'), warnings: of('warning') };
});

/** No two shapes of the start model overlap (labels and the system limit aside) */
const overlaps = (page) => page.evaluate(() => {
  const shapes = window.fpbjs.get('elementRegistry').filter((e) => !e.waypoints && e.type !== 'label'
    && e.type !== 'fpb:SystemLimit' && e.type !== 'fpb:Process' && e.parent);
  const hits = [];
  shapes.forEach((a, i) => shapes.slice(i + 1).forEach((b) => {
    if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
      hits.push(a.businessObject.name + ' / ' + b.businessObject.name);
    }
  }));
  return hits;
});

async function place(modeler, page, kind, x, y, name) {
  const point = await at(page, x, y);
  await modeler[`create${kind}`](point);
  await modeler.renameElementAt(point, name);
  return point;
}

test.describe('Every lesson played through', () => {

  test('lesson 1: input and output', async ({ page }) => {
    const { errors, modeler } = await begin(page, 0);
    await modeler.createSystemLimit(await at(page, 760, 420));
    await ticked(page, 1, 'Lesson 1 of 7 · Step 2 of 5');
    const limit = await bounds(page, 'fpb:SystemLimit');
    const cx = limit.x + limit.width / 2;
    await place(modeler, page, 'ProcessOperator', cx, limit.y + limit.height / 2, 'Drilling');
    await ticked(page, 2);
    await place(modeler, page, 'Product', cx, limit.y, 'Raw part');
    await ticked(page, 3);
    await place(modeler, page, 'Product', cx, limit.y + limit.height, 'Part');
    await ticked(page, 4);
    await modeler.connectWithFlow(await centre(page, 'fpb:Product', 'Raw part'), await centre(page, 'fpb:ProcessOperator', 'Drilling'));
    await modeler.connectWithFlow(await centre(page, 'fpb:ProcessOperator', 'Drilling'), await centre(page, 'fpb:Product', 'Part'));
    await ticked(page, 5, 'Lesson 1 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 2: energy and information', async ({ page }) => {
    const { errors, modeler } = await begin(page, 1);
    expect((await findings(page)).errors).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
    await place(modeler, page, 'Energy', 500, 100, 'Electricity');
    await ticked(page, 1);
    await place(modeler, page, 'Information', 790, 100, 'Drilling program');
    await ticked(page, 2);
    const drill = await centre(page, 'fpb:ProcessOperator', 'Drilling');
    await modeler.connectWithFlow(await centre(page, 'fpb:Energy', 'Electricity'), drill);
    await modeler.connectWithFlow(await centre(page, 'fpb:Information', 'Drilling program'), drill);
    await ticked(page, 3, 'Lesson 2 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 3: technical resource', async ({ page }) => {
    const { errors, modeler } = await begin(page, 2);
    expect((await findings(page)).errors).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
    const machine = await place(modeler, page, 'TechnicalResource', 1000, 280, 'Drilling machine');
    await ticked(page, 1);
    await modeler.connectWithUsage(await centre(page, 'fpb:ProcessOperator', 'Drilling'), machine);
    await ticked(page, 2, 'Lesson 3 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 4: several steps', async ({ page }) => {
    const { errors, modeler } = await begin(page, 3);
    expect((await findings(page)).errors).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
    const drilled = await place(modeler, page, 'Product', 650, 345, 'Drilled part');
    await ticked(page, 1);
    const deburr = await place(modeler, page, 'ProcessOperator', 650, 470, 'Deburring');
    await ticked(page, 2);
    await modeler.connectWithFlow(await centre(page, 'fpb:ProcessOperator', 'Drilling'), drilled);
    await modeler.connectWithFlow(drilled, deburr);
    await modeler.connectWithFlow(deburr, await centre(page, 'fpb:Product', 'Part'));
    await ticked(page, 3, 'Lesson 4 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 5: parallel or alternative', async ({ page }) => {
    const { errors, modeler } = await begin(page, 4);
    expect((await findings(page)).errors).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
    const drill = await centre(page, 'fpb:ProcessOperator', 'Drilling');
    await modeler.connectElements(drill, 'connect_parallel', await centre(page, 'fpb:Product', 'Part'));
    await modeler.connectElements(drill, 'connect_parallel', await centre(page, 'fpb:Product', 'Chips'));
    await ticked(page, 1);
    const inspect = await centre(page, 'fpb:ProcessOperator', 'Inspecting');
    await modeler.connectElements(inspect, 'connect_alternative', await centre(page, 'fpb:Product', 'Good part'));
    await modeler.connectElements(inspect, 'connect_alternative', await centre(page, 'fpb:Product', 'Scrap'));
    await ticked(page, 2, 'Lesson 5 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 6: decomposition', async ({ page }) => {
    const { errors, modeler } = await begin(page, 5);
    expect((await findings(page)).errors).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
    await modeler.decomposeAt(await centre(page, 'fpb:ProcessOperator', 'Manufacturing'));
    await ticked(page, 1);
    // the new layer: raw part and part already on its system limit
    const raw = await bounds(page, 'fpb:Product', 'Raw part');
    const part = await bounds(page, 'fpb:Product', 'Part');
    expect(raw && part).toBeTruthy();
    const cx = raw.x + raw.width / 2;
    const top = raw.y + raw.height / 2;
    const span = part.y + part.height / 2 - top;
    await place(modeler, page, 'ProcessOperator', cx, top + span * 0.25, 'Drilling');
    await place(modeler, page, 'ProcessOperator', cx, top + span * 0.75, 'Deburring');
    await ticked(page, 2);
    const drilled = await place(modeler, page, 'Product', cx, top + span * 0.5, 'Drilled part');
    const drill = await centre(page, 'fpb:ProcessOperator', 'Drilling');
    const deburr = await centre(page, 'fpb:ProcessOperator', 'Deburring');
    await modeler.connectWithFlow(await centre(page, 'fpb:Product', 'Raw part'), drill);
    await modeler.connectWithFlow(drill, drilled);
    await modeler.connectWithFlow(drilled, deburr);
    await modeler.connectWithFlow(deburr, await centre(page, 'fpb:Product', 'Part'));
    await ticked(page, 3);
    await page.locator('.fpb-breadcrumbs .fpb-breadcrumb').first().click();
    await ticked(page, 4, 'Lesson 6 of 7 · done');
    expect(errors).toEqual([]);
  });

  test('lesson 7: finding errors', async ({ page }) => {
    const { errors, modeler } = await begin(page, 6);
    expect(await findings(page)).toEqual({ errors: ['B1', 'B3', 'C2'], warnings: [] });
    expect(await overlaps(page)).toEqual([]);
    await page.locator('#openValidationButton').click();
    await ticked(page, 1);
    await page.evaluate(() => {
      const registry = window.fpbjs.get('elementRegistry');
      const modeling = window.fpbjs.get('modeling');
      const named = (name) => registry.filter((e) => e.businessObject && e.businessObject.name === name && e.type !== 'label')[0];
      // electricity down onto the upper border (its centre from 25 to 160)
      modeling.moveElements([named('Electricity')], { x: 0, y: 135 });
    });
    await ticked(page, 2);
    await page.evaluate(() => {
      const registry = window.fpbjs.get('elementRegistry');
      const machine = registry.filter((e) => e.type === 'fpb:TechnicalResource')[0];
      // to the left, where the open list of the model check leaves room
      window.fpbjs.get('modeling').moveElements([machine], { x: -320, y: 0 });
    });
    await ticked(page, 3);
    await page.evaluate(() => {
      const registry = window.fpbjs.get('elementRegistry');
      const direct = registry.filter((e) => e.waypoints && e.source.businessObject.name === 'Drilled part')[0];
      window.fpbjs.get('modeling').removeElements([direct]);
    });
    const deburr = await place(modeler, page, 'ProcessOperator', 730, 560, 'Deburring');
    await modeler.connectWithFlow(await centre(page, 'fpb:Product', 'Drilled part'), deburr);
    await modeler.connectWithFlow(deburr, await centre(page, 'fpb:Product', 'Part'));
    await ticked(page, 4, 'Lesson 7 of 7 · done');
    expect((await findings(page)).errors).toEqual([]);
    const list = await page.evaluate(() => window.fpbjs.get('fpbLessons').list());
    expect(list[6].done).toBe(true);
    await expect(page.locator(`${CARD} .fpb-lesson-next`)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
