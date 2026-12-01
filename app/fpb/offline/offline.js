import { markText } from '../i18n/markText';

/**
 * The web app as an installable app that starts without a network (041).
 * Only the web app does this: the library leaves service workers to its
 * host. The service worker (app/sw.js) exists in a build only; app/app.js calls registerOffline.
 */

const UPDATE_TITLE = markText('A new version of FPB.js is ready');
const UPDATE_MESSAGE = markText('Reload to use it. FPB.js asks first if the model has unsaved changes.');
const RELOAD = markText('Reload');

/**
 * Says when a new version waits, and on the user's word lets it take over
 * and reloads the page. Never reloads on its own: unsaved work stays.
 *
 * @param {ServiceWorkerRegistration} registration
 * @param {ServiceWorkerContainer} container navigator.serviceWorker
 * @param {{ notify: Function, translate: Function, reload: Function }} host
 */
export function watchForUpdates(registration, container, host) {
  let asked = false;
  let shown = false;

  const offer = (worker) => {
    if (shown || !worker) {
      return;
    }
    shown = true;
    host.notify({
      key: 'app.update',
      type: 'info',
      title: host.translate(UPDATE_TITLE),
      message: host.translate(UPDATE_MESSAGE),
      // with an action the message stays until it is answered or closed
      actions: [{
        label: host.translate(RELOAD),
        primary: true,
        run: () => {
          asked = true;
          worker.postMessage({ type: 'SKIP_WAITING' });
        }
      }]
    });
  };

  // a version that came while the page was closed
  if (registration.waiting && container.controller) {
    offer(registration.waiting);
  }
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) {
      return;
    }
    worker.addEventListener('statechange', () => {
      // the first version has no page to replace: nothing to say
      if (worker.state === 'installed' && container.controller) {
        offer(worker);
      }
    });
  });
  container.addEventListener('controllerchange', () => {
    if (asked) {
      host.reload();
    }
  });
}

/** Registers the service worker of a build, beside the page */
export function registerOffline(modeler) {
  if (process.env.NODE_ENV !== 'production' || typeof navigator === 'undefined' || !navigator.serviceWorker) {
    return;
  }
  const container = navigator.serviceWorker;
  container.register('sw.js').then((registration) => {
    watchForUpdates(registration, container, {
      notify: (options) => modeler.get('fpbNotifications').show(options),
      translate: modeler.get('translate'),
      reload: () => window.location.reload()
    });
  }).catch((error) => {
    // without it FPB.js works as before, only not offline
    console.warn('[FPB.JS] offline use not available:', error && error.message);
  });
}
