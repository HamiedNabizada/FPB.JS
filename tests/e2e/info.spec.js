import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';
import fs from 'fs';
import path from 'path';

const PACKAGE = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'));

/**
 * The dialog "FPB.js Information" reworked (033): it keeps its size, About
 * names version, licence, origin and how to cite, Help leads through the
 * first steps.
 */

const TABS = ['About', 'Notation', 'Keyboard Shortcuts', 'Help'];

async function start(page, size = { width: 1400, height: 900 }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(size);
  await new ImportPage(page).goto();
  return { errors };
}

const dialog = (page) => page.locator('dialog.fpb-info-dialog[open]');

async function open(page, tab) {
  await page.evaluate((t) => window.fpbjs.get('fpbInfo').open(t), tab);
  await dialog(page).waitFor();
}

/** Does the open tab scroll, and only the tab, not the whole body? */
async function scrolling(page) {
  return dialog(page).evaluate((d) => {
    const panel = d.querySelector('.fpb-info-panel:not([hidden])');
    const body = d.querySelector('.fpb-dialog-body');
    return {
      panel: panel.scrollHeight > panel.clientHeight,
      body: body.scrollHeight > body.clientHeight + 1
    };
  });
}

test.describe('Information (033)', () => {

  test('the dialog keeps its size and the tabs stand still', async ({ page }) => {
    const { errors } = await start(page);
    await open(page, 'about');
    const first = await dialog(page).boundingBox();
    const tabs = await dialog(page).locator('.fpb-info-tabs').boundingBox();
    for (const name of TABS) {
      await dialog(page).getByRole('tab', { name, exact: true }).click();
      const box = await dialog(page).boundingBox();
      const tabBox = await dialog(page).locator('.fpb-info-tabs').boundingBox();
      expect(Math.abs(box.width - first.width), name).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - first.height), name).toBeLessThanOrEqual(1);
      expect(Math.abs(box.y - first.y), name).toBeLessThanOrEqual(1);
      expect(Math.abs(tabBox.y - tabs.y), name).toBeLessThanOrEqual(1);
    }
    await dialog(page).getByRole('tab', { name: 'Keyboard Shortcuts' }).click();
    expect(await scrolling(page)).toEqual({ panel: true, body: false });
    expect(errors).toEqual([]);
  });

  // Review Focus 1 and 2
  for (const size of [{ width: 1400, height: 500 }, { width: 500, height: 800 }]) {
    test(`in a window of ${size.width} x ${size.height} the dialog fits and the tab scrolls`, async ({ page }) => {
      await start(page, size);
      await open(page, 'shortcuts');
      const box = await dialog(page).boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      expect(await scrolling(page)).toEqual({ panel: true, body: false });
      await expect(dialog(page).getByRole('tab', { name: 'About' })).toBeInViewport();
    });
  }

  test('the shortcuts show their column heads once and no intro', async ({ page }) => {
    await start(page);
    await open(page, 'shortcuts');
    // heads kept for screen readers are clipped to a pixel: count the ones drawn
    const drawn = await dialog(page).locator('th[scope="col"]').evaluateAll((heads) => heads.filter((th) => {
      const r = th.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    }).length);
    expect(drawn).toBe(2);
    await expect(dialog(page)).not.toContainText('Use these keyboard shortcuts');
    // every group is a table with a name, for screen readers
    const names = await dialog(page).locator('table.fpb-info-shortcuts').evaluateAll((tables) => tables.map((t) => {
      const id = t.getAttribute('aria-labelledby');
      const heading = id && document.getElementById(id);
      return heading ? heading.textContent : null;
    }));
    expect(names).toEqual(['Files', 'Editing', 'Tools', 'Zoom & Navigation', 'Element Movement', 'Canvas Panning', 'Alignment', 'Distribution']);
  });

  test('About names version, licence, origin and how to cite', async ({ page }) => {
    const { errors } = await start(page);
    await open(page, 'about');
    const panel = dialog(page).getByRole('tabpanel');
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(`FPB.js ${PACKAGE.version}`);
    await expect(panel).toContainText('A tool for formalized process descriptions according to VDI/VDE 3682.');
    await expect(panel).toContainText('Hamied Nabizada, Helmut-Schmidt-Universität Hamburg');
    const links = {
      'MIT licence': 'https://github.com/HamiedNabizada/FPB.JS/blob/master/LICENSE',
      'Source code on GitHub': 'https://github.com/HamiedNabizada/FPB.JS'
    };
    for (const [name, href] of Object.entries(links)) {
      const link = panel.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', href);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await expect(panel.getByRole('heading', { name: 'How to cite' })).toBeVisible();
    await expect(panel).toContainText('Nabizada, H.; Köcher, A.; Hildebrandt, C.; Fay, A. (2020)');
    await expect(panel).toContainText('In Automation 2020 (pp. 443-454). VDI Verlag.');
    expect(errors).toEqual([]);
  });

  test('the sentence on flows keeps its distance', async ({ page }) => {
    await start(page);
    await open(page, 'notation');
    const list = await dialog(page).locator('dl.fpb-notation').boundingBox();
    const flows = await dialog(page).locator('.fpb-notation-flows').boundingBox();
    expect(flows.y - (list.y + list.height)).toBeGreaterThanOrEqual(12);
  });
});
