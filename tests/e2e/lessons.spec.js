// tests/e2e/lessons.spec.js
import { test, expect, devices } from './support/test';
import { ImportPage } from './pages/ImportPage';
import { ModelerPage } from './pages/ModelerPage';
import { openLibraryPage, createModeler, libraryBuilt } from './library/libPage';
import basis from './fixtures/temperieren.json';
import { DIALOG } from './helpers/ui';

/**
 * The lessons on VDI 3682 (037): a card at the bottom left with the
 * explanation and the steps, which tick off with the model.
 */

const CARD = '.fpb-lesson';
const KICKER = `${CARD} .fpb-lesson-kicker`;
const STEP = (n) => `${CARD} .fpb-lesson-steps > li:nth-child(${n})`;

async function open(page, size = { width: 1400, height: 900 }) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize(size);
  await new ImportPage(page).goto();
  return errors;
}

/** Starts lesson `index` (0 = lesson 1) and waits until its card is there */
async function startLesson(page, index) {
  const started = await page.evaluate((i) => window.fpbjs.get('fpbLessons').start(i), index);
  await expect(page.locator(CARD)).toBeVisible();
  return started;
}

/** The point on the canvas where the model point x, y is now (the import centres the model) */
const at = (page, x, y) => page.evaluate((p) => {
  const vb = window.fpbjs.get('canvas').viewbox();
  return { x: Math.round((p.x - vb.x) * vb.scale), y: Math.round((p.y - vb.y) * vb.scale) };
}, { x, y });

const lessons = (page) => page.evaluate(() => window.fpbjs.get('fpbLessons').list());
const active = (page) => page.evaluate(() => window.fpbjs.get('fpbLessons').active());
const processCount = (page) => page.evaluate(() => (window.fpbjs.getProcesses() || []).length);
const box = (page, selector) => page.locator(selector).first().boundingBox();

