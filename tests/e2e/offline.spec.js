// tests/e2e/offline.spec.js
import fs from 'fs';
import http from 'http';
import path from 'path';
import { test, expect } from './support/test';

/**
 * The web app as an installable app that starts without a network (041).
 * The service worker exists in a build only: these tests serve dist/web as
 * dev.fpbjs.net does (the app at a path, the style sheets of dist/css at
 * /css) with a small server of their own. Build first: npm run build:web.
 */

const ROOT = path.join(__dirname, '..', '..', 'dist');
const BUILT = fs.existsSync(path.join(ROOT, 'web', 'sw.js'));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.aml': 'application/xml'
};

let server;
let base;

test.beforeAll(async () => {
  if (!BUILT) {
    return;
  }
  server = http.createServer((request, response) => {
    const url = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let file = null;
    if (url.startsWith('/app/')) {
      file = path.join(ROOT, 'web', url.slice(5) || 'index.html');
    } else if (url.startsWith('/css/')) {
      file = path.join(ROOT, 'css', url.slice(5));
    }
    if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, 'index.html');
    }
    if (!file || !file.startsWith(ROOT) || !fs.existsSync(file)) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://localhost:${server.address().port}/app/`;
});

test.afterAll(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test.describe('Installable and offline (041)', () => {
  test.skip(!BUILT, 'build the web app first: npm run build:web');

  test('the page names a manifest with name, icons and its own window', async ({ page, request }) => {
    await page.goto(base);
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await request.get(new URL(href, base).href)).json();
    expect(manifest.name).toBe('FPB.js');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    for (const icon of manifest.icons) {
      const answer = await request.get(new URL(icon.src, base).href);
      expect(answer.status(), icon.src).toBe(200);
    }
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable')).toBe(true);
  });

  test('once opened, FPB.js starts without a network, with its styles and the examples', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright runs service workers in Chromium only');
    await page.goto(base);
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.fpbjs && window.fpbjs.get);
    // the style sheets came from the cache: the palette has its look
    const styled = await page.evaluate(() => getComputedStyle(document.querySelector('.djs-palette')).position);
    expect(styled).toBe('absolute');
    const example = await page.evaluate(() => fetch('examples/temperieren.json').then((r) => r.ok));
    expect(example).toBe(true);
    await context.setOffline(false);
  });

  test('without a network a page that was never opened stays away, nothing pretends', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Playwright runs service workers in Chromium only');
    await page.goto(base);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    const answer = await page.evaluate(() => fetch('nowhere.json').then((r) => r.status, () => 'failed'));
    expect(answer).toBe('failed');
    await context.setOffline(false);
  });
});
