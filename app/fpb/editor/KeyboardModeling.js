import { isKey } from 'diagram-js/lib/features/keyboard/KeyboardUtil';

import { is } from '../help/utils';
import { getSystemLimit } from '../help/helpUtils';
import { markText } from '../i18n/markText';
import { typeName } from '../i18n/typeNames';
import { APPEND_MENU } from '../append/FpbAppend';

export const CONNECT_MENU = 'fpb-connect';

// the tools of the palette that place an element, by their data-action
const PALETTE_TYPES = {
  'fpb-systemlimit': 'fpb:SystemLimit',
  'fpb-product': 'fpb:Product',
  'fpb-energy': 'fpb:Energy',
  'fpb-information': 'fpb:Information',
  'fpb-processoperator': 'fpb:ProcessOperator',
  'fpb-technicalresource': 'fpb:TechnicalResource'
};

const STATES = ['fpb:Product', 'fpb:Energy', 'fpb:Information'];
// room between elements and from the border of the system limit
const GAP = 30;
const STEP = 40;
const MAX_TRIES = 400;
// elements whose tops lie this close count as one row when going through them
const ROW = 20;

const NEEDS_LIMIT = markText('Add a system limit first.');
const NO_ROOM = markText('There is no free place in sight. Make room or move the view.');
const NOTHING_TO_JOIN = markText('Nothing on this layer can be connected with it.');
const ONE_LIMIT = markText('A layer has one system limit only.');
const ENTRY_PARALLEL = markText('{type}: {name}, parallel flow');
const ENTRY_ALTERNATIVE = markText('{type}: {name}, alternative flow');
// the keys of the model check (validation/ModelChecker.js)
const UNNAMED = {
  state: markText('(state without a name)'),
  operator: markText('(process operator without a name)'),
  resource: markText('(technical resource without a name)'),
  element: markText('(element without a name)')
};
// a flow goes down at least this far, as in the context pad (LAYOUT_CONSTANTS)
const MIN_DISTANCE = 50;
// room around an element the view takes in
const FIT_MARGIN = 40;
const CONNECT_TITLE = markText('Connect with');
// the same title as the menu of the context pad
const APPEND_TITLE = markText('Append a connected element below');
const ENTRY = markText('{type}: {name}');

/**
 * Modeling without a mouse (039).
 *
 * - Enter or Space on a tool of the palette places its element at a free
 *   place in sight where the rules let it stand, selects it and opens its
 *   name. With the mouse the tool works as before.
 * - N selects the next element of the layer from the top left, Shift+N the
 *   one before, and brings it into sight.
 * - A opens the append menu of the selected element (or appends at once when
 *   there is one choice), C a list of the elements it may be connected with.
 *   The lists take arrow keys, typing and Enter.
 * - F2 opens the name of the selected element.
 *
 * Single keys only on the canvas and never while a name is typed; keys with
 * Ctrl, Alt or Cmd are left to others (see ToolShortcuts).
 */
export default function KeyboardModeling(injector, eventBus, keyboard, canvas, elementRegistry, elementFactory,
  modeling, rules, selection, popupMenu, translate) {
  this._injector = injector;
  this._canvas = canvas;
  this._elementRegistry = elementRegistry;
  this._elementFactory = elementFactory;
  this._modeling = modeling;
  this._rules = rules;
  this._selection = selection;
  this._popupMenu = popupMenu;
  this._translate = translate;

  popupMenu.registerProvider(CONNECT_MENU, this);

  // the palette lies in the container of the canvas; in the capture phase
  // the keyboard comes here before the entry's own handler (a11y), which
  // starts the drag of the mouse
  const container = canvas.getContainer();
  this._onPaletteKey = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    const entry = event.target && event.target.closest && event.target.closest('.djs-palette .entry');
    const type = entry && PALETTE_TYPES[entry.getAttribute('data-action')];
    if (!type || this._readOnly()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.place(type);
  };
  container.addEventListener('keydown', this._onPaletteKey, true);
  eventBus.on('diagram.destroy', () => container.removeEventListener('keydown', this._onPaletteKey, true));

  keyboard.addListener((context) => {
    const event = context.keyEvent;
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event, injector)) {
      return;
    }
    // going through the elements changes nothing: also when reading only
    if (isKey(['n', 'N'], event)) {
      this.selectNext(event.shiftKey ? -1 : 1);
      return true;
    }
    if (this._readOnly()) {
      return;
    }
    if (event.key === 'F2') {
      return this.rename() || undefined;
    }
    if (event.shiftKey) {
      return;
    }
    if (isKey(['a', 'A'], event)) {
      return this.openAppend() || undefined;
    }
    if (isKey(['c', 'C'], event)) {
      return this.openConnect() || undefined;
    }
  });
}

