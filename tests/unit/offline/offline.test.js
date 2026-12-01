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

function setup({ controller = {}, waiting = null } = {}) {
  const registration = target({ waiting, installing: null });
  const container = target({ controller });
  const notes = [];
  const host = { notify: (note) => notes.push(note), translate: (key) => key, reload: vi.fn() };
  watchForUpdates(registration, container, host);
  return { registration, container, notes, host };
}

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

  it('takes over and reloads only when the user asks', () => {
    const { registration, container, notes, host } = setup();
    const worker = target({ state: 'installed', postMessage: vi.fn() });
    registration.installing = worker;
    registration.fire('updatefound');
    worker.fire('statechange');
    // another tab let it take over: this one does not reload by itself
    container.fire('controllerchange');
    expect(host.reload).not.toHaveBeenCalled();
    notes[0].actions[0].run();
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
