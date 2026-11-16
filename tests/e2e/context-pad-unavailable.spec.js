import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';

/**
 * The context pad explains instead of hiding (036, R8): where a connection is
 * not offered because no free target lies below, one grey entry says why.
 */

async function start(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await new ImportPage(page).goto();
  return { errors };
}

/**
 * A system limit with the given shapes inside (centre positions), on an
 * empty canvas; returns the ids by the given names
 */
async function draw(page, shapes) {
  return page.evaluate((list) => {
    const fpb = window.fpbjs;
    const modeling = fpb.get('modeling');
    const limit = modeling.createShape({ type: 'fpb:SystemLimit' }, { x: 500, y: 400 }, fpb.get('canvas').getRootElement());
    const ids = {};
    list.forEach((entry) => {
      const shape = modeling.createShape({ type: entry.type }, { x: entry.x, y: entry.y }, entry.outside ? fpb.get('canvas').getRootElement() : limit);
      ids[entry.name] = shape.id;
    });
    return ids;
  }, shapes);
}

/** Opens the pad of an element; returns its entries */
async function entries(page, id) {
  return page.evaluate((elementId) => {
    const fpb = window.fpbjs;
    const element = fpb.get('elementRegistry').get(elementId);
    fpb.get('selection').select(element);
    fpb.get('contextPad').open(element);
    return Array.from(document.querySelectorAll('.djs-context-pad .entry')).map((e) => ({
      action: e.getAttribute('data-action'),
      label: e.getAttribute('aria-label') || e.getAttribute('title'),
      unavailable: e.classList.contains('fpb-entry-unavailable'),
      disabled: e.getAttribute('aria-disabled')
    }));
  }, id);
}

const connections = (page) => page.evaluate(() => window.fpbjs.get('elementRegistry').filter((e) => !!e.waypoints).length);

test.describe('Context pad: why a connection is not offered (036)', () => {

  test('a state with no free operator below shows one grey entry with the reason', async ({ page }) => {
    const { errors } = await start(page);
    const ids = await draw(page, [{ type: 'fpb:Product', name: 'state', x: 500, y: 380 }]);
    const list = await entries(page, ids.state);
    const grey = list.filter((e) => e.unavailable);
    expect(grey).toHaveLength(1);
    expect(grey[0].label).toContain('No free process operator below this state. The process runs from top to bottom: place one lower down.');
    expect(grey[0].disabled).toBe('true');
    expect(list.some((e) => !e.unavailable && /^connect/.test(e.action || ''))).toBe(false);

    // a click explains and connects nothing
    const before = await connections(page);
    await page.locator('.djs-context-pad .entry.fpb-entry-unavailable').click();
    await expect(page.locator('.fpb-notification', { hasText: 'No free process operator below this state' })).toBeVisible();
    expect(await connections(page)).toBe(before);
    expect(errors).toEqual([]);
  });

  test('an operator with no free state below and no resource shows two grey entries', async ({ page }) => {
    await start(page);
    const ids = await draw(page, [{ type: 'fpb:ProcessOperator', name: 'operator', x: 500, y: 450 }]);
    const grey = (await entries(page, ids.operator)).filter((e) => e.unavailable);
    expect(grey.map((e) => e.label)).toEqual([
      expect.stringContaining('No free state below this operator. The process runs from top to bottom: place one lower down.'),
      expect.stringContaining('No free technical resource. Place one outside the system limit.')
    ]);
  });

  test('with a free target below the entries are as before, none grey', async ({ page }) => {
    await start(page);
    const ids = await draw(page, [
      { type: 'fpb:Product', name: 'state', x: 500, y: 330 },
      { type: 'fpb:ProcessOperator', name: 'operator', x: 500, y: 450 }
    ]);
    const list = await entries(page, ids.state);
    expect(list.filter((e) => e.unavailable)).toHaveLength(0);
    expect(list.filter((e) => /^connect/.test(e.action || ''))).toHaveLength(3);
  });

  test('an output on the lower border of the system limit stays without entry, as before', async ({ page }) => {
    await start(page);
    const ids = await draw(page, [{ type: 'fpb:ProcessOperator', name: 'operator', x: 500, y: 330 }]);
    // a product on the lower border of the system limit
    const output = await page.evaluate(() => {
      const fpb = window.fpbjs;
      const limit = fpb.get('elementRegistry').filter((e) => e.type === 'fpb:SystemLimit')[0];
      const shape = fpb.get('modeling').createShape({ type: 'fpb:Product' }, { x: limit.x + limit.width / 2, y: limit.y + limit.height }, limit);
      return shape.id;
    });
    expect(ids.operator).toBeTruthy();
    const list = await entries(page, output);
    expect(list.filter((e) => e.unavailable)).toHaveLength(0);
  });

  test('the reason in German', async ({ page }) => {
    await start(page);
    await page.evaluate(() => window.fpbjs.get('fpbI18n').set('de'));
    const ids = await draw(page, [{ type: 'fpb:Product', name: 'state', x: 500, y: 380 }]);
    const grey = (await entries(page, ids.state)).filter((e) => e.unavailable);
    expect(grey[0].label).toContain('Unter diesem Zustand liegt kein freier Prozessoperator. Der Prozess läuft von oben nach unten: Setz einen weiter unten hin.');
  });
});
