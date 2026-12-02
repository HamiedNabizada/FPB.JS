import { test, expect } from './support/test';
import fs from 'fs';
import { ImportPage } from './pages/ImportPage';
import basis from './fixtures/temperieren.json';

/**
 * Pictures that carry the model (034): the export writes the model into SVG,
 * PNG and PDF when asked; opening or dropping such a file opens the model.
 */

const clone = () => JSON.parse(JSON.stringify(basis));
const DIALOG = 'dialog.fpb-export-dialog[open]';

async function loaded(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const importer = new ImportPage(page);
  await page.setViewportSize({ width: 1400, height: 900 });
  await importer.goto();
  await importer.import(clone());
  return { importer, errors };
}

const content = (page) => page.evaluate(() => {
  const processes = window.fpbjs.getProcesses().filter((e) => e && e.process);
  const data = processes.flatMap((p) => p.elementDataInformation || []);
  return {
    layers: processes.length,
    names: data.map((e) => e.name).filter(Boolean).sort(),
    flows: data.filter((e) => /Flow|Usage/.test(e.$type || e.type || '')).length
  };
});

async function chooseFormat(page, format) {
  await page.evaluate(() => window.fpbjs.get('fpbFiles').export());
  await page.locator(`${DIALOG} #exportFormat-${format}`).check();
}

/** Exports in the open dialog; returns the bytes of the downloaded file */
async function download(page) {
  const [file] = await Promise.all([
    // a PDF takes about 17 s in WebKit (B24)
    page.waitForEvent('download', { timeout: 60000 }),
    page.locator(`${DIALOG} [data-answer=export]`).click()
  ]);
  return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()) };
}

/** Opens a file in the page as one dropped on the canvas */
const openFile = (page, { name, bytes }) => page.evaluate(({ name, base64 }) => {
  const binary = atob(base64);
  const array = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return window.fpbjs.get('fpbFiles').openFile(new File([array], name));
}, { name, base64: Buffer.from(bytes).toString('base64') });

test.describe('Pictures that carry the model (034)', () => {

  test('the choice comes with SVG, PNG and PDF only, starts off and is kept in the browser', async ({ page }) => {
    await loaded(page);
    await chooseFormat(page, 'json');
    await expect(page.locator(`${DIALOG} #exportEmbed`)).toHaveCount(0);
    for (const format of ['svg', 'png', 'pdf']) {
      await page.locator(`${DIALOG} #exportFormat-${format}`).check();
      await expect(page.locator(`${DIALOG} #exportEmbed`)).not.toBeChecked();
    }
    await expect(page.locator(DIALOG)).toContainText('The file then holds all layers, characteristics and values.');
    await page.locator(`${DIALOG} #exportEmbed`).check();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await chooseFormat(page, 'png');
    await expect(page.locator(`${DIALOG} #exportEmbed`)).toBeChecked();
  });

  for (const format of ['png', 'svg', 'pdf']) {
    test(`a ${format.toUpperCase()} with the model opens as that model`, async ({ page, browserName }) => {
      test.slow(format === 'pdf' && browserName === 'webkit', 'PDF in WebKit takes about 17 s (B24)');
      const { errors } = await loaded(page);
      const before = await content(page);
      await chooseFormat(page, format);
      await page.locator(`${DIALOG} #exportEmbed`).check();
      const file = await download(page);
      expect(file.name.endsWith('.' + format)).toBe(true);

      await page.evaluate(() => window.fpbjs.newModel());
      expect((await content(page)).layers).toBe(0);
      expect(await openFile(page, file)).toBe(true);
      await expect.poll(() => content(page)).toEqual(before);
      expect(errors).toEqual([]);
    });
  }

  test('a picture without the model says so', async ({ page }) => {
    await loaded(page);
    await chooseFormat(page, 'png');
    const file = await download(page);
    expect(await openFile(page, file)).toBe(false);
    await expect(page.locator('.fpb-notification', { hasText: 'This file holds no FPB.js model.' })).toBeVisible();
  });

  // final review of 2.2, minor 5: damaged is not "no model"
  test('a picture whose model is damaged says it could not be read', async ({ page }) => {
    await loaded(page);
    await chooseFormat(page, 'png');
    await page.locator(`${DIALOG} #exportEmbed`).check();
    const file = await download(page);
    const at = file.bytes.indexOf('iTXt') + 4 + 'fpbjs'.length + 5 + 40;
    file.bytes.fill(0xff, at, at + 16);
    expect(await openFile(page, file)).toBe(false);
    await expect(page.locator('.fpb-notification', { hasText: 'The picture could not be read' })).toBeVisible();
    await expect(page.locator('.fpb-notification', { hasText: 'This file holds no FPB.js model.' })).toHaveCount(0);
  });

  // Review Focus 1: Save must not write JSON into the picture
  test('after opening a picture, saving goes to a new JSON file', async ({ page }) => {
    await loaded(page);
    await chooseFormat(page, 'png');
    await page.locator(`${DIALOG} #exportEmbed`).check();
    const file = await download(page);
    await page.evaluate(() => window.fpbjs.newModel());
    expect(await openFile(page, file)).toBe(true);
    const target = await page.evaluate(() => {
      const t = window.fpbjs.get('fpbFiles')._target;
      return t && { name: t.name, format: t.format, handle: t.handle };
    });
    expect(target).toEqual({ name: file.name.replace(/\.png$/, '.json'), format: 'json', handle: null });
  });
});
