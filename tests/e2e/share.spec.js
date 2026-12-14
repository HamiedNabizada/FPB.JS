import { test, expect } from './support/test';
import fs from 'fs';
import { ImportPage } from './pages/ImportPage';
import { openLibraryPage, createModeler, libraryBuilt } from './library/libPage';
import basis from './fixtures/temperieren.json';

/**
 * A model as a link (035): packed into the address after #m=, or a link to a
 * file online after ?open=. Only the web app offers the link (shareLink).
 */

const clone = () => JSON.parse(JSON.stringify(basis));
const DIALOG = 'dialog.fpb-export-dialog[open]';

async function loaded(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const importer = new ImportPage(page);
  await page.setViewportSize({ width: 1400, height: 900 });
  await importer.goto();
  await page.evaluate(() => window.fpbjs.get('autosave').ready());
  await importer.import(clone());
  return { importer, errors };
}

/** Names of all elements on all layers, and the number of layers and flows */
const content = (page) => page.evaluate(() => {
  const processes = window.fpbjs.getProcesses().filter((e) => e && e.process);
  const data = processes.flatMap((p) => p.elementDataInformation || []);
  return {
    layers: processes.length,
    names: data.map((e) => e.name).filter(Boolean).sort(),
    flows: data.filter((e) => /Flow|Usage/.test(e.$type || e.type || '')).length
  };
});

