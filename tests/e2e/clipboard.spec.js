// tests/e2e/clipboard.spec.js
import { test, expect } from './support/test';
import { ImportPage } from './pages/ImportPage';
import basis from './fixtures/temperieren.json';
import { exportiere, nachIds } from './helpers/modelExport';

/**
 * E2E-Tests für Kopieren und Einfügen (Feature 024 H).
 *
 * Kopiert werden States, Operatoren und Ressourcen samt der Verbindungen
 * untereinander. Die Kopie bekommt neue IDs und eigene Daten.
 */

const clone = () => JSON.parse(JSON.stringify(basis));

async function vorbereiten(page) {
  const fehler = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  const importer = new ImportPage(page);
  await importer.goto();
  await importer.import(clone());
  return { importer, fehler };
}

/** Elemente über ihre Namen auswählen und der Zeichenfläche den Fokus geben */
async function auswaehlen(page, namen) {
  await page.evaluate((namen) => {
    const registry = window.fpbjs.get('elementRegistry');
    const elemente = namen.map((name) => registry
      .filter((e) => e.businessObject && e.businessObject.name === name && !e.waypoints && e.type !== 'label')[0]);
    window.fpbjs.get('selection').select(elemente);
    window.fpbjs.get('canvas').focus();
  }, namen);
}

const auswahlInfo = (page) => page.evaluate(() => window.fpbjs.get('selection').get().map((e) => ({
  id: e.id,
  typ: e.type,
  name: e.businessObject.name,
  x: e.x,
  y: e.y,
  ausgehend: e.outgoing.map((c) => c.type + ' -> ' + c.target.businessObject.name),
})));

const zaehle = (page, name) => page.evaluate((n) => window.fpbjs.get('elementRegistry')
  .filter((e) => e.businessObject && e.businessObject.name === n && !e.waypoints && e.type !== 'label').length, name);

