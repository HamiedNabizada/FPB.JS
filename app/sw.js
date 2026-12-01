/* The service worker of the FPB.js web app (041): FPB.js starts without a
 * network once it was opened. The build puts the files of this version in
 * place of the two lines below (webpack.config.js, OfflineFiles).
 *
 * - install: keeps every file of this version in a cache of its own
 * - activate: drops the caches of older versions
 * - fetch: pages from the network, else the kept page; files from the cache,
 *   else the network
 * - a new version waits until the page asks for it (message SKIP_WAITING):
 *   the user decides when to reload, unsaved work stays
 */
/* global self, caches, fetch */
const VERSION = '__FPBJS_VERSION__';
const FILES = __FPBJS_FILES__;

const PREFIX = 'fpbjs-';
const CACHE = PREFIX + VERSION;
const PAGE = 'index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.indexOf(PREFIX) === 0 && key !== CACHE)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }
  if (request.mode === 'navigate') {
    // the page from the network, so that a new version is seen; offline the kept one
    event.respondWith(fetch(request).catch(() => caches.open(CACHE)
      .then((cache) => cache.match(PAGE))
      .then((page) => page || Response.error())));
    return;
  }
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(request, { ignoreSearch: true }))
    .then((kept) => kept || fetch(request)));
});