KeyboardModeling.$inject = ['injector', 'eventBus', 'keyboard', 'canvas', 'elementRegistry', 'elementFactory',
  'modeling', 'rules', 'selection', 'popupMenu', 'translate'];

KeyboardModeling.prototype._readOnly = function () {
  const readOnly = this._injector.get('readOnly', false);
  return Boolean(readOnly && readOnly.isEnabled());
};

KeyboardModeling.prototype._notify = function (key) {
  const notifications = this._injector.get('fpbNotifications', false);
  if (notifications) {
    notifications.show({ key: 'keyboard.modeling', type: 'info', message: this._translate(key) });
  }
};

/** The shapes of the layer on the canvas (no labels, no connections) */
KeyboardModeling.prototype._shapes = function () {
  const root = this._canvas.getRootElement();
  return this._elementRegistry.filter((element) => element !== root && element.parent
    && element.type !== 'label' && !element.waypoints && typeof element.x === 'number');
};

/** The single selected shape, or null */
KeyboardModeling.prototype._selected = function () {
  const selected = this._selection.get();
  return selected.length === 1 && !selected[0].waypoints && selected[0].type !== 'label' ? selected[0] : null;
};

/**
 * Places an element of `type` at a free place in sight where it may stand,
 * selects it and opens its name.
 *
 * @return {Object|null} the element, or null when there was no place
 */
KeyboardModeling.prototype.place = function (type) {
  const root = this._canvas.getRootElement();
  const limit = getSystemLimit(root);
  const inner = STATES.includes(type) || type === 'fpb:ProcessOperator';
  if (inner && !limit) {
    this._notify(NEEDS_LIMIT);
    return null;
  }
  if (type === 'fpb:SystemLimit' && limit) {
    this._notify(ONE_LIMIT);
    return null;
  }
  const shape = this._elementFactory.createShape({ type });
  const target = inner ? limit : root;
  // in sight first; a system limit or a resource that does not fit there
  // goes beside it and the view follows (a system limit is about as high as
  // a laptop screen; final review of 039)
  const position = this._freePlace(shape, target, limit, false)
    || (inner ? null : this._freePlace(shape, target, limit, true));
  if (!position) {
    this._notify(NO_ROOM);
    return null;
  }
  const created = this._modeling.createShape(shape, position, target);
  this._afterCreate(created);
  return created;
};

KeyboardModeling.prototype._afterCreate = function (element) {
  this._selection.select(element);
  this._bringIntoView(element);
  const directEditing = this._injector.get('directEditing', false);
  if (directEditing) {
    directEditing.activate(element);
  } else {
    this._canvas.focus();
  }
};

/**
 * The first free place from the middle of the view, row by row, where the
 * rules let the shape stand: in the system limit for states and operators,
 * beside it for technical resources, anywhere in sight for a system limit.
 */
KeyboardModeling.prototype._freePlace = function (shape, target, limit, wide) {
  const view = this._canvas.viewbox();
  const others = this._shapes().filter((element) => !is(element, 'fpb:SystemLimit'));
  const halfW = shape.width / 2;
  const halfH = shape.height / 2;
  let area = { x: view.x + GAP, y: view.y + GAP, width: view.width - 2 * GAP, height: view.height - 2 * GAP };
  if (wide) {
    // around the middle of the view, room for the shape three times over
    const width = Math.max(view.width, shape.width) * 3;
    const height = Math.max(view.height, shape.height) * 3;
    area = { x: view.x + view.width / 2 - width / 2, y: view.y + view.height / 2 - height / 2, width, height };
  }
  if (target === limit) {
    // wholly inside, clear of the border with its states
    area = intersect(area, { x: limit.x + GAP, y: limit.y + GAP, width: limit.width - 2 * GAP, height: limit.height - 2 * GAP });
  }
  if (!area || area.width < shape.width || area.height < shape.height) {
    // the limit lies out of sight: anywhere in it
    if (target === limit) {
      area = { x: limit.x + GAP, y: limit.y + GAP, width: limit.width - 2 * GAP, height: limit.height - 2 * GAP };
    } else {
      return null;
    }
  }
  const middle = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const candidates = [];
  // a coarser grid for the wide area keeps the number of tries small
  const step = wide ? STEP * 4 : STEP;
  for (let y = area.y + halfH; y <= area.y + area.height - halfH; y += step) {
    for (let x = area.x + halfW; x <= area.x + area.width - halfW; x += step) {
      candidates.push({ x: Math.round(x), y: Math.round(y) });
    }
  }
  if (wide) {
    candidates.unshift({ x: Math.round(middle.x), y: Math.round(middle.y) });
  }
  candidates.sort((a, b) => distance(a, middle) - distance(b, middle));
  const root = this._canvas.getRootElement();
  for (let i = 0; i < candidates.length && i < MAX_TRIES; i++) {
    const position = candidates[i];
    const box = { x: position.x - halfW, y: position.y - halfH, width: shape.width, height: shape.height };
    if (others.some((other) => overlaps(box, other))) {
      continue;
    }
    // a technical resource stays clear of the system limit, a system limit of everything
    if (is(shape, 'fpb:TechnicalResource') && limit && overlaps(box, limit)) {
      continue;
    }
    if (!this._rules.allowed('shape.create', { shape, target: target || root, position })) {
      continue;
    }
    return position;
  }
  return null;
};

