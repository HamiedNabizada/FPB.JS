import { isAny } from '../help/utils';
import { getSystemLimit } from '../help/helpUtils';
import { cloneModdle } from '../help/moddleClone';
import { markText } from '../i18n/markText';
import { toPayload, parsePayload } from './systemClipboard';

const COPYABLE = ['fpb:State', 'fpb:ProcessOperator', 'fpb:TechnicalResource'];
const CONNECTIONS = ['fpb:Flow', 'fpb:ParallelFlow', 'fpb:AlternativeFlow', 'fpb:Usage'];
const OFFSET = 40;

/**
 * Copy and paste of elements within the model (Feature 024 H).
 *
 * Copied are states, process operators and technical resources, together with
 * the connections between them. The copy gets new ids and its own data
 * (identification, characteristics), so editing it does not change the
 * original. A decomposition is not copied: the copy of a decomposed operator
 * is a plain operator.
 *
 * Own implementation instead of the diagram-js clipboard because FPB elements
 * carry their own business objects and the containers of the layer.
 */
export default function FpbCopyPaste(canvas, elementFactory, fpbFactory, commandStack, selection, injector, translate) {
  this._canvas = canvas;
  this._elementFactory = elementFactory;
  this._fpbFactory = fpbFactory;
  this._commandStack = commandStack;
  this._selection = selection;
  this._injector = injector;
  this._translate = translate;
  this._clipboard = null;
  // the last copy from another tab, so that pasting it again moves on
  this._foreign = null;
}

FpbCopyPaste.$inject = ['canvas', 'elementFactory', 'fpbFactory', 'commandStack', 'selection', 'injector', 'translate'];

const CANNOT_READ = markText('The browser does not let FPB.js read the clipboard, so nothing from another tab can be pasted. Copy in this tab works as before.');

const SHARED_KEY = 'fpbjs.clipboard';