test.describe('Lessons', () => {

  test('a lesson shows a card at the bottom left, above the overview, and no start card', async ({ page }) => {
    const errors = await open(page);
    await startLesson(page, 0);
    await expect(page.locator(KICKER)).toHaveText('Lesson 1 of 7 · Step 1 of 5');
    await expect(page.locator(`${CARD} .fpb-lesson-title`)).toHaveText('Input and output');
    await expect(page.locator('.fpb-start')).toHaveCount(0);
    const card = await box(page, CARD);
    const palette = await box(page, '.djs-palette');
    const toggle = await box(page, '.djs-minimap .toggle');
    expect(Math.abs(card.x - palette.x)).toBeLessThanOrEqual(4);
    expect(card.y).toBeGreaterThanOrEqual(palette.y + palette.height);
    expect(card.y + card.height).toBeLessThanOrEqual(toggle.y);
    expect(await page.locator(CARD).getAttribute('aria-label')).toBe('Lesson');
    expect(errors).toEqual([]);
  });

  test('on a low canvas the card stays readable, collapsed beside the palette', async ({ page }) => {
    const errors = await open(page, { width: 1400, height: 520 });
    await startLesson(page, 0);
    const card = await box(page, CARD);
    const palette = await box(page, '.djs-palette');
    expect(card.height).toBeGreaterThanOrEqual(56);
    await expect(page.locator(KICKER)).toBeVisible();
    await expect(page.locator(`${CARD} .fpb-lesson-current`)).toHaveText('Add a system limit');
    const apart = card.x >= palette.x + palette.width || card.y >= palette.y + palette.height;
    expect(apart).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the card moves beside the open overview', async ({ page }) => {
    await open(page);
    await startLesson(page, 0);
    await page.locator('.djs-minimap .toggle').click();
    await expect(page.locator('.djs-minimap.open')).toHaveCount(1);
    const map = await box(page, '.djs-minimap');
    await expect.poll(async () => (await box(page, CARD)).x).toBeGreaterThanOrEqual(map.x + map.width);
    const card = await box(page, CARD);
    expect(Math.abs((card.y + card.height) - (map.y + map.height))).toBeLessThanOrEqual(4);
  });

  test('collapsed, the card shows the head and the current step, and stays so', async ({ page }) => {
    await open(page);
    await startLesson(page, 0);
    const toggle = page.locator(`${CARD} .fpb-lesson-toggle`);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`${CARD} .fpb-lesson-steps`)).toHaveCount(0);
    await expect(page.locator(`${CARD} .fpb-lesson-current`)).toHaveText('Add a system limit');
    await page.locator(`${CARD} .fpb-lesson-close`).click();
    await startLesson(page, 0);
    await expect(page.locator(`${CARD} .fpb-lesson-toggle`)).toHaveAttribute('aria-expanded', 'false');
  });

  test('"Show the tool" marks the tool in the palette for a moment', async ({ page }) => {
    await open(page);
    await startLesson(page, 0);
    await page.locator(`${CARD} .fpb-lesson-show`).click();
    const entry = page.locator('.djs-palette .entry[data-action="fpb-systemlimit"]');
    await expect(entry).toHaveClass(/fpb-lesson-highlight/);
    await expect(entry).not.toHaveClass(/fpb-lesson-highlight/, { timeout: 5000 });
  });

  test('a step ticks with the model and goes back with undo and with deleting', async ({ page }) => {
    const errors = await open(page);
    await startLesson(page, 0);
    await new ModelerPage(page).createSystemLimit({ x: 600, y: 300 });
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await expect(page.locator(KICKER)).toHaveText('Lesson 1 of 7 · Step 2 of 5');
    await page.evaluate(() => window.fpbjs.get('commandStack').undo());
    await expect(page.locator(STEP(1))).not.toHaveClass(/is-done/);
    await page.evaluate(() => window.fpbjs.get('commandStack').redo());
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await page.evaluate(() => {
      const registry = window.fpbjs.get('elementRegistry');
      const limit = registry.filter((e) => e.type === 'fpb:SystemLimit')[0];
      window.fpbjs.get('modeling').removeElements([limit]);
    });
    await expect(page.locator(STEP(1))).not.toHaveClass(/is-done/);
    expect(errors).toEqual([]);
  });

  test('a change of language keeps the ticks and changes the texts', async ({ page }) => {
    await open(page);
    await startLesson(page, 1);
    await expect(page.locator(KICKER)).toHaveText('Lesson 2 of 7 · Step 1 of 3');
    const modeler = new ModelerPage(page);
    // on the upper border of the system limit (model 440..860 at y 100)
    const border = await at(page, 500, 100);
    await modeler.createEnergy(border);
    await modeler.renameElementAt(border, 'Electricity');
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await page.evaluate(() => window.fpbjs.get('fpbI18n').set('de'));
    await expect(page.locator(KICKER)).toHaveText('Lektion 2 von 7 · Schritt 2 von 3');
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await expect(page.locator(`${CARD} .fpb-lesson-title`)).toHaveText('Energie und Information');
  });

  test('a finished lesson offers the next one, which opens without a question', async ({ page }) => {
    await open(page);
    await startLesson(page, 2);
    const modeler = new ModelerPage(page);
    // right of the system limit, level with Drilling (model 575..725, 240..320)
    const machine = await at(page, 1000, 280);
    await modeler.createTechnicalResource(machine);
    await modeler.renameElementAt(machine, 'Drilling machine');
    await modeler.connectWithUsage(await at(page, 650, 280), machine);
    await expect(page.locator(KICKER)).toHaveText('Lesson 3 of 7 · done');
    await expect(page.locator(`${CARD} .fpb-lesson-outro`)).toHaveText('The model now shows what is converted and with what. One resource can also carry out several process operators.');
    expect((await lessons(page))[2].done).toBe(true);
    await page.locator(`${CARD} .fpb-lesson-next`).click();
    await expect(page.locator(KICKER)).toHaveText('Lesson 4 of 7 · Step 1 of 3');
    await expect(page.locator(DIALOG)).toHaveCount(0);
    expect(await active(page)).toBe(3);
  });

  test('going on from an untouched lesson does not mark it done', async ({ page }) => {
    await open(page);
    await startLesson(page, 0);
    await page.evaluate(() => window.fpbjs.get('fpbLessons').start(1));
    await expect(page.locator(KICKER)).toHaveText('Lesson 2 of 7 · Step 1 of 3');
    await page.evaluate(() => window.fpbjs.get('fpbLessons').start(2));
    await expect(page.locator(KICKER)).toHaveText('Lesson 3 of 7 · Step 1 of 2');
    const list = await lessons(page);
    expect(list.map((lesson) => lesson.done)).toEqual([false, false, false, false, false, false, false]);
    expect(await page.evaluate(() => window.fpbjs.get('fpbLessons').firstOpen())).toBe(0);
  });

  test('a lesson model opens without the report of the import', async ({ page }) => {
    await open(page);
    await startLesson(page, 6);
    await expect(page.locator('.fpb-notification[data-id="import.report"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.fpbjs.get('fpbValidation').getCounts().error)).toBe(3);
  });

  test('a lesson asks before it replaces an own model; cancel keeps the model', async ({ page }) => {
    await open(page);
    await new ModelerPage(page).createSystemLimit({ x: 600, y: 300 });
    const before = await processCount(page);
    const started = page.evaluate(() => window.fpbjs.get('fpbLessons').start(1));
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator(`${DIALOG} .fpb-dialog-title`)).toHaveText('Open another model?');
    await page.locator(`${DIALOG} [data-answer="cancel"]`).first().click();
    expect(await started).toBe(false);
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await processCount(page)).toBe(before);
    expect(await active(page)).toBe(null);
  });

  test('without storage in the browser the lessons run, without ticks to remember', async ({ page }) => {
    await page.addInitScript(() => {
      const broken = () => { throw new Error('storage blocked'); };
      Object.defineProperty(window, 'localStorage', { get: () => ({ getItem: broken, setItem: broken, removeItem: broken, key: broken, length: 0, clear: broken }) });
    });
    const errors = await open(page);
    await startLesson(page, 0);
    await page.locator(`${CARD} .fpb-lesson-toggle`).click();
    await expect(page.locator(`${CARD} .fpb-lesson-toggle`)).toHaveAttribute('aria-expanded', 'false');
    expect((await lessons(page)).every((lesson) => lesson.done === false)).toBe(true);
    expect(errors.filter((e) => /lesson/i.test(e))).toEqual([]);
  });

  test('starting twice at once imports once', async ({ page }) => {
    await open(page);
    const imports = await page.evaluate(() => new Promise((resolve) => {
      let count = 0;
      const eventBus = window.fpbjs.get('eventBus');
      eventBus.on('import.done', () => { count++; });
      const lessons = window.fpbjs.get('fpbLessons');
      Promise.all([lessons.start(1), lessons.start(1)]).then((results) => {
        setTimeout(() => resolve({ count, results }), 1500);
      });
    }));
    expect(imports.count).toBe(1);
    expect(imports.results.filter(Boolean)).toHaveLength(1);
    await expect(page.locator(KICKER)).toHaveText('Lesson 2 of 7 · Step 1 of 3');
  });

  test('another model or a new one ends the lesson', async ({ page }) => {
    await open(page);
    await startLesson(page, 1);
    await page.evaluate((data) => window.fpbjs.get('fpbFiles').openFile(new File([JSON.stringify(data)], 'temperieren.json'), undefined, { ask: false }), basis);
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await active(page)).toBe(null);
    await startLesson(page, 1);
    await page.evaluate(() => window.fpbjs.newModel());
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await active(page)).toBe(null);
  });

  test('the close button hides the card, the lesson can go on', async ({ page }) => {
    await open(page);
    await startLesson(page, 1);
    await page.locator(`${CARD} .fpb-lesson-close`).click();
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await active(page)).toBe(1);
    const imports = await page.evaluate(() => {
      let count = 0;
      window.fpbjs.get('eventBus').on('import.done', () => { count++; });
      window.fpbjs.get('fpbLessons').resume();
      return count;
    });
    expect(imports).toBe(0);
    await expect(page.locator(KICKER)).toHaveText('Lesson 2 of 7 · Step 1 of 3');
  });

  // --- found by playing every lesson on a laptop screen (2026-12-01) ---

  const LAPTOP = { width: 1440, height: 731 };

  /** Whether `selector` lies within the visible part of the card */
  const shown = (page, selector) => page.evaluate((s) => {
    const card = document.querySelector('.fpb-lesson').getBoundingClientRect();
    const element = document.querySelector(s);
    if (!element) {
      return false;
    }
    const r = element.getBoundingClientRect();
    return r.top >= card.top - 1 && r.bottom <= card.bottom + 1;
  }, selector);

  test('on a laptop screen the card scrolls to the current step and, at the end, to the next lesson', async ({ page }) => {
    const errors = await open(page, LAPTOP);
    await startLesson(page, 2);
    const modeler = new ModelerPage(page);
    const machine = await at(page, 1000, 280);
    await modeler.createTechnicalResource(machine);
    await modeler.renameElementAt(machine, 'Drilling machine');
    await expect(page.locator(STEP(2))).toHaveClass(/is-current/);
    await expect.poll(() => shown(page, `${STEP(2)}`)).toBe(true);
    await modeler.connectWithUsage(await at(page, 650, 280), machine);
    await expect(page.locator(KICKER)).toHaveText('Lesson 3 of 7 · done');
    await expect.poll(() => shown(page, `${CARD} .fpb-lesson-next`)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the next lesson begins at the top of the card, with its title and explanation', async ({ page }) => {
    await open(page, LAPTOP);
    await startLesson(page, 2);
    await page.evaluate(() => {
      const card = document.querySelector('.fpb-lesson');
      card.scrollTop = card.scrollHeight;
    });
    await page.evaluate(() => window.fpbjs.get('fpbLessons').next());
    await expect(page.locator(KICKER)).toHaveText('Lesson 4 of 7 · Step 1 of 3');
    await expect.poll(() => shown(page, `${CARD} .fpb-lesson-title`)).toBe(true);
  });

  test('in lesson 1 the view takes in the whole system limit once it is drawn', async ({ page }) => {
    await open(page, LAPTOP);
    await startLesson(page, 0);
    const canvas = await box(page, '.djs-container');
    // a little above the middle, where one clicks as readily as anywhere
    await new ModelerPage(page).createSystemLimit({ x: Math.round(canvas.width / 2), y: Math.round(canvas.height * 0.4) });
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await expect.poll(async () => {
      const limit = await box(page, '.djs-visual.fpb-systemlimit rect');
      return limit.y >= canvas.y && limit.y + limit.height <= canvas.y + canvas.height;
    }).toBe(true);
  });

  test('switching layers in a lesson shows no hint about navigation', async ({ page }) => {
    const errors = await open(page);
    await startLesson(page, 5);
    await new ModelerPage(page).decomposeAt(await at(page, 650, 340));
    await expect(page.locator(STEP(1))).toHaveClass(/is-done/);
    await page.locator('.fpb-breadcrumbs .fpb-breadcrumb').first().click();
    await expect(page.locator('.fpb-breadcrumbs')).toHaveText('Decomposition');
    const notes = await page.evaluate(() => window.fpbjs.get('fpbNotifications').list().map((note) => note.id));
    expect(notes).not.toContain('feedback.navigation');
    expect(errors).toEqual([]);
  });
});