test.describe('Kopieren zwischen Tabs (040)', () => {

  test('Strg+C in einem Tab, Strg+V in einem anderen fügt die Elemente samt Verbindung und Daten ein', async ({ page, context, browserName }) => {
    test.slow(browserName !== 'chromium', 'zwei Seiten mit Modell; WebKit braucht dafür unter Last über eine Minute');
    if (browserName === 'chromium') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    const { fehler } = await vorbereiten(page);
    const zweiter = await context.newPage();
    const fehlerZwei = [];
    zweiter.on('pageerror', (e) => fehlerZwei.push(e.message));
    await zweiter.setViewportSize({ width: 1600, height: 1000 });
    const importer = new ImportPage(zweiter);
    await importer.goto();
    await importer.import(clone());

    await page.bringToFront();
    // Rohstoff trägt ein Merkmal (Paket fpbch; ohne Merkmal fiel der Fehler nicht auf)
    await auswaehlen(page, ['Rohstoff', 'Warmprodukt', 'Prüfen']);
    await page.keyboard.press('Control+c');

    await zweiter.bringToFront();
    expect(await zaehle(zweiter, 'Prüfen')).toBe(1);
    await zweiter.evaluate(() => {
      window.fpbjs.get('selection').select([]);
      window.fpbjs.get('canvas').focus();
    });
    if (browserName === 'chromium') {
      await zweiter.keyboard.press('Control+v');
    } else if (browserName === 'firefox') {
      // Firefox leert die Daten künstlicher Einfügen-Ereignisse: der Text geht
      // direkt an die Stelle, an die das echte Ereignis ihn reicht
      const text = await page.evaluate(() => window.fpbjs.get('fpbCopyPaste').text());
      await zweiter.evaluate((t) => window.fpbjs.get('fpbCopyPaste').pasteText(t), text);
    } else {
      // Playwright reicht die Zwischenablage des Systems nur in Chromium durch:
      // hier trägt das Ereignis den Text, den der erste Tab abgelegt hat
      const text = await page.evaluate(() => window.fpbjs.get('fpbCopyPaste').text());
      await zweiter.evaluate((t) => {
        const data = new DataTransfer();
        data.setData('text/plain', t);
        window.fpbjs.get('canvas').getContainer().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, text);
    }
    await expect.poll(() => zaehle(zweiter, 'Prüfen')).toBe(2);
    expect(await zaehle(zweiter, 'Warmprodukt')).toBe(2);
    const kopie = await auswahlInfo(zweiter);
    expect(kopie.map((e) => e.name).sort()).toEqual(['Prüfen', 'Rohstoff', 'Warmprodukt']);
    expect(kopie.find((e) => e.name === 'Warmprodukt').ausgehend).toEqual(['fpb:Flow -> Prüfen']);
    // die Merkmale reisen mit
    const merkmale = await zweiter.evaluate(() => window.fpbjs.get('selection').get()
      .map((e) => (e.businessObject.characteristics || []).length));
    const original = await page.evaluate(() => window.fpbjs.get('elementRegistry')
      .filter((e) => ['Rohstoff', 'Warmprodukt', 'Prüfen'].includes(e.businessObject && e.businessObject.name) && !e.waypoints && e.type !== 'label')
      .map((e) => (e.businessObject.characteristics || []).length));
    expect(original.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(merkmale.reduce((a, b) => a + b, 0)).toBe(original.reduce((a, b) => a + b, 0));
    expect(fehler).toEqual([]);
    expect(fehlerZwei).toEqual([]);
  });

  test('anderer Text in der Zwischenablage stört das Einfügen der eigenen Kopie nicht', async ({ page }) => {
    await vorbereiten(page);
    await auswaehlen(page, ['Prüfen']);
    await page.keyboard.press('Control+c');
    // ein anderes Programm hat seither Text abgelegt, der Browser reicht ihn beim Einfügen herein
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'hallo');
      window.fpbjs.get('canvas').getContainer().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => zaehle(page, 'Prüfen')).toBe(2);
  });

  // Safari schickt kein Einfügen-Ereignis, solange nichts Bearbeitbares den Fokus hat
  const ohneEinfuegenEreignis = (page) => page.evaluate(() => {
    window.addEventListener('paste', (event) => event.stopImmediatePropagation(), true);
  });

  test('kommt kein Einfügen-Ereignis, fügt Strg+V die eigene Kopie ein, einmal', async ({ page }) => {
    await vorbereiten(page);
    await ohneEinfuegenEreignis(page);
    await auswaehlen(page, ['Prüfen']);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await expect.poll(() => zaehle(page, 'Prüfen')).toBe(2);
    await page.waitForTimeout(500);
    expect(await zaehle(page, 'Prüfen')).toBe(2);
  });

  test('ohne Einfügen-Ereignis nimmt Strg+V die jüngste Kopie, auch aus einem anderen Tab', async ({ page, context, browserName }) => {
    test.slow(browserName !== 'chromium', 'zwei Seiten mit Modell');
    await vorbereiten(page);
    const zweiter = await context.newPage();
    await zweiter.setViewportSize({ width: 1600, height: 1000 });
    const importer = new ImportPage(zweiter);
    await importer.goto();
    await importer.import(clone());
    await ohneEinfuegenEreignis(zweiter);
    // der zweite Tab kopiert zuerst, danach der erste: die Kopie des ersten ist die jüngste
    await auswaehlen(zweiter, ['Warmprodukt']);
    await zweiter.keyboard.press('Control+c');
    await page.bringToFront();
    await auswaehlen(page, ['Prüfen']);
    await page.keyboard.press('Control+c');
    await zweiter.bringToFront();
    await zweiter.evaluate(() => window.fpbjs.get('canvas').focus());
    await zweiter.keyboard.press('Control+v');
    await expect.poll(() => zaehle(zweiter, 'Prüfen')).toBe(2);
    expect(await zaehle(zweiter, 'Warmprodukt')).toBe(1);
  });

  test('ohne eigene Kopie und ohne Einfügen-Ereignis sagt eine Meldung, warum nichts kommt', async ({ page }) => {
    await vorbereiten(page);
    await ohneEinfuegenEreignis(page);
    await page.evaluate(() => window.fpbjs.get('canvas').focus());
    await page.keyboard.press('Control+v');
    await expect(page.locator('.fpb-notification').filter({ hasText: 'The browser does not let FPB.js read the clipboard' })).toBeVisible();
  });
});