/**
 * Brings the element into sight: the view moves to it, and zooms out (never
 * in) when it is larger than the view
 */
KeyboardModeling.prototype._bringIntoView = function (element) {
  const canvas = this._canvas;
  const view = canvas.viewbox();
  const inside = element.x >= view.x && element.y >= view.y
    && element.x + element.width <= view.x + view.width && element.y + element.height <= view.y + view.height;
  if (inside) {
    return;
  }
  const { width, height } = canvas.getSize();
  const scale = Math.min(view.scale, (width - 2 * FIT_MARGIN) / element.width, (height - 2 * FIT_MARGIN) / element.height);
  if (!(scale > 0)) {
    return;
  }
  const outer = { width: width / scale, height: height / scale };
  canvas.viewbox({
    x: element.x + element.width / 2 - outer.width / 2,
    y: element.y + element.height / 2 - outer.height / 2,
    width: outer.width,
    height: outer.height
  });
};

/** Selects the next (`direction` 1) or previous (-1) shape from the top left */
KeyboardModeling.prototype.selectNext = function (direction) {
  const shapes = readingOrder(this._shapes());
  if (!shapes.length) {
    return null;
  }
  const current = this._selected();
  const at = current ? shapes.indexOf(current) : -1;
  const next = at === -1
    ? shapes[direction > 0 ? 0 : shapes.length - 1]
    : shapes[(at + direction + shapes.length) % shapes.length];
  this._selection.select(next);
  this._canvas.scrollToElement(next);
  return next;
};

/** Opens the name of the selected element */
KeyboardModeling.prototype.rename = function () {
  const element = this._selected();
  const directEditing = this._injector.get('directEditing', false);
  if (!element || !directEditing) {
    return false;
  }
  directEditing.activate(element);
  return true;
};

/** The append menu of the selected element, or the one choice at once */
KeyboardModeling.prototype.openAppend = function () {
  const element = this._selected();
  const fpbAppend = this._injector.get('fpbAppend', false);
  if (!element || !fpbAppend || !fpbAppend.canAppend(element)) {
    return false;
  }
  const options = fpbAppend.getOptions(element);
  if (options.length === 1) {
    fpbAppend.append(element, options[0].type);
    return true;
  }
  this._popupMenu.open(element, APPEND_MENU, this._below(element), {
    title: this._translate(APPEND_TITLE), search: true, width: 240
  });
  return true;
};

/** A list of the elements the selected one may be connected with */
KeyboardModeling.prototype.openConnect = function () {
  const element = this._selected();
  if (!element) {
    return false;
  }
  if (!this._targets(element).length) {
    this._notify(NOTHING_TO_JOIN);
    return true;
  }
  this._popupMenu.open(element, CONNECT_MENU, this._below(element), {
    title: this._translate(CONNECT_TITLE), search: true, width: 280
  });
  return true;
};

/** Where a menu opens: below the element on the screen */
KeyboardModeling.prototype._below = function (element) {
  const view = this._canvas.viewbox();
  const frame = this._canvas.getContainer().getBoundingClientRect();
  const x = frame.left + (element.x - view.x) * view.scale;
  const y = frame.top + (element.y + element.height - view.y) * view.scale + 5;
  return { x, y, cursor: { x, y } };
};

