/** @jsx h */
import { h, render } from '@bpmn-io/properties-panel/preact';
import { getBBox } from 'diagram-js/lib/util/Elements';

import { is } from '../help/utils';
import { markText } from '../i18n/markText';
import { collectProcessShapes } from '../help/processShapes';
import { LESSONS } from './content';
import { buildModel } from './buildModel';
import { createView } from './view';
import { progressOf } from './progress';
import LessonCard from './LessonCard';

const DONE_KEY = 'fpbjs.lessons.done';
const COLLAPSED_KEY = 'fpbjs.lessons.collapsed';
// below this much room the card shows collapsed
const MIN_HEIGHT = 200;
// the room a collapsed card needs; with less below the palette it moves beside it
const COLLAPSED_HEIGHT = 96;
// below the bar of the layers at the top left
const TOP = 72;
const GAP = 12;
const HIGHLIGHT = 'fpb-lesson-highlight';
const HIGHLIGHT_TIME = 2600;
// the sheet of a lesson on narrow touch screens (016f E2)
const SHEET = 'lesson';
const SHEET_TITLE = markText('Lesson');
const BAR_GAP = 8;
// room around the model when the view takes it in, for the states on the borders
const FIT_MARGIN = 60;

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    // without storage the lessons run, they only forget
  }
}

/**
 * The lessons on VDI 3682 (037): a card at the bottom left of the canvas
 * with the explanation and the steps of one lesson. Each step ticks off when
 * the model meets it, however one got there. A lesson brings its start
 * model and opens it like a file; going from one lesson model to the next
 * asks nothing. Opening another model or a new one ends the lesson.
 *
 * On narrow touch screens the card is a bar on the canvas; a tap opens the
 * whole lesson as a sheet, and the bar stays when another sheet takes its
 * place.
 *
 * Only with the option `lessons: true` and not in read-only mode.
 * Fires `lessons.changed` ({ active, open }).
 */
export default function Lessons(eventBus, canvas, injector, translate, config, fpbjs) {
  this._eventBus = eventBus;
  this._canvas = canvas;
  this._injector = injector;
  this._translate = translate;
  this._config = config || {};
  this._fpbjs = fpbjs;

  // the lesson whose model is open, whether its card shows, the import of ours
  this._active = null;
  this._open = false;
  this._pending = null;
  this._loading = false;
  // an import runs: the model on the canvas changes under the active lesson
  this._importing = false;
  this._checkOpened = false;
  this._lastDone = null;
  // the last word for screen readers: { key, args } of the catalog, translated when drawn
  this._announcement = null;
  this._element = null;
  this._sheetBody = null;
  this._collapsedNow = undefined;
  this._tooLow = false;
  // a new lesson shows the card from its top, with title and explanation
  this._scrollTop = false;
  this._destroyed = false;

  // no checks while an import replaces the model: the layer switch of the
  // importer would check the old lesson against the new model (final review)
  // (the pause ends below, where the next lesson begins or the old one ends)
  eventBus.on('FPBJS.import', 3000, () => {
    this._importing = true;
  });

  const update = () => this._update();
  eventBus.on(['commandStack.changed', 'elements.changed', 'root.set', 'fpbValidation.changed',
    'i18n.changed', 'layerPanel.processSwitched'], update);
  eventBus.on(['fpbValidation.panelChanged', 'sheets.changed'], () => {
    this._noteCheck();
    this._update();
  });

  eventBus.on(['import.done', 'model.new'], () => {
    this._importing = false;
    if (this._pending !== null) {
      const index = this._pending;
      this._pending = null;
      // the report of the import says nothing a student needs: the card does
      const notifications = this._injector.get('fpbNotifications', false);
      if (notifications) {
        notifications.dismiss('import.report');
      }
      this._begin(index);
    } else if (this._active !== null) {
      this._end();
    }
  });
  eventBus.on('import.error', () => {
    this._importing = false;
    this._pending = null;
    this._update();
  });
  eventBus.on('readOnly.changed', () => {
    if (!this.isEnabled()) {
      this._end();
    }
  });
  eventBus.on('minimap.toggle', () => this._layout());
  // the hint that switching layers only navigates (ModelingFeedback) says
  // nothing a student needs in lesson 6 and covers the model: not while a
  // lesson runs (found by playing every lesson)
  eventBus.on('toolTips.processSwitched', 1500, () => (this._active !== null ? false : undefined));

  this._onResize = () => this._layout();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', this._onResize);
  }
  eventBus.on('diagram.destroy', () => {
    this._destroyed = true;
    this._unmount();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
  });
}

