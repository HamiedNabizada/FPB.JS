import { serializeModel } from '../export/serializeModel.js';
import { validateFileName } from '../files/fileName.js';
import { MAX_FILE_SIZE } from '../files/readModelFile.js';
import { encodeModel, decodeModel } from './codec.js';

/**
 * A model as a link (035), without a server: the model packed into the
 * address after "#m=" (the part after # never goes to the server), or a link
 * to a file online after "?open=" (short, for a QR code in a paper).
 *
 * The dialog "Export" offers the link only with the option `shareLink`
 * (the web app). Opening from the address is the host's call:
 * `fpbShare.openFromLocation()`; the web app does it on start. The opened
 * model goes the way of a dropped file (fpbFiles.openFile): the same check,
 * the same question before unsaved changes are replaced. Afterwards the
 * address no longer carries the model, so a reload does not open it again
 * over the edits. A link pasted into the address of a page that is already
 * open changes only the part after # and loads nothing: once the host has
 * called openFromLocation, such a change opens the model too.
 */
export default function Share(config, fpbjs, injector, translate, eventBus) {
  this._config = config || {};
  this._fpbjs = fpbjs;
  this._injector = injector;
  this._translate = translate;
  this._eventBus = eventBus;
  this._onHashChange = null;
}

Share.$inject = ['config', 'fpbjs', 'injector', 'translate', 'eventBus'];

/** Does the dialog "Export" offer the link? */
Share.prototype.isEnabled = function () {
  return this._config.shareLink === true;
};

/** The address the link starts with: this page, without its query and hash */
Share.prototype.base = function () {
  if (typeof window === 'undefined' || !window.location) {
    return '';
  }
  return window.location.origin + window.location.pathname;
};

/**
 * The link of the whole model.
 *
 * @param {{ layout?: boolean }} [options] layout: positions and sizes along
 *   (default true); without them the link is shorter and FPB.js lays the
 *   model out on opening
 * @return {Promise<string>}
 */
Share.prototype.link = function (options) {
  const layout = !options || options.layout !== false;
  this._fpbjs.get('eventBus').fire('dataStore.updateAll', {});
  // like XML, AML and PDF: an empty model gives no link that fails on opening
  if (!(this._fpbjs.getProcesses() || []).some((entry) => entry && entry.process)) {
    return Promise.reject(new Error(this._translate('The model is empty: there is no process to export.')));
  }
  const data = JSON.parse(serializeModel(this._fpbjs.getProcesses(), { withLayout: layout, indent: 0 }));
  return encodeModel(data).then((code) => this.base() + '#m=' + code);
};

/**
 * Opens the model an address carries ("#m=" or "?open="); resolves false
 * when it carries none or the model could not be opened (a message says why).
 *
 * @param {Location} [location] default window.location
 * @return {Promise<boolean>}
 */
Share.prototype.openFromLocation = function (location) {
  const where = location || (typeof window !== 'undefined' ? window.location : null);
  if (!where) {
    return Promise.resolve(false);
  }
  const own = !location;
  if (own) {
    this._listen();
  }
  const packed = /^#m=([^&]*)/.exec(where.hash || '');
  const address = new URLSearchParams(where.search || '').get('open');
  if (!packed && !address) {
    return Promise.resolve(false);
  }
  // the page's own address only; a location the host passes stays its own
  if (own) {
    this._clearAddress(where);
  }

  const translate = this._translate;
  const file = packed
    ? decodeModel(packed[1]).then((data) => new File([JSON.stringify(data)], projectName(data) + '.json'))
    : this._load(address, where);

  return file.then((opened) => this._injector.get('fpbFiles').openFile(opened), (error) => {
    this._injector.get('fpbNotifications').show({
      key: 'share.open',
      type: 'error',
      title: translate('The shared model could not be opened'),
      message: packed
        ? translate('The link is incomplete or damaged.')
        : translate('The file at {address} could not be loaded.', { address }),
      details: (error && error.message) || null
    });
    return false;
  });
};

/**
 * The file at an address of ?open=, relative to the page: only http and
 * https, without cookies or other credentials, at most 50 MB as the server
 * announces it (a picture that carries the model is read as bytes, 034).
 */
Share.prototype._load = function (address, where) {
  const translate = this._translate;
  let target = null;
  try {
    target = new URL(address, where.href || (typeof window !== 'undefined' ? window.location.href : undefined));
  } catch (error) {
    target = null;
  }
  if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:')) {
    return Promise.reject(new Error(translate('Only http and https addresses can be opened.')));
  }
  return fetch(target.href, { credentials: 'omit' }).then((response) => {
    if (!response.ok) {
      const answer = translate('The server answered {status}.', { status: String(response.status) });
      throw new Error(answer);
    }
    if (Number(response.headers.get('content-length')) > MAX_FILE_SIZE) {
      const tooLarge = translate('The file is larger than 50 MB.');
      throw new Error(tooLarge);
    }
    return response.blob();
  }).then((blob) => new File([blob], fileNameOf(target.href)));
};

/** A link pasted into the address of the open page opens its model */
Share.prototype._listen = function () {
  if (this._onHashChange || typeof window === 'undefined') {
    return;
  }
  this._onHashChange = () => {
    if (/^#m=/.test(window.location.hash || '')) {
      this.openFromLocation();
    }
  };
  window.addEventListener('hashchange', this._onHashChange);
  this._eventBus.on('diagram.destroy', () => {
    window.removeEventListener('hashchange', this._onHashChange);
  });
};

/** The address without "#m=" and without "?open=", the rest of it stays */
Share.prototype._clearAddress = function (where) {
  if (typeof history === 'undefined' || !history.replaceState) {
    return;
  }
  const query = new URLSearchParams(where.search || '');
  query.delete('open');
  const rest = query.toString();
  const hash = /^#m=/.test(where.hash || '') ? '' : (where.hash || '');
  history.replaceState(history.state, '', where.pathname + (rest ? '?' + rest : '') + hash);
};

/** The name of the project in a model, for the file name */
function projectName(data) {
  const project = Array.isArray(data) ? data.find((entry) => entry && entry.$type === 'fpb:Project') : null;
  const name = project && typeof project.name === 'string' ? project.name.trim() : '';
  // cleaned like every file name (forbidden characters, length)
  return name ? validateFileName(name).sanitized : 'model';
}

/** The last part of an address, as the name of the opened file */
function fileNameOf(address) {
  try {
    const name = decodeURIComponent(new URL(address, typeof window !== 'undefined' ? window.location.href : undefined).pathname.split('/').pop() || '');
    return name || 'model.json';
  } catch (error) {
    return 'model.json';
  }
}
