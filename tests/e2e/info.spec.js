import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';
import { openLibraryPage, createModeler, libraryBuilt } from './library/libPage';
import fs from 'fs';
import path from 'path';

const PACKAGE = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'));
// a model with parallel and alternative flows, operators below states and a resource
const MODEL = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'fixtures/temperieren.json'), 'utf-8'));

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

  // final review of 033, minor 3
  test('in a very low window the tabs scroll instead of being cut off', async ({ page }) => {
    await start(page, { width: 900, height: 250 });
    await open(page, 'help');
    // the window is low enough that the tabs do not fit
    const list = dialog(page).locator('.fpb-info-tabs');
    expect(await list.evaluate((l) => l.scrollHeight > l.clientHeight)).toBe(true);
    // the list scrolls itself, so the last tab can be reached; the body
    // (overflow hidden, it keeps title and tabs in place) does not move
    const help = dialog(page).getByRole('tab', { name: 'Help' });
    await help.scrollIntoViewIfNeeded();
    const body = dialog(page).locator('.fpb-dialog-body');
    expect(await body.evaluate((b) => b.scrollTop)).toBe(0);
    expect(await list.evaluate((l) => l.scrollTop)).toBeGreaterThan(0);
    const box = await body.boundingBox();
    const tab = await help.boundingBox();
    expect(tab.y + tab.height).toBeLessThanOrEqual(box.y + box.height + 1);
  });

  // final review of 033, minor 6
  test('the page range of the citation does not break', async ({ page }) => {
    await start(page, { width: 640, height: 800 });
    await open(page, 'about');
    const range = dialog(page).locator('.fpb-info-citation .fpb-info-nowrap');
    await expect(range).toHaveText('pp. 443-454');
    expect(await range.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe('nowrap');
  });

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
    expect(names).toEqual(['Files', 'Editing', 'Without a mouse', 'Tools', 'Zoom & Navigation', 'Element Movement', 'Canvas Panning', 'Alignment', 'Distribution']);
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

  test('Help leads through the first steps', async ({ page }) => {
    const { errors } = await start(page);
    await open(page, 'help');
    const panel = dialog(page).getByRole('tabpanel');
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['First steps', 'Lessons']);
    const steps = panel.locator('ol.fpb-info-steps > li');
    await expect(steps).toHaveCount(6);
    await expect(steps.first()).toHaveText('Place a system limit on the canvas. It is the first tool on the left.');
    await expect(steps.first().locator('strong')).toHaveText('system limit');
    await expect(steps.nth(5)).toContainText('Ctrl+S saves');
    const issues = panel.getByRole('link', { name: 'Report an issue', exact: true });
    await expect(issues).toHaveAttribute('href', 'https://github.com/HamiedNabizada/FPB.JS/issues');
    await expect(issues).toHaveAttribute('rel', 'noopener noreferrer');
    expect(errors).toEqual([]);
  });

  // Review Focus 3
  test('Help in German', async ({ page }) => {
    await start(page);
    await page.evaluate(() => window.fpbjs.get('fpbI18n').set('de'));
    await open(page, 'help');
    const panel = dialog(page).getByRole('tabpanel');
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Erste Schritte', 'Lektionen']);
    const steps = panel.locator('ol.fpb-info-steps > li');
    await expect(steps.first()).toHaveText('Leg eine Systemgrenze auf die Fläche. Sie ist das erste Werkzeug links.');
    await expect(steps.first().locator('strong')).toHaveText('Systemgrenze');
    await expect(steps.nth(5)).toContainText('Strg+S speichert');
    const wide = await panel.evaluate((p) => Array.from(p.querySelectorAll('*')).filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').length
      + (p.scrollWidth > p.clientWidth + 1 ? 1 : 0));
    expect(wide).toBe(0);
  });

  // final review, Important 2: the plugin opens and saves itself and lists the findings itself
  test('Help in a host without files and without the list of findings names only the export', async ({ page }) => {
    expect(libraryBuilt(), 'dist/fpbjs.js is missing, run `npm run build:lib` first').toBe(true);
    await openLibraryPage(page);
    await createModeler(page, { panels: true, options: { files: false, validation: { list: false } } });
    await page.evaluate(() => window.fpb.get('fpbInfo').open('help'));
    const steps = page.locator('dialog.fpb-info-dialog[open] ol.fpb-info-steps > li');
    await expect(steps).toHaveCount(6);
    await expect(steps.nth(5)).toHaveText('Export puts the model out as an image, as a PDF or as a file for other tools.');
    await expect(steps.nth(5).locator('strong')).toHaveText('Export');
  });

  // Review Focus 4
  test('the links of Help work by keyboard', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit, like Safari by default, does not move the focus to links with Tab');
    await start(page);
    await open(page, 'help');
    const notation = dialog(page).getByRole('button', { name: 'Symbols of VDI 3682', exact: true });
    await notation.focus();
    await expect(notation).toBeFocused();
    await page.keyboard.press('Enter');
    const tab = dialog(page).getByRole('tab', { name: 'Notation' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toBeFocused();
    // the link to the issues comes by Tab from the button
    await dialog(page).getByRole('tab', { name: 'Help' }).click();
    await dialog(page).getByRole('button', { name: 'Symbols of VDI 3682', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(dialog(page).getByRole('link', { name: 'Report an issue' })).toBeFocused();
  });

  // Review Focus 5: what the steps name is there and called so
  test('the first steps name what the screen shows', async ({ page }) => {
    await start(page);
    const first = await page.locator('.djs-palette .entry').first().getAttribute('aria-label');
    expect(first).toBe('Add System Limit');
    await new ImportPage(page).import(MODEL);
    const titles = await page.evaluate(() => {
      const registry = window.fpbjs.get('elementRegistry');
      const contextPad = window.fpbjs.get('contextPad');
      const seen = {};
      const look = (filter, name) => {
        seen[name] = registry.filter(filter).map((element) => {
          contextPad.open(element);
          const found = Array.from(document.querySelectorAll('.djs-context-pad .entry')).map((e) => e.getAttribute('title') || e.getAttribute('aria-label'));
          contextPad.close();
          return found;
        });
      };
      look((e) => e.type === 'fpb:ProcessOperator', 'operators');
      look((e) => e.type === 'fpb:ParallelFlow' || e.type === 'fpb:AlternativeFlow', 'branchings');
      return seen;
    });
    // step 3 and 4: an element with an open target below offers a connection, a parallel and an alternative one
    expect(titles.operators.some((t) => t.includes('Connect ProcessOperator with Product, Energy or Information')
      && t.includes('Parallel Process') && t.includes('Alternative Process'))).toBe(true);
    // step 3: an operator connects to a technical resource by a usage
    expect(titles.operators.some((t) => t.includes('Connect Process Operator with a Technical Resource'))).toBe(true);
    // step 5
    expect(titles.operators.some((t) => t.includes('Decompose this ProcessOperator'))).toBe(true);
    // step 4: a branching flow changes its type
    expect(titles.branchings.length).toBeGreaterThan(0);
    expect(titles.branchings.every((t) => t.includes('Change type'))).toBe(true);
    // step 5 and 6: the toolbar
    await expect(page.getByRole('button', { name: 'Show layers', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Model check \(VDI 3682\)/ })).toBeVisible();
  });

  // final review of 033, minor 4: renaming a German word of the screen must not leave Help wrong
  test('every bold word of the German first steps is found on the screen', async ({ page }) => {
    await start(page);
    await page.evaluate(() => window.fpbjs.get('fpbI18n').set('de'));
    await new ImportPage(page).import(MODEL);
    const screen = await page.evaluate(() => {
      const fpb = window.fpbjs;
      const contextPad = fpb.get('contextPad');
      const label = (e) => e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '';
      const texts = Array.from(document.querySelectorAll('.djs-palette .entry, .fpb-toolbar button')).map(label);
      fpb.get('elementRegistry').filter((e) => e.type !== 'label' && e.type !== 'fpb:Process').forEach((element) => {
        contextPad.open(element);
        texts.push(...Array.from(document.querySelectorAll('.djs-context-pad .entry')).map(label));
        contextPad.close();
      });
      return texts.join('\n').toLowerCase();
    });
    await open(page, 'help');
    const words = await dialog(page).locator('ol.fpb-info-steps strong').allTextContents();
    expect(words).toEqual(['Systemgrenze', 'Nutzung', 'Typ ändern', 'Dekomponieren', 'Ebenen', 'Modellprüfung', 'Exportieren']);
    words.forEach((word) => expect(screen, word).toContain(word.toLowerCase()));
  });

  test('the sentence on flows keeps its distance', async ({ page }) => {
    await start(page);
    await open(page, 'notation');
    const list = await dialog(page).locator('dl.fpb-notation').boundingBox();
    const flows = await dialog(page).locator('.fpb-notation-flows').boundingBox();
    expect(flows.y - (list.y + list.height)).toBeGreaterThanOrEqual(12);
  });
});

test.describe('Lessons in the help (037)', () => {

  const LESSON = '.fpb-lesson';
  const lessonsIn = (page) => dialog(page).locator('.fpb-info-lessons');

  test('the help lists the seven lessons with a tick for the done ones; a click starts one', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('fpbjs.lessons.done', JSON.stringify(['io', 'resource'])));
    const { errors } = await start(page);
    await open(page, 'help');
    await expect(dialog(page).locator('h3', { hasText: 'Lessons' })).toBeVisible();
    const items = lessonsIn(page).locator('.fpb-info-lesson');
    await expect(items).toHaveCount(7);
    await expect(items.nth(0)).toContainText('Input and output');
    await expect(items.nth(0).locator('.fpb-info-lesson-mark')).toHaveText('✓');
    await expect(items.nth(1).locator('.fpb-info-lesson-mark')).toHaveText('2');
    await expect(items.nth(2).locator('.fpb-info-lesson-mark')).toHaveText('✓');
    await expect(items.nth(0)).toHaveAccessibleName(/Input and output.*done/);
    await items.nth(3).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(`${LESSON} .fpb-lesson-kicker`)).toHaveText('Lesson 4 of 7 · Step 1 of 3');
    expect(errors).toEqual([]);
  });

  test('a lesson with its card closed can be continued from the help, without loading it again', async ({ page }) => {
    await start(page);
    await page.evaluate(() => window.fpbjs.get('fpbLessons').start(1));
    await expect(page.locator(LESSON)).toBeVisible();
    await page.locator(`${LESSON} .fpb-lesson-close`).click();
    await open(page, 'help');
    const resume = lessonsIn(page).locator('.fpb-info-lesson-resume');
    await expect(resume).toHaveCount(1);
    await expect(resume).toHaveText('Continue');
    const imports = await page.evaluate(() => {
      window.__imports = 0;
      window.fpbjs.get('eventBus').on('import.done', () => { window.__imports++; });
      return true;
    });
    expect(imports).toBe(true);
    await resume.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(`${LESSON} .fpb-lesson-kicker`)).toHaveText('Lesson 2 of 7 · Step 1 of 3');
    expect(await page.evaluate(() => window.__imports)).toBe(0);
  });

  test('without the option, and in read-only mode, the help has no lessons', async ({ page }) => {
    expect(libraryBuilt(), 'dist/fpbjs.js is missing, run `npm run build:lib` first').toBe(true);
    await openLibraryPage(page);
    await createModeler(page);
    await page.evaluate(() => window.fpb.get('fpbInfo').open('help'));
    await dialog(page).waitFor();
    await expect(dialog(page).locator('.fpb-info-steps')).toBeVisible();
    await expect(lessonsIn(page)).toHaveCount(0);
    await page.evaluate(() => window.fpb.destroy());
    await createModeler(page, { options: { lessons: true, readOnly: true } });
    await page.evaluate(() => window.fpb.get('fpbInfo').open('help'));
    await dialog(page).waitFor();
    await expect(lessonsIn(page)).toHaveCount(0);
  });
});