test.describe('Kopieren und Einfügen', () => {

  test('Strg+C und Strg+V kopieren Auswahl samt Verbindungen mit neuen IDs', async ({ page }) => {
    const { fehler } = await vorbereiten(page);
    await auswaehlen(page, ['Warmprodukt', 'Prüfen']);
    const original = await auswahlInfo(page);

    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    // Strg+V wartet kurz auf das Einfügen-Ereignis des Browsers (040)
    await expect.poll(async () => (await auswahlInfo(page)).map((e) => e.id).join()).not.toBe(original.map((e) => e.id).join());

    const kopie = await auswahlInfo(page);
    expect(kopie).toHaveLength(2);
    expect(kopie.map((e) => e.name)).toEqual(['Warmprodukt', 'Prüfen']);
    expect(kopie.map((e) => e.typ)).toEqual(original.map((e) => e.typ));
    expect(kopie.map((e) => e.id)).not.toEqual(original.map((e) => e.id));
    expect(kopie[0].ausgehend).toEqual(['fpb:Flow -> Prüfen']);
    // versetzt eingefügt, nicht auf dem Original
    expect(kopie[0].x).toBe(original[0].x + 40);
    expect(kopie[0].y).toBe(original[0].y + 40);
    expect(fehler).toEqual([]);
  });

  test('die Kopie teilt ihre Daten nicht mit dem Original', async ({ page }) => {
    await vorbereiten(page);
    await auswaehlen(page, ['Warmprodukt']);

    const geteilt = await page.evaluate(() => {
      const copyPaste = window.fpbjs.get('fpbCopyPaste');
      const original = window.fpbjs.get('selection').get()[0];
      copyPaste.copy();
      const kopie = copyPaste.paste()[0];
      window.fpbjs.get('modeling').updateLabel(kopie, 'Kopie');
      return {
        identGeteilt: kopie.businessObject.identification === original.businessObject.identification,
        merkmaleGeteilt: kopie.businessObject.characteristics === original.businessObject.characteristics,
        uniqueIdentPasst: kopie.businessObject.identification.uniqueIdent === kopie.id,
        originalName: original.businessObject.name,
        kopieName: kopie.businessObject.name,
      };
    });

    expect(geteilt).toEqual({
      identGeteilt: false,
      merkmaleGeteilt: false,
      uniqueIdentPasst: true,
      originalName: 'Warmprodukt',
      kopieName: 'Kopie',
    });
  });

  test('ein Rückgängig nimmt das Einfügen samt Verbindungen zurück', async ({ page }) => {
    await vorbereiten(page);
    const vorher = await exportiere(page);
    await auswaehlen(page, ['Warmprodukt', 'Prüfen', 'Gutprodukt']);

    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await expect.poll(() => zaehle(page, 'Prüfen')).toBe(2);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);

    expect(nachIds(await exportiere(page))).toEqual(nachIds(vorher));
  });

  test('zweimal Einfügen legt die Kopien nebeneinander', async ({ page }) => {
    const { importer } = await vorbereiten(page);
    await auswaehlen(page, ['Warmprodukt']);
    const original = (await auswahlInfo(page))[0];

    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    await expect.poll(() => zaehle(page, 'Warmprodukt')).toBe(2);
    const erste = (await auswahlInfo(page))[0];
    await page.keyboard.press('Control+v');
    await expect.poll(() => zaehle(page, 'Warmprodukt')).toBe(3);
    const zweite = (await auswahlInfo(page))[0];

    expect(erste.x).toBe(original.x + 40);
    expect(zweite.x).toBe(original.x + 80);
    expect(new Set([original.id, erste.id, zweite.id]).size).toBe(3);
    expect(await importer.unresolvedReferences()).toEqual([]);
  });


  test('die Kopie eines Grenz-Zustands landet in der Systemgrenze, nicht darunter', async ({ page }) => {
    // Zufallstest 2026-11-07: die Kopie lag 40 px versetzt unter dem unteren Rand
    await vorbereiten(page);
    const lage = await page.evaluate(() => {
      const reg = window.fpbjs.get('elementRegistry');
      const sl = reg.filter((e) => e.type === 'fpb:SystemLimit')[0];
      const ausschuss = reg.filter((e) => e.businessObject && e.businessObject.name === 'Ausschuss' && e.type !== 'label')[0];
      const copyPaste = window.fpbjs.get('fpbCopyPaste');
      copyPaste.copy([ausschuss]);
      const [kopie] = copyPaste.paste();
      return {
        sl: { links: sl.x, oben: sl.y, rechts: sl.x + sl.width, unten: sl.y + sl.height },
        kopie: { links: kopie.x, oben: kopie.y, rechts: kopie.x + kopie.width, unten: kopie.y + kopie.height }
      };
    });
    // ganz innen, nicht auf dem Rand (der zählt 30 px weit)
    expect(lage.kopie.oben).toBeGreaterThan(lage.sl.oben + 5);
    expect(lage.kopie.unten).toBeLessThan(lage.sl.unten - 5);
    expect(lage.kopie.links).toBeGreaterThan(lage.sl.links + 5);
    expect(lage.kopie.rechts).toBeLessThan(lage.sl.rechts - 5);
    expect(await page.locator('dialog[open]').count()).toBe(0);
  });
});
