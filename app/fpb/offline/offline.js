import { markText } from '../i18n/markText';

/**
 * The web app as an installable app that starts without a network (041).
 * Only the web app does this: the library leaves service workers to its
 * host. The service worker (app/sw.js) exists in a build only; app/app.js calls registerOffline.
 */

const UPDATE_TITLE = markText('A new version of FPB.js is ready');
const UPDATE_MESSAGE = markText('Reload to use it. FPB.js asks first if the model has unsaved changes.');
const RELOAD = markText('Reload');
const UNSAVED_TITLE = markText('Reload with unsaved changes?');
const UNSAVED_MESSAGE = markText('The model has changes that are in no file. The browser keeps a backup, and FPB.js offers it after the reload.');

/**
 * Says when a new version waits, and on the user's word lets it take over
 * and reloads the page. Never reloads on its own: unsaved work stays.
 *
 * @param {ServiceWorkerRegistration} registration
 * @param {ServiceWorkerContainer} container navigator.serviceWorker
 * The new version takes over only after `host.confirmReload()` agreed: with
 * unsaved changes the user is asked before, as the old files are dropped the
 * moment it takes over, and a page that then stayed would miss them (final
 * review of 041).
 *
 * @param {ServiceWorkerRegistration} registration
 * @param {ServiceWorkerContainer} container navigator.serviceWorker
 * @param {{ notify: Function, translate: Function, reload: Function,
 *   confirmReload: function(): Promise<boolean>, whenVisible: function(Function) }} host
 */
export function watchForUpdates(registration, container, host) {
  let asked = false;
  let offered = null;

  const offer = (worker) => {
    if (!worker || worker === offered) {
      return;
    }
    // a newer version replaces the offer of an older one (same key)
    offered = worker;
    host.notify({
      key: 'app.update',
      type: 'info',
      title: host.translate(UPDATE_TITLE),
      message: host.translate(UPDATE_MESSAGE),
      // with an action the message stays until it is answered or closed
      actions: [{
        label: host.translate(RELOAD),
        primary: true,
        run: () => host.confirmReload().then((confirmed) => {
          // the version that waits now: an older one may be gone
          const waiting = registration.waiting || offered;
          if (!confirmed || !waiting) {
            return;
          }
          asked = true;
          waiting.postMessage({ type: 'SKIP_WAITING' });
        })
      }]
    });
  };

  // an installed app may stay open for days: look again when it comes back
  host.whenVisible(() => {
    if (typeof registration.update === 'function') {
      Promise.resolve(registration.update()).catch(() => {});
    }
  });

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
    const translate = modeler.get('translate');
    watchForUpdates(registration, container, {
      notify: (options) => modeler.get('fpbNotifications').show(options),
      translate,
      reload: () => window.location.reload(),
      confirmReload: () => {
        const autosave = modeler.get('autosave', false);
        if (!autosave || !autosave.isDirty()) {
          return Promise.resolve(true);
        }
        return modeler.get('fpbDialogs').confirm({
          title: translate(UNSAVED_TITLE),
          message: translate(UNSAVED_MESSAGE),
          confirmLabel: translate(RELOAD)
        }).then((confirmed) => {
          if (confirmed) {
            // asked once: the warning before leaving does not ask again
            autosave.allowLeaving();
          }
          return confirmed;
        });
      },
      whenVisible: (fn) => document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          fn();
        }
      })
    });
  }).catch((error) => {
    // without it FPB.js works as before, only not offline
    console.warn('[FPB.JS] offline use not available:', error && error.message);
  });
}
