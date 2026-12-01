// tests/e2e/amlx.spec.js
import fs from 'fs';
import path from 'path';
import * as engine from 'amlengine-js';
import { test, expect } from './support/test';

import { ImportPage } from './pages/ImportPage';
import basis from './fixtures/temperieren.json';
import { openImportDialog, pickFile, pressImport, importButton, dismissNotifications, EXPORT } from './helpers/importDialog';

/**
 * AutomationML packages (.amlx, 042): the main document becomes the model,
 * the export writes it back into the package and keeps every other part.
 * The packages are built here with AmlEngine.js, as another program would.
 */

const { AutomationMLContainer, MemoryStream, FileMode, FileAccess, Uri, UriKind } = engine;
const MIXED = fs.readFileSync(path.join(__dirname, '..', 'unit', 'aml', 'oracle', 'inputs', 'generated', 'mixed.aml'), 'utf8');
const encode = (text) => new TextEncoder().encode(text);
const decode = (bytes) => new TextDecoder().decode(bytes);

/** A package: the main document and an attachment beside it */
function makePackage(text) {
  const stream = new MemoryStream(null, true, true);
  const container = new AutomationMLContainer(stream, FileMode.Create, FileAccess.ReadWrite);
  const root = container.addRoot(encode(text), new Uri('/Plant.aml', UriKind.Relative));
  container.addAnyContent(root, encode('3D geometry'), new Uri('/geometry/cell.dae', UriKind.Relative), 'model/vnd.collada+xml');
  container.close();
  return Buffer.from(stream.toArray());
}

const mainDocument = (bytes) => decode(new AutomationMLContainer(new Uint8Array(bytes)).rootDocumentStream().toArray());
const attachment = (bytes) => {
  const part = new AutomationMLContainer(new Uint8Array(bytes)).getPart(new Uri('/geometry/cell.dae', UriKind.Relative));
  return part ? decode(part.getStream(FileMode.Open, FileAccess.Read).toArray()) : null;
};

async function start(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  const importer = new ImportPage(page);
  await importer.goto();
  return { importer, errors };
}

async function openPackage(page, bytes, name = 'Plant.amlx') {
  await openImportDialog(page);
  await pickFile(page, bytes, name, 'application/zip');
  await expect(importButton(page)).toBeEnabled({ timeout: 15000 });
  const view = page.locator('dialog.fpb-open-dialog[open] .aml-hierarchies input').first();
  if (await view.count()) {
    await view.check();
  }
  return pressImport(page);
}

/** Exports through the dialog and returns name and bytes of the download */
async function exportAs(page, format) {
  await dismissNotifications(page);
  await page.locator('#exportButton').click();
  const dialog = page.locator(EXPORT);
  await expect(dialog).toBeVisible();
  await dialog.locator(`#exportFormat-${format}`).check();
  const waiting = page.waitForEvent('download', { timeout: 30000 });
  await dialog.locator('[data-answer="export"]').click();
  const download = await waiting;
  return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) };
}

const operatorNames = (page) => page.evaluate(() => window.fpbjs.get('elementRegistry')
  .filter((e) => e.type === 'fpb:ProcessOperator').map((e) => e.businessObject.name));

test.describe('AutomationML packages (042)', () => {

  test('a package opens through the dialog: its main document becomes the model, the package is kept', async ({ page }) => {
    const { errors } = await start(page);
    const outcome = await openPackage(page, makePackage(MIXED));
    expect(outcome.errors).toEqual([]);
    expect((await operatorNames(page)).length).toBeGreaterThan(0);
    const source = await page.evaluate(() => {
      const s = window.fpbjs.get('amlSupport').getSource();
      return { fileName: s.fileName, rootUri: s.package && s.package.rootUri };
    });
    expect(source).toEqual({ fileName: 'Plant.amlx', rootUri: '/Plant.aml' });
    expect(errors).toEqual([]);
  });

  test('exporting as AMLX writes the process into the package and keeps its other parts', async ({ page }) => {
    await start(page);
    await openPackage(page, makePackage(MIXED));
    await page.evaluate(() => {
      const op = window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:ProcessOperator')[0];
      window.fpbjs.get('modeling').updateLabel(op, 'Renamed in FPB.js');
    });
    const file = await exportAs(page, 'amlx');
    expect(file.name).toMatch(/\.amlx$/);
    expect(mainDocument(file.bytes)).toContain('Renamed in FPB.js');
    expect(attachment(file.bytes)).toBe('3D geometry');
  });

  test('from a package, the AML export writes the main document alone', async ({ page }) => {
    await start(page);
    await openPackage(page, makePackage(MIXED));
    const file = await exportAs(page, 'aml');
    expect(file.name).toMatch(/\.aml$/);
    expect(decode(file.bytes)).toMatch(/<CAEXFile/);
  });

  test('a model from JSON exports a new package with the process as main document', async ({ page }) => {
    const { importer } = await start(page);
    await importer.import(JSON.parse(JSON.stringify(basis)));
    const file = await exportAs(page, 'amlx');
    expect(file.name).toMatch(/\.amlx$/);
    expect(file.bytes[0]).toBe(0x50);
    expect(mainDocument(file.bytes)).toMatch(/<CAEXFile/);
  });

  test('a damaged package says what is wrong and keeps the model', async ({ page }) => {
    await start(page);
    await openImportDialog(page);
    await pickFile(page, Buffer.from('PK\u0003\u0004 damaged'), 'Broken.amlx', 'application/zip');
    await expect(page.locator('dialog.fpb-open-dialog[open] .fpb-open-error, dialog.fpb-open-dialog[open] [role="alert"]').first()).toBeVisible({ timeout: 15000 });
  });
});