test.describe('Lessons in the library', () => {

  test.beforeAll(() => {
    expect(libraryBuilt(), 'dist/fpbjs.js is missing, run `npm run build:lib` first').toBe(true);
  });

  test('without the option, and in read-only mode, there are no lessons', async ({ page }) => {
    await openLibraryPage(page);
    await createModeler(page);
    expect(await page.evaluate(() => window.fpb.get('fpbLessons').isEnabled())).toBe(false);
    expect(await page.evaluate(() => window.fpb.get('fpbLessons').start(0))).toBe(false);
    await page.evaluate(() => window.fpb.destroy());
    await createModeler(page, { options: { lessons: true, readOnly: true } });
    expect(await page.evaluate(() => window.fpb.get('fpbLessons').isEnabled())).toBe(false);
    await page.evaluate(() => window.fpb.destroy());
    await createModeler(page, { options: { lessons: true } });
    expect(await page.evaluate(() => window.fpb.get('fpbLessons').isEnabled())).toBe(true);
  });
});

test.describe('Lessons on a touch screen without sheets', () => {

  test('a swipe on the card moves neither the model beneath nor the canvas', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'the swipe is sent through CDP, which only Chromium has');
    const context = await browser.newContext({ viewport: { width: 1200, height: 700 }, hasTouch: true, isMobile: false });
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await page.evaluate(() => window.fpbjs.get('fpbLessons').start(4));
    await expect(page.locator(CARD)).toBeVisible();
    expect(await page.evaluate(() => window.fpbjs.get('fpbSheets').isActive())).toBe(false);
    // the model under the card: its system limit (model x 440) at about x 100 on screen
    const before = await page.evaluate(() => {
      const canvas = window.fpbjs.get('canvas');
      const vb = canvas.viewbox();
      canvas.viewbox({ x: 340, y: vb.y, width: vb.width, height: vb.height });
      const limit = window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:SystemLimit')[0];
      return { x: limit.x, y: limit.y, view: canvas.viewbox().x };
    });
    const card = await box(page, CARD);
    const x = card.x + card.width / 2;
    const cdp = await context.newCDPSession(page);
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await send('touchStart', [{ x, y: card.y + card.height - 20 }]);
    for (let i = 1; i <= 10; i++) {
      await send('touchMove', [{ x: x + 3 * i, y: card.y + card.height - 20 - 8 * i }]);
      await page.waitForTimeout(20);
    }
    await send('touchEnd', []);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => {
      const limit = window.fpbjs.get('elementRegistry').filter((e) => e.type === 'fpb:SystemLimit')[0];
      return { x: limit.x, y: limit.y, view: window.fpbjs.get('canvas').viewbox().x };
    });
    expect(after).toEqual(before);
    expect(await page.evaluate(() => window.fpbjs.get('commandStack').canUndo())).toBe(false);
    await context.close();
  });
});