async function linkFromDialog(page, { layout = true } = {}) {
  await page.evaluate(() => window.fpbjs.get('fpbFiles').export());
  await page.locator(`${DIALOG} #exportFormat-link`).check();
  const layoutBox = page.locator(`${DIALOG} #exportLayout`);
  const field = page.locator(`${DIALOG} textarea.fpb-share-link`);
  if ((await layoutBox.isChecked()) !== layout) {
    // the dialog packs the link again after the next frame: until then the
    // field still holds the link of the other choice, which also has #m=1
    await expect(field).toHaveValue(/#m=1/);
    const before = await field.inputValue();
    await layoutBox.setChecked(layout);
    await expect(field).not.toHaveValue(before);
  }
  await expect(field).toHaveValue(/#m=1/);
  return field.inputValue();
}

test.describe('Model as a link (035)', () => {

  test('the export dialog of the web app offers a link that opens the same model', async ({ page }) => {
    const { errors } = await loaded(page);
    const before = await content(page);
    const link = await linkFromDialog(page);
    expect(link.startsWith('http://localhost:3001/#m=1')).toBe(true);
    await expect(page.locator(DIALOG)).toContainText(`${link.length} characters`);

    await page.goto('about:blank');
    await page.goto(link);
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await expect.poll(() => content(page)).toEqual(before);
    // the model left the address: a reload does not open it over edits
    await expect.poll(() => page.url()).toBe('http://localhost:3001/');
    expect(errors).toEqual([]);
  });

  test('without layout the link is shorter and the model is laid out on opening', async ({ page }) => {
    await loaded(page);
    const before = await content(page);
    const withLayout = await linkFromDialog(page, { layout: true });
    const without = await linkFromDialog(page, { layout: false });
    expect(without.length).toBeLessThan(withLayout.length);
    await page.goto(without);
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await expect.poll(() => content(page)).toEqual(before);
  });

  test('a link pasted into the address of the open page opens its model', async ({ page }) => {
    await loaded(page);
    const before = await content(page);
    const link = await linkFromDialog(page);
    await page.keyboard.press('Escape');
    await page.goto('/');
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    expect((await content(page)).layers).toBe(0);
    // the same page, only the part after # changes: nothing is loaded
    await page.evaluate((hash) => { window.location.hash = hash; }, link.slice(link.indexOf('#')));
    await expect.poll(() => content(page)).toEqual(before);
    await expect.poll(() => page.url()).toBe('http://localhost:3001/');
  });

  test('Copy link puts the link on the clipboard', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are a Chromium feature of Playwright');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await loaded(page);
    const link = await linkFromDialog(page);
    await page.locator(`${DIALOG} [data-answer=export]`).click();
    await expect(page.locator(DIALOG)).toContainText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  });

  test('?open= opens a model file from another address and leaves the address', async ({ page }) => {
    await page.route('https://models.example.org/temperieren.json', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(clone())
    }));
    await page.goto('/?open=' + encodeURIComponent('https://models.example.org/temperieren.json'));
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await expect.poll(async () => (await content(page)).layers).toBe(2);
    await expect.poll(() => page.url()).toBe('http://localhost:3001/');
  });

  // final review, Important 1: a QR code in a paper pointing at the figure in a repository (034 + 035)
  test('?open= opens a PNG online that carries the model', async ({ page }) => {
    await loaded(page);
    await page.evaluate(() => window.fpbjs.get('fpbFiles').export());
    await page.locator(`${DIALOG} #exportFormat-png`).check();
    await page.locator(`${DIALOG} #exportEmbed`).check();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(`${DIALOG} [data-answer=export]`).click()
    ]);
    const bytes = fs.readFileSync(await download.path());
    await page.route('https://models.example.org/figure.png', (route) => route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: bytes
    }));
    await page.goto('about:blank');
    await page.goto('/?open=' + encodeURIComponent('https://models.example.org/figure.png'));
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await expect.poll(async () => (await content(page)).layers).toBe(2);
    await expect(page.locator('.fpb-notification', { hasText: 'This file holds no FPB.js model.' })).toHaveCount(0);
  });

  // final review, minors 3 and 7
  test('an empty model gives no link; the message goes once a link can be made', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await new ImportPage(page).goto();
    await page.evaluate(() => window.fpbjs.get('fpbFiles').export());
    await page.locator(`${DIALOG} #exportFormat-link`).check();
    await expect(page.locator(`${DIALOG} .fpb-export-error`)).toContainText('The model is empty: there is no process to export.');
    await expect(page.locator(`${DIALOG} [data-answer=export]`)).toBeDisabled();

    // a model arrives behind the dialog; the next link replaces the message
    await page.evaluate((data) => new Promise((resolve) => {
      window.fpbjs.get('eventBus').once('import.done', resolve);
      window.fpbjs.get('eventBus').fire('FPBJS.import', { data });
    }), clone());
    await page.locator(`${DIALOG} #exportLayout`).setChecked(false);
    await expect(page.locator(`${DIALOG} textarea.fpb-share-link`)).toHaveValue(/#m=1/);
    await expect(page.locator(`${DIALOG} .fpb-export-error`)).toHaveCount(0);
  });

  test('a broken link says so and leaves the canvas empty', async ({ page }) => {
    await page.goto('/#m=1brokenbroken');
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await expect(page.locator('.fpb-notification', { hasText: 'The shared model could not be opened' })).toBeVisible();
    expect((await content(page)).layers).toBe(0);
  });

  // Review Focus 2
  test('opening a link keeps the backup of another tab on offer', async ({ page }) => {
    await loaded(page);
    const link = await linkFromDialog(page);
    await page.keyboard.press('Escape');
    // unsaved work in this tab, kept in the browser
    await page.evaluate(() => {
      const element = window.fpbjs.get('elementRegistry').filter((e) => e.businessObject && e.businessObject.name === 'Erhitzen' && e.type !== 'label')[0];
      window.fpbjs.get('modeling').updateLabel(element, 'Erwärmen');
    });
    await page.evaluate(() => window.fpbjs.get('autosave').flush());
    // leave the page, so its backup is one of a tab that is gone
    await page.goto('about:blank');
    await page.goto(link);
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await page.evaluate(() => window.fpbjs.get('autosave').ready());
    await expect.poll(async () => (await content(page)).layers).toBe(2);
    await expect.poll(() => page.evaluate(() => window.fpbjs.get('autosave').getPending().length)).toBe(1);
  });

  test('a library host without shareLink offers no link', async ({ page }) => {
    expect(libraryBuilt(), 'dist/fpbjs.js is missing, run `npm run build:lib` first').toBe(true);
    await openLibraryPage(page);
    await createModeler(page, { panels: true });
    await page.evaluate(() => window.fpb.get('fpbFiles').export());
    await expect(page.locator('dialog.fpb-export-dialog[open] #exportFormat-json')).toBeVisible();
    await expect(page.locator('dialog.fpb-export-dialog[open] #exportFormat-link')).toHaveCount(0);
  });
});