Lessons.$inject = ['eventBus', 'canvas', 'injector', 'translate', 'config', 'fpbjs'];

Lessons.prototype.isEnabled = function () {
  const readOnly = this._injector.get('readOnly', false);
  return this._config.lessons === true && !(readOnly && readOnly.isEnabled());
};

Lessons.prototype._doneIds = function () {
  try {
    const list = JSON.parse(read(DONE_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (error) {
    return [];
  }
};

/** The lessons with their title in the language of the interface and whether they are done */
Lessons.prototype.list = function () {
  const done = this._doneIds();
  return LESSONS.map((lesson, index) => ({
    index,
    id: lesson.id,
    key: lesson.title,
    title: this._translate(lesson.title),
    done: done.includes(lesson.id)
  }));
};

/** The first lesson not done yet; lesson 1 when all are */
Lessons.prototype.firstOpen = function () {
  const open = this.list().find((lesson) => !lesson.done);
  return open ? open.index : 0;
};

/** The lesson whose model is open, or null */
Lessons.prototype.active = function () {
  return this._active;
};

/** Whether the card is on the canvas */
Lessons.prototype.isOpen = function () {
  return this._open;
};

/**
 * Opens the start model of lesson `index` (0 for lesson 1) and shows its card.
 * Asks first when the model on the canvas is no lesson model and has
 * unsaved changes.
 *
 * @return {Promise<boolean>} true when the lesson started
 */
Lessons.prototype.start = function (index) {
  const lesson = LESSONS[index];
  if (!lesson || !this.isEnabled() || this._loading) {
    return Promise.resolve(false);
  }
  this._loading = true;
  const ask = this._active === null;
  const files = this._injector.get('fpbFiles', false);
  const finish = (started) => {
    this._loading = false;
    if (!started) {
      this._pending = null;
    }
    return started;
  };

  if (!lesson.start) {
    const confirm = ask && files ? files.confirmReplace() : Promise.resolve(true);
    return confirm.then((confirmed) => {
      if (!confirmed || !this.isEnabled()) {
        return finish(false);
      }
      this._pending = index;
      this._fpbjs.newModel();
      return finish(this._active === index);
    }, () => finish(false));
  }

  if (!files) {
    return Promise.resolve(finish(false));
  }
  const translate = this._translate;
  const title = translate('Lesson {number} {title}', { number: String(index + 1), title: translate(lesson.title) });
  const file = new File([JSON.stringify(buildModel(lesson.start, translate))], title + '.json', { type: 'application/json' });
  this._pending = index;
  const imported = this._whenImported(index);
  return files.openFile(file, undefined, { ask }).then((opened) => {
    if (!opened) {
      return finish(false);
    }
    return imported.then(finish);
  }, () => finish(false));
};

/** Resolves true once lesson `index` began after its import, false when the import failed */
Lessons.prototype._whenImported = function (index) {
  return new Promise((resolve) => {
    const eventBus = this._eventBus;
    const finish = () => {
      eventBus.off(['import.done', 'import.error', 'model.new'], finish);
      resolve(this._active === index);
    };
    // after the listener above, which begins the lesson
    eventBus.on(['import.done', 'import.error', 'model.new'], 500, finish);
  });
};

/** Shows the card of the active lesson again, without loading its model */
Lessons.prototype.resume = function () {
  if (this._active === null || this._open) {
    return;
  }
  this._open = true;
  this._update();
  this._changed();
};

/** Hides the card; the lesson stays active while its model is open */
Lessons.prototype.close = function () {
  if (!this._open) {
    return;
  }
  this._open = false;
  this._unmount();
  this._changed();
};

/** The sheets while they are in use, else null */
Lessons.prototype._sheets = function () {
  const sheets = this._injector.get('fpbSheets', false);
  return sheets && sheets.isActive() ? sheets : null;
};

/** Marks the tool of a step for a moment */
Lessons.prototype.show = function (selector) {
  const target = selector && document.querySelector(selector);
  if (!target) {
    return;
  }
  target.classList.remove(HIGHLIGHT);
  // a reflow, so that the animation starts again
  void target.offsetWidth;
  target.classList.add(HIGHLIGHT);
  setTimeout(() => target.classList.remove(HIGHLIGHT), HIGHLIGHT_TIME);
};

/** Starts the lesson after the active one */
Lessons.prototype.next = function () {
  if (this._active !== null && this._active + 1 < LESSONS.length) {
    return this.start(this._active + 1);
  }
  return Promise.resolve(false);
};

Lessons.prototype._begin = function (index) {
  this._active = index;
  this._open = true;
  this._lastDone = null;
  this._announcement = null;
  this._checkOpened = false;
  this._scrollTop = true;
  this._noteCheck();
  this._update();
  this._changed();
};

Lessons.prototype._end = function () {
  if (this._active === null && !this._open) {
    return;
  }
  this._active = null;
  this._open = false;
  this._unmount();
  this._changed();
};

Lessons.prototype._changed = function () {
  this._eventBus.fire('lessons.changed', { active: this._active, open: this._open });
};

/** Lesson 7 asks whether the list of the model check was open once */
Lessons.prototype._noteCheck = function () {
  const validation = this._injector.get('fpbValidation', false);
  if (this._active !== null && validation && validation.isPanelOpen()) {
    this._checkOpened = true;
  }
};

/** Collapsed as chosen, or because there is too little room */
Lessons.prototype._showCollapsed = function () {
  if (this._tooLow) {
    return true;
  }
  if (typeof this._collapsedNow === 'boolean') {
    return this._collapsedNow;
  }
  return read(COLLAPSED_KEY) === '1';
};

Lessons.prototype._toggle = function () {
  this._collapsedNow = !this._showCollapsed();
  this._tooLow = false;
  write(COLLAPSED_KEY, this._collapsedNow ? '1' : '0');
  this._update();
};

Lessons.prototype._view = function () {
  const project = this._fpbjs.getProjectDefinition && this._fpbjs.getProjectDefinition();
  const root = this._canvas.getRootElement();
  return createView(project ? collectProcessShapes(project) : [], root && is(root, 'fpb:Process') ? root : null, this._translate);
};

Lessons.prototype._update = function () {
  if (!this._open || this._active === null || this._destroyed || this._importing) {
    return;
  }
  const index = this._active;
  const lesson = LESSONS[index];
  const progress = progressOf(lesson, this._view(), { checkOpened: this._checkOpened });
  const before = this._lastDone;
  const ticked = before ? progress.done.map((value, at) => value && !before[at]) : [];
  this._announce(index, progress);
  if (lesson.steps.some((step, at) => step.fit && ticked[at])) {
    this._fit();
  }
  if (progress.finished) {
    const done = this._doneIds();
    if (!done.includes(lesson.id)) {
      write(DONE_KEY, JSON.stringify(done.concat(lesson.id)));
    }
  }
  const sheets = this._sheets();
  const card = (collapsed, onToggle, announcement) => (
    <LessonCard
      translate={this._translate}
      lesson={lesson}
      index={index}
      count={LESSONS.length}
      progress={progress}
      collapsed={collapsed}
      announcement={announcement}
      onToggle={onToggle}
      onClose={() => this.close()}
      onShow={(selector) => this.show(selector)}
      onNext={() => this.next()}
    />
  );
  const element = this._mount();
  element.classList.toggle('is-bar', Boolean(sheets));
  if (sheets) {
    render(card(true, () => sheets.open(SHEET, { title: SHEET_TITLE }), this._announcement), element);
    const body = sheets.current() === SHEET ? sheets.body() : null;
    if (body) {
      this._sheetBody = body;
      render(card(false, () => sheets.close(), null), body);
    } else {
      this._clearSheet();
    }
  } else {
    this._clearSheet();
    render(card(this._showCollapsed(), () => this._toggle(), this._announcement), element);
  }
  this._layout();
  if (!sheets) {
    this._scroll(progress, ticked.some(Boolean));
  }
};

/**
 * Keeps what matters in the card in sight on a low screen: the top for a
 * new lesson, the next step after a tick, the next lesson at the end
 * (found by playing every lesson on a laptop screen).
 */
Lessons.prototype._scroll = function (progress, changed) {
  const element = this._element;
  if (!element) {
    return;
  }
  if (this._scrollTop) {
    this._scrollTop = false;
    element.scrollTop = 0;
    return;
  }
  if (!changed) {
    return;
  }
  const target = progress.finished
    ? element.querySelector('.fpb-lesson-next') || element.querySelector('.fpb-lesson-outro')
    : element.querySelector('.fpb-lesson-steps > li.is-current');
  if (!target) {
    return;
  }
  const frame = element.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (box.bottom > frame.bottom) {
    element.scrollTop += box.bottom - frame.bottom + GAP;
  } else if (box.top < frame.top) {
    element.scrollTop -= frame.top - box.top + GAP;
  }
};

/**
 * Shows the whole layer with a margin, so that states on the borders can be
 * seen whole, and no larger than it is
 */
Lessons.prototype._fit = function () {
  const canvas = this._canvas;
  const root = canvas.getRootElement();
  const shapes = this._injector.get('elementRegistry').filter((element) => element !== root
    && !element.waypoints && element.type !== 'label' && typeof element.width === 'number');
  if (!shapes.length) {
    return;
  }
  const box = getBBox(shapes);
  const { width, height } = canvas.getSize();
  const scale = Math.min(1, (width - 2 * FIT_MARGIN) / box.width, (height - 2 * FIT_MARGIN) / box.height);
  if (!(scale > 0)) {
    return;
  }
  const outer = { width: width / scale, height: height / scale };
  canvas.viewbox({
    x: box.x + box.width / 2 - outer.width / 2,
    y: box.y + box.height / 2 - outer.height / 2,
    width: outer.width,
    height: outer.height
  });
};

/** Takes the lesson out of a sheet that shows something else now */
Lessons.prototype._clearSheet = function () {
  if (this._sheetBody) {
    render(null, this._sheetBody);
    this._sheetBody = null;
  }
};

/** A polite word for screen readers when a step ticks off or the lesson is done */
Lessons.prototype._announce = function (index, progress) {
  const before = this._lastDone;
  this._lastDone = progress.done.slice();
  if (!before) {
    return;
  }
  if (progress.finished && before.some((value) => !value)) {
    this._announcement = { key: markText('Lesson {number} of {count} · done'), args: { number: String(index + 1), count: String(LESSONS.length) } };
    return;
  }
  const ticked = progress.done.findIndex((value, at) => value && !before[at]);
  if (ticked !== -1) {
    this._announcement = { key: markText('Step {number} done'), args: { number: String(ticked + 1) } };
  }
};

Lessons.prototype._mount = function () {
  if (!this._element) {
    const element = this._element = document.createElement('aside');
    element.className = 'fpb-lesson';
    element.setAttribute('role', 'region');
    this._canvas.getContainer().appendChild(element);
  }
  this._element.setAttribute('aria-label', this._translate('Lesson'));
  return this._element;
};

Lessons.prototype._unmount = function () {
  const sheets = this._sheets();
  if (sheets && sheets.current() === SHEET) {
    sheets.close();
  }
  this._clearSheet();
  if (this._element) {
    render(null, this._element);
    this._element.remove();
    this._element = null;
  }
  this._collapsedNow = undefined;
  this._tooLow = false;
};

/**
 * Puts the card above the button of the overview, or beside the open
 * overview, and no higher than the room below the palette. With too little
 * room it shows collapsed.
 */
Lessons.prototype._layout = function () {
  const element = this._element;
  if (!element) {
    return;
  }
  if (element.classList.contains('is-bar')) {
    Object.assign(element.style, { left: BAR_GAP + 'px', right: BAR_GAP + 'px', bottom: BAR_GAP + 'px', width: 'auto', maxHeight: '' });
    return;
  }
  element.style.right = '';
  element.style.width = '';
  const container = this._canvas.getContainer();
  const frame = container.getBoundingClientRect();
  const palette = container.querySelector('.djs-palette');
  const map = container.querySelector('.djs-minimap');
  const toggle = map && map.querySelector('.toggle');
  const paletteBox = palette ? palette.getBoundingClientRect() : null;
  let left;
  let bottom;
  let top;
  let beside = false;
  if (map && map.classList.contains('open')) {
    const box = map.getBoundingClientRect();
    left = box.right - frame.left + GAP;
    bottom = frame.bottom - box.bottom;
    top = paletteBox && left < paletteBox.right - frame.left ? paletteBox.bottom - frame.top + GAP : TOP;
  } else {
    const anchor = toggle || map;
    const box = anchor ? anchor.getBoundingClientRect() : null;
    left = paletteBox ? paletteBox.left - frame.left : 20;
    bottom = box && box.height ? frame.bottom - box.top + GAP / 2 : 20;
    top = paletteBox ? paletteBox.bottom - frame.top + GAP : TOP;
    // a low canvas: no room below the palette, so beside it (final review)
    if (paletteBox && frame.height - bottom - top < COLLAPSED_HEIGHT) {
      left = paletteBox.right - frame.left + GAP;
      top = TOP;
      beside = true;
    }
  }
  // never lower than a collapsed card, which must stay readable
  const room = Math.max(COLLAPSED_HEIGHT, frame.height - bottom - top);
  element.style.left = Math.round(left) + 'px';
  element.style.bottom = Math.round(bottom) + 'px';
  element.style.maxHeight = Math.round(room) + 'px';
  const tooLow = (beside || room < MIN_HEIGHT) && this._collapsedNow !== false;
  if (tooLow !== this._tooLow) {
    this._tooLow = tooLow;
    this._update();
  }
};