test.describe('Lessons on narrow touch screens', () => {
  const { defaultBrowserType: a, ...phone } = devices['Pixel 5'];

  /** A phone held upright, as in sheets.spec.js */
  const keepScreenUpright = (page) => page.addInitScript(() => {
    const width = screen.width;
    const height = screen.height;
    Object.defineProperty(screen, 'width', { get: () => Math.min(width, height) });
    Object.defineProperty(screen, 'height', { get: () => Math.max(width, height) });
    Object.defineProperty(screen, 'orientation', {
      get: () => ({ type: 'portrait-primary', angle: 0, addEventListener() {}, removeEventListener() {} })
    });
    Object.defineProperty(window, 'orientation', { get: () => 0 });
  });

  test('the lesson is a bar on the canvas; a tap opens it as a sheet, which the model check replaces', async ({ browser }) => {
    const context = await browser.newContext(phone);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await keepScreenUpright(page);
    await page.goto('/');
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get && window.fpbjs.get('fpbSheets').isActive());
    await page.evaluate(() => window.fpbjs.get('fpbLessons').start(1));

    const bar = page.locator(`${CARD}.is-bar`);
    await expect(bar).toBeVisible();
    await expect(bar.locator('.fpb-lesson-current')).toHaveText('Put the energy “Electricity” on the upper border');
    await expect(bar.locator('.fpb-lesson-steps')).toHaveCount(0);
    const canvas = await box(page, '.djs-container');
    const barBox = await box(page, `${CARD}.is-bar`);
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
    expect(barBox.width).toBeGreaterThan(canvas.width * 0.6);

    await bar.locator('.fpb-lesson-toggle').tap();
    const sheet = page.locator('.fpb-sheet');
    await expect(sheet.locator('.fpb-sheet-title')).toHaveText('Lesson');
    await expect(sheet.locator('.fpb-lesson-steps > li')).toHaveCount(3);

    await page.evaluate(() => window.fpbjs.get('fpbValidation').openPanel());
    await expect(sheet.locator('.fpb-lesson-steps')).toHaveCount(0);
    await expect(bar).toBeVisible();

    await bar.locator('.fpb-lesson-toggle').tap();
    await expect(sheet.locator('.fpb-lesson-steps > li')).toHaveCount(3);
    expect(errors).toEqual([]);
    await context.close();
  });
});