function systemClipboard() {
  return typeof navigator !== 'undefined' ? navigator.clipboard : null;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

FpbCopyPaste.prototype.isEmpty = function () {
  return !this._clipboard || !this._clipboard.shapes.length;
};

/** Copies the elements (default: the selection). Returns what was copied. */
FpbCopyPaste.prototype.copy = function (elements) {
  const source = (elements || this._selection.get() || []).filter(function (element) {
    return element && isAny(element, COPYABLE) && element.type !== 'label';
  });
  if (!source.length) {
    return null;
  }

  const left = Math.min.apply(null, source.map(function (e) { return e.x; }));
  const top = Math.min.apply(null, source.map(function (e) { return e.y; }));
  const fpbFactory = this._fpbFactory;

  const shapes = source.map(function (element) {
    const bo = element.businessObject;
    return {
      type: element.type,
      dx: element.x - left,
      dy: element.y - top,
      width: element.width,
      height: element.height,
      name: bo.name || '',
      identification: bo.identification ? cloneModdle(fpbFactory, bo.identification) : null,
      characteristics: bo.characteristics ? cloneModdle(fpbFactory, bo.characteristics) : []
    };
  });

  const connections = [];
  source.forEach(function (element, index) {
    (element.outgoing || []).forEach(function (connection) {
      const targetIndex = source.indexOf(connection.target);
      if (targetIndex !== -1 && isAny(connection, CONNECTIONS)) {
        connections.push({ type: connection.type, from: index, to: targetIndex });
      }
    });
  });

  this._clipboard = { id: newId(), shapes: shapes, connections: connections, left: left, top: top, pastes: 0 };
  this._writeSystem(this._clipboard);
  this._share(this._clipboard);
  return this._clipboard;
};

/**
 * The copy also goes as text into the clipboard of the system, for another
 * tab (040). Without leave of the browser it stays in this tab only.
 */
FpbCopyPaste.prototype._writeSystem = function (clipboard) {
  const system = systemClipboard();
  if (!system || typeof system.writeText !== 'function') {
    return;
  }
  try {
    system.writeText(toPayload(clipboard)).catch(function () {});
  } catch (error) {
    // the copy in this tab still holds
  }
};

/**
 * The last copy of any tab of this site, kept in the storage of the browser
 * (final review of 040): Safari sends no paste event while nothing editable
 * has the focus, and without it a tab knew only its own copy, maybe an older
 * one. The latest copy wins, as in the clipboard.
 */
FpbCopyPaste.prototype._share = function (clipboard) {
  try {
    window.localStorage.setItem(SHARED_KEY, toPayload(clipboard));
  } catch (error) {
    // too large or no storage: the clipboard of the system still carries it
  }
};

FpbCopyPaste.prototype._shared = function () {
  try {
    return parsePayload(window.localStorage.getItem(SHARED_KEY));
  } catch (error) {
    return null;
  }
};

/**
 * Pastes after Ctrl/Cmd+V (040): the copy in `text` when it comes from
 * another tab, else the copy of this tab. `text` is what the paste event of
 * the browser carried, or undefined when the browser sent none (then only
 * the copy of this tab is at hand).
 *
 * @return {Array} the pasted elements
 */
FpbCopyPaste.prototype.pasteText = function (text) {
  // without the text of the browser, the latest copy of this site
  const foreign = text === undefined ? this._shared() : parsePayload(text);
  if (foreign && !(this._clipboard && foreign.id === this._clipboard.id) && this._buildable(foreign)) {
    // the same copy pasted again moves on, as within the tab
    const known = this._foreign && this._foreign.id === foreign.id ? this._foreign : foreign;
    this._foreign = known;
    return this.paste(known);
  }
  if (this.isEmpty()) {
    if (text === undefined) {
      this._notify(CANNOT_READ);
    }
    return [];
  }
  return this.paste();
};

/**
 * Whether the business data of a copy from elsewhere turns into objects:
 * tried before the paste command runs, as a failure inside it would leave
 * the command stack stuck (final review of 040)
 */
FpbCopyPaste.prototype._buildable = function (copy) {
  try {
    copy.shapes.forEach((shape) => {
      if (shape.identification) {
        cloneModdle(this._fpbFactory, shape.identification);
      }
      cloneModdle(this._fpbFactory, shape.characteristics || []);
    });
    return true;
  } catch (error) {
    return false;
  }
};

/** The text of the last copy of this tab, for the copy event of the browser */
FpbCopyPaste.prototype.text = function () {
  return this._clipboard ? toPayload(this._clipboard) : null;
};

FpbCopyPaste.prototype._notify = function (message) {
  const notifications = this._injector.get('fpbNotifications', false);
  if (notifications) {
    notifications.show({ key: 'clipboard.read', type: 'info', message: this._translate(message) });
  }
};

/**
 * Pastes the copy (default: the one of this tab) into the current layer,
 * slightly offset, and selects it.
 */
FpbCopyPaste.prototype.paste = function (clipboard) {
  const copy = clipboard || this._clipboard;
  if (!copy || !copy.shapes.length) {
    return [];
  }
  const systemLimit = this._systemLimit();
  if (!systemLimit) {
    return [];
  }
  const steps = copy.pastes + 1;
  const context = {
    clipboard: copy,
    systemLimit: systemLimit,
    root: this._canvas.getRootElement(),
    // next to the original, and the next paste next to that one
    origin: { x: copy.left + OFFSET * steps, y: copy.top + OFFSET * steps }
  };
  this._commandStack.execute('fpb.paste', context);
  copy.pastes = steps;

  if (context.created && context.created.length) {
    this._selection.select(context.created);
  }
  return context.created || [];
};

FpbCopyPaste.prototype._systemLimit = function () {
  const root = this._canvas.getRootElement();
  if (!root || !root.businessObject || !root.businessObject.elementsContainer) {
    return null;
  }
  return getSystemLimit(root);
};