/**
 * The connections `source` may get: for each element of the layer the kinds
 * the rules allow (`hint` as the entries of the context pad set it). As in
 * the context pad (final review of 039):
 * - a flow goes down only, to an element at least MIN_DISTANCE lower; this
 *   also keeps the inputs and outputs of a decomposed layer as they are;
 * - an operator that already has outgoing flows keeps their kind, so that
 *   normal and branching flows never mix (rule C9); one without offers the
 *   flow, the parallel and the alternative flow;
 * - an operator joins a technical resource with a usage.
 */
KeyboardModeling.prototype._targets = function (source) {
  const result = [];
  const kept = outgoingFlowHint(source);
  this._shapes().forEach((target) => {
    if (target === source) {
      return;
    }
    if (is(source, 'fpb:ProcessOperator') && is(target, 'fpb:TechnicalResource')) {
      const attrs = this._connectAttrs(source, target, 'Usage');
      if (attrs) {
        result.push({ target, attrs, hint: null });
      }
      return;
    }
    if (target.y <= source.y + MIN_DISTANCE) {
      return;
    }
    let hints = [kept];
    if (kept === undefined) {
      hints = is(source, 'fpb:ProcessOperator') ? [null, 'Parallel', 'Alternative'] : [null];
    }
    hints.forEach((hint) => {
      const attrs = this._connectAttrs(source, target, hint || undefined);
      if (attrs) {
        result.push({ target, attrs, hint });
      }
    });
  });
  return result;
};

/** The kind of connection the rules allow from `source` to `target` with `hint`, or null */
KeyboardModeling.prototype._connectAttrs = function (source, target, hint) {
  const before = source.TemporaryFlowHint;
  source.TemporaryFlowHint = hint;
  try {
    const allowed = this._rules.allowed('connection.create', { source, target });
    return allowed && typeof allowed === 'object' ? allowed : null;
  } finally {
    source.TemporaryFlowHint = before;
  }
};

KeyboardModeling.prototype.getPopupMenuEntries = function (source) {
  const entries = {};
  const translate = this._translate;
  this._targets(source).forEach(({ target, attrs, hint }) => {
    const name = (target.businessObject && target.businessObject.name) || translate(unnamed(target));
    const key = hint === 'Parallel' ? ENTRY_PARALLEL : (hint === 'Alternative' ? ENTRY_ALTERNATIVE : ENTRY);
    entries['connect-' + (hint || 'flow') + '-' + target.id] = {
      label: translate(key, { type: typeName(target.type, translate), name }),
      action: () => {
        this._modeling.connect(source, target, attrs);
        this._selection.select(source);
        this._canvas.focus();
      }
    };
  });
  return entries;
};

function isTyping(event, injector) {
  const directEditing = injector.get('directEditing', false);
  if (directEditing && directEditing.isActive()) {
    return true;
  }
  const target = event.target;
  return Boolean(target) && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(target.tagName) !== -1);
}

/**
 * The kind the outgoing flows of `source` have: 'Parallel', 'Alternative',
 * null for normal flows, undefined when there are none
 */
function outgoingFlowHint(source) {
  const flows = (source.outgoing || []).filter((connection) => is(connection, 'fpb:Flow') && !is(connection, 'fpb:Usage'));
  if (!flows.length) {
    return undefined;
  }
  if (flows.some((flow) => is(flow, 'fpb:ParallelFlow'))) {
    return 'Parallel';
  }
  if (flows.some((flow) => is(flow, 'fpb:AlternativeFlow'))) {
    return 'Alternative';
  }
  return null;
}

/** The words for an element without a name, as the model check says them */
function unnamed(element) {
  if (is(element, 'fpb:State')) {
    return UNNAMED.state;
  }
  if (is(element, 'fpb:ProcessOperator')) {
    return UNNAMED.operator;
  }
  if (is(element, 'fpb:TechnicalResource')) {
    return UNNAMED.resource;
  }
  return UNNAMED.element;
}

/** Rows from the top, each from the left: elements whose tops lie within ROW form a row */
function readingOrder(shapes) {
  const byTop = shapes.slice().sort((a, b) => a.y - b.y);
  const rows = [];
  byTop.forEach((shape) => {
    const row = rows[rows.length - 1];
    if (row && shape.y - row[0].y <= ROW) {
      row.push(shape);
    } else {
      rows.push([shape]);
    }
  });
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

function overlaps(box, other) {
  return box.x < other.x + other.width + GAP / 2 && other.x < box.x + box.width + GAP / 2
    && box.y < other.y + other.height + GAP / 2 && other.y < box.y + box.height + GAP / 2;
}

function intersect(a, b) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
