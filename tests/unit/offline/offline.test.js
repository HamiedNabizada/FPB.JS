// tests/unit/offline/offline.test.js
//
// A new version of the web app (041): FPB.js says that it waits and reloads
// only when the user asks.
import { describe, it, expect, vi } from 'vitest';

import { watchForUpdates } from '../../../app/fpb/offline/offline.js';

/** A thing with addEventListener and fire, as the browser's workers and registrations */
function target(props = {}) {
  const listeners = {};
  return Object.assign({
    addEventListener: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); },
    fire: (name) => (listeners[name] || []).forEach((fn) => fn())
  }, props);
}

function setup({ controller = {}, waiting = null, confirm = () => Promise.resolve(true) } = {}) {
  const registration = target({ waiting, installing: null, update: vi.fn() });
  const container = target({ controller });
  const notes = [];
  let visible = null;
  const host = {
    notify: (note) => notes.push(note),
    translate: (key) => key,
    reload: vi.fn(),
    confirmReload: vi.fn(confirm),
    whenVisible: (fn) => { visible = fn; }
  };
  watchForUpdates(registration, container, host);
  return { registration, container, notes, host, becomeVisible: () => visible && visible() };
}

/** A new worker that installs and waits */
function install(registration, worker = target({ state: 'installed', postMessage: vi.fn() })) {
  registration.installing = worker;
  registration.fire('updatefound');
  worker.fire('statechange');
  registration.installing = null;
  registration.waiting = worker;
  return worker;
}

describe('a new version of the web app (final review of 041)', () => {

  it('with unsaved changes the user is asked first; cancelled, nothing changes', async () => {
    const { registration, notes, host } = setup({ confirm: () => Promise.resolve(false) });
    const worker = install(registration);
    await notes[0].actions[0].run();
    expect(host.confirmReload).toHaveBeenCalled();
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it('the button reaches the version that waits now, also a newer one, which is offered again', async () => {
    const { registration, notes } = setup();
    install(registration);
    const newer = install(registration);
    expect(notes).toHaveLength(2);
    await notes[0].actions[0].run();
    expect(newer.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('looks for a new version whenever the page comes back into view', () => {
    const { registration, becomeVisible } = setup();
    becomeVisible();
    expect(registration.update).toHaveBeenCalled();
  });
});

describe('a new version of the web app', () => {

  it('is offered once it is installed, with a button to reload', () => {
    const { registration, notes } = setup();
    const worker = target({ state: 'installing', postMessage: vi.fn() });
    registration.installing = worker;
    registration.fire('updatefound');
    expect(notes).toHaveLength(0);
    worker.state = 'installed';
    worker.fire('statechange');
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('A new version of FPB.js is ready');
    expect(notes[0].actions[0].label).toBe('Reload');
  });

  it('takes over and reloads only when the user asks', async () => {
    const { registration, container, notes, host } = setup();
    const worker = target({ state: 'installed', postMessage: vi.fn() });
    registration.installing = worker;
    registration.fire('updatefound');
    worker.fire('statechange');
    // another tab let it take over: this one does not reload by itself
    container.fire('controllerchange');
    expect(host.reload).not.toHaveBeenCalled();
    await notes[0].actions[0].run();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    container.fire('controllerchange');
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('says nothing about the very first version', () => {
    const { registration, notes } = setup({ controller: null });
    const worker = target({ state: 'installed', postMessage: vi.fn() });
    registration.installing = worker;
    registration.fire('updatefound');
    worker.fire('statechange');
    expect(notes).toHaveLength(0);
  });

  it('offers a version that came while the page was closed', () => {
    const waiting = target({ state: 'installed', postMessage: vi.fn() });
    const { notes } = setup({ waiting });
    expect(notes).toHaveLength(1);
  });
});
