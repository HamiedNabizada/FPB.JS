import { describe, it, expect, vi, afterEach } from 'vitest';

import Share from '../../../app/fpb/share/Share.js';
import { encodeModel, deflate, inflate } from '../../../app/fpb/share/codec.js';

/**
 * The service fpbShare (035) after the final review of 2.2: the address of
 * the page stays when the host passes a location, the file name is cleaned,
 * an empty model gives no link, ?open= takes only http(s), sends no
 * credentials and refuses a file over 50 MB before loading it.
 */

const fill = (text, args) => text.replace(/\{(\w+)\}/g, (all, key) => (args && args[key] !== undefined ? String(args[key]) : all));

function service({ processes = [] } = {}) {
  const opened = [];
  const notes = [];
  const injector = {
    get: (name) => (name === 'fpbFiles'
      ? { openFile: (file) => { opened.push(file); return Promise.resolve(true); } }
      : { show: (note) => notes.push(note) })
  };
  const fpbjs = { get: () => ({ fire() {} }), getProcesses: () => processes };
  const share = new Share({ shareLink: true }, fpbjs, injector, fill, { on() {} });
  return { share, opened, notes };
}

const MODEL = [{ $type: 'fpb:Project', name: 'Linie 3 / Halle A', entryPoint: 'p' }, { process: { id: 'p' }, elementDataInformation: [] }];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fpbShare', () => {

  it('leaves the address of the page alone when the host passes a location', async () => {
    const replace = vi.spyOn(window.history, 'replaceState');
    const { share, opened } = service();
    const code = await encodeModel(MODEL);
    expect(await share.openFromLocation({ hash: '#m=' + code, search: '', pathname: '/elsewhere', href: 'https://host.example/elsewhere#m=' + code })).toBe(true);
    expect(opened).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('names the opened file after the project, cleaned like every file name', async () => {
    const { share, opened } = service();
    const code = await encodeModel(MODEL);
    await share.openFromLocation({ hash: '#m=' + code, search: '', pathname: '/', href: 'https://host.example/' });
    expect(opened[0].name).toBe('Linie 3 _ Halle A.json');
  });

  it('gives no link for a model without a process', async () => {
    const { share } = service({ processes: [{ $type: 'fpb:Project', name: 'P' }] });
    await expect(share.link()).rejects.toThrow('The model is empty: there is no process to export.');
  });

  it('opens only http and https addresses', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { share, opened, notes } = service();
    const where = { hash: '', search: '?open=' + encodeURIComponent('data:application/json,[]'), pathname: '/', href: 'https://host.example/' };
    expect(await share.openFromLocation(where)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(opened).toHaveLength(0);
    expect(notes[0].details).toBe('Only http and https addresses can be opened.');
  });

  it('loads a file without cookies or other credentials', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(MODEL), { status: 200 })));
    vi.stubGlobal('fetch', fetch);
    const { share, opened } = service();
    await share.openFromLocation({ hash: '', search: '?open=models/a.json', pathname: '/', href: 'https://host.example/app/' });
    expect(fetch).toHaveBeenCalledWith('https://host.example/app/models/a.json', expect.objectContaining({ credentials: 'omit' }));
    expect(opened[0].name).toBe('a.json');
  });

  it('refuses a file the server says is over 50 MB before loading it', async () => {
    const body = { blob: vi.fn() };
    const fetch = vi.fn(() => Promise.resolve({ ok: true, status: 200, headers: new Headers({ 'content-length': String(60 * 1024 * 1024) }), blob: body.blob }));
    vi.stubGlobal('fetch', fetch);
    const { share, opened, notes } = service();
    expect(await share.openFromLocation({ hash: '', search: '?open=https://x.example/big.json', pathname: '/', href: 'https://host.example/' })).toBe(false);
    expect(body.blob).not.toHaveBeenCalled();
    expect(opened).toHaveLength(0);
    expect(notes[0].details).toBe('The file is larger than 50 MB.');
  });
});

describe('inflate', () => {

  it('stops at a limit instead of filling the memory', async () => {
    const packed = await deflate(new Uint8Array(3 * 1024 * 1024));
    expect(packed.length).toBeLessThan(10 * 1024);
    await expect(inflate(packed, 1024 * 1024)).rejects.toThrow('The packed model is too large.');
    expect((await inflate(packed)).length).toBe(3 * 1024 * 1024);
  });
});
