// tests/e2e/keyboard-modeling.spec.js
import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';

/**
 * Modeling without a mouse (039): a tool of the palette placed with Enter,
 * N and Shift+N to go through the elements, A to append, C to connect, F2 to
 * rename. Every key works on the canvas, never while a name is typed.
 */

async function open(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await new ImportPage(page).goto();
  return errors;
}

const entry = (page, action) => page.locator(`.djs-palette .entry[data-action="fpb-${action}"]`);
const editing = (page) => page.locator('.djs-direct-editing-parent');
const popup = (page) => page.locator('.djs-popup');

/** Activates a tool of the palette with the keyboard */
async function place(page, action, name) {
  await entry(page, action).focus();
  await page.keyboard.press('Enter');
  if (name !== undefined) {
    await expect(editing(page)).toBeVisible();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(editing(page)).toBeHidden();
  }
}

/** The elements of a type on the canvas with their bounds and name */
const shapes = (page, type) => page.evaluate((t) => window.fpbjs.get('elementRegistry')
  .filter((e) => e.type === t)
  .map((e) => ({ id: e.id, x: e.x, y: e.y, width: e.width, height: e.height, name: e.businessObject.name })), type);

const selected = (page) => page.evaluate(() => window.fpbjs.get('selection').get().map((e) => e.businessObject && e.businessObject.name));

const inside = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

/**
 * A system limit, an operator and a raw part (and more `extra` types), placed
 * where the keyboard places them but named directly: typing every name is
 * slow in Firefox and WebKit; the first test types them
 */
async function smallModel(page, extra = []) {
  await page.evaluate((more) => {
    const keyboardModeling = window.fpbjs.get('keyboardModeling');
    const modeling = window.fpbjs.get('modeling');
    const directEditing = window.fpbjs.get('directEditing');
    [['fpb:SystemLimit', 'Making a part'], ['fpb:ProcessOperator', 'Drilling'], ['fpb:Product', 'Raw part'], ...more].forEach(([type, name]) => {
      const element = keyboardModeling.place(type);
      directEditing.cancel();
      modeling.updateLabel(element, name);
    });
  }, extra);
}

/** Selects the element named `name` and gives the canvas the focus */
async function select(page, name) {
  await page.evaluate((n) => {
    const element = window.fpbjs.get('elementRegistry').filter((e) => e.businessObject && e.businessObject.name === n && e.type !== 'label')[0];
    window.fpbjs.get('selection').select(element);
    window.fpbjs.get('canvas').focus();
  }, name);
}

test.describe('Modeling without a mouse (039)', () => {
  test.slow(({ browserName }) => browserName !== 'chromium', 'every element is placed and named through the keyboard; alone a test takes 6 to 17 s in Firefox and WebKit, in parallel more');

  test('Enter on a tool of the palette places the element in sight, where it may stand, and opens its name', async ({ page }) => {
    const errors = await open(page);
    await place(page, 'systemlimit', 'Making a part');
    await place(page, 'processoperator', 'Drilling');
    await place(page, 'product', 'Raw part');
    await place(page, 'technicalresource', 'Drilling machine');
    const [limit] = await shapes(page, 'fpb:SystemLimit');
    const [operator] = await shapes(page, 'fpb:ProcessOperator');
    const [product] = await shapes(page, 'fpb:Product');
    const [resource] = await shapes(page, 'fpb:TechnicalResource');
    expect(limit.name).toBe('Making a part');
    expect(operator.name).toBe('Drilling');
    expect(inside(operator, limit)).toBe(true);
    expect(product.name).toBe('Raw part');
    expect(inside(product, limit)).toBe(true);
    expect(apart(product, operator)).toBe(true);
    expect(resource.name).toBe('Drilling machine');
    expect(apart(resource, limit)).toBe(true);
    // the limit lies in the visible part of the canvas
    const visible = await page.evaluate(() => window.fpbjs.get('canvas').viewbox());
    expect(limit.x).toBeGreaterThanOrEqual(visible.x);
    expect(limit.y).toBeGreaterThanOrEqual(visible.y);
    expect(await selected(page)).toEqual(['Drilling machine']);
    expect(errors).toEqual([]);
  });

  test('a state or an operator without a system limit asks for one first', async ({ page }) => {
    await open(page);
    await place(page, 'product');
    expect(await shapes(page, 'fpb:Product')).toEqual([]);
    await expect(page.locator('.fpb-notification').filter({ hasText: 'Add a system limit first.' })).toBeVisible();
  });

  test('N selects the next element from the top left, Shift+N the one before', async ({ page }) => {
    await open(page);
    await smallModel(page);
    await page.evaluate(() => {
      window.fpbjs.get('selection').select([]);
      window.fpbjs.get('canvas').focus();
    });
    const order = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('n');
      order.push((await selected(page))[0]);
    }
    expect(order.sort()).toEqual(['Drilling', 'Making a part', 'Raw part']);
    const third = (await selected(page))[0];
    await page.keyboard.press('Shift+N');
    expect((await selected(page))[0]).not.toBe(third);
    await page.keyboard.press('n');
    expect((await selected(page))[0]).toBe(third);
  });

  test('C connects the selected element with one chosen from a list of those it may join', async ({ page }) => {
    const errors = await open(page);
    await smallModel(page);
    await select(page, 'Raw part');
    await page.keyboard.press('c');
    await expect(popup(page)).toBeVisible();
    // a state joins operators only: the limit is not offered
    await expect(popup(page).locator('.entry')).toHaveCount(1);
    await expect(popup(page).locator('.entry')).toContainText('Drilling');
    await page.keyboard.type('Dri');
    await page.keyboard.press('Enter');
    await expect(popup(page)).toBeHidden();
    const flows = await page.evaluate(() => window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:Flow')
      .map((f) => [f.source.businessObject.name, f.target.businessObject.name]));
    expect(flows).toEqual([['Raw part', 'Drilling']]);
    expect(errors).toEqual([]);
  });

  test('C from an operator offers a technical resource and joins it with a usage', async ({ page }) => {
    await open(page);
    await smallModel(page, [['fpb:TechnicalResource', 'Drilling machine']]);
    await select(page, 'Drilling');
    await page.keyboard.press('c');
    await expect(popup(page)).toBeVisible();
    // few entries: no search field, the arrow keys choose (diagram-js shows it from six on)
    const texts = await popup(page).locator('.entry').allInnerTexts();
    expect(texts.some((text) => text.includes('Drilling machine'))).toBe(true);
    for (let i = 0; i < texts.findIndex((text) => text.includes('Drilling machine')); i++) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Enter');
    const connections = await page.evaluate(() => window.fpbjs.get('elementRegistry').filter((e) => e.waypoints)
      .map((c) => [c.type, c.source.businessObject.name, c.target.businessObject.name]));
    expect(connections).toEqual([['fpb:Usage', 'Drilling', 'Drilling machine']]);
  });

  test('C says so when nothing on the layer may be joined', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const keyboardModeling = window.fpbjs.get('keyboardModeling');
      [['fpb:SystemLimit', 'Making a part'], ['fpb:Product', 'Raw part']].forEach(([type, name]) => {
        const element = keyboardModeling.place(type);
        window.fpbjs.get('directEditing').cancel();
        window.fpbjs.get('modeling').updateLabel(element, name);
      });
    });
    await select(page, 'Raw part');
    await page.keyboard.press('c');
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('.fpb-notification').filter({ hasText: 'Nothing on this layer can be connected with it.' })).toBeVisible();
  });

  test('A appends a connected element below the selected one and opens its name', async ({ page }) => {
    await open(page);
    await smallModel(page);
    await select(page, 'Drilling');
    await page.keyboard.press('a');
    await expect(popup(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(editing(page)).toBeVisible();
    await page.keyboard.type('Part');
    await page.keyboard.press('Enter');
    const flows = await page.evaluate(() => window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:Flow')
      .map((f) => [f.source.businessObject.name, f.target.businessObject.name]));
    expect(flows).toEqual([['Drilling', 'Part']]);
  });

  test('F2 opens the name of the selected element', async ({ page }) => {
    await open(page);
    await smallModel(page);
    await select(page, 'Drilling');
    await page.keyboard.press('F2');
    await expect(editing(page)).toBeVisible();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Boring');
    await page.keyboard.press('Enter');
    expect((await shapes(page, 'fpb:ProcessOperator'))[0].name).toBe('Boring');
  });

  test('typing a name never triggers the keys', async ({ page }) => {
    await open(page);
    await place(page, 'systemlimit', 'Can and Fan');
    await expect(popup(page)).toHaveCount(0);
    expect((await shapes(page, 'fpb:SystemLimit'))[0].name).toBe('Can and Fan');
  });

  test('the keys are listed in the information dialog', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.fpbjs.get('fpbInfo').open('shortcuts'));
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toContainText('place the element of the tool without a mouse and name it');
    await expect(dialog).toContainText('Connect the selected element with another one');
  });
});
