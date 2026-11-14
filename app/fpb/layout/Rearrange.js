import { layoutImportData, LAYOUT_CONSTANTS } from './AutoLayout';
import { serializeModel } from '../export/serializeModel';
import { isReadOnly } from '../read-only/ReadOnly';
import { getCtrlKey, keyLabel } from '../info/keyboardShortcuts';

/**
 * Arranging the layer on the canvas (feature 010a, button "Arrange" in the
 * toolbar). The first click tidies up: the arrangement of the drawing stays
 * (rows, left to right order, sides of the resources), overlaps and diagonal
 * lines go. A second click right after it arranges the layer anew from its
 * flows, as an import without positions does (VDI 3682 itself prescribes no
 * arrangement). Any other change in between (an edit, an undo, another
 * layer) makes the next click tidy again.
 *
 * Works on the current layer only: the undo history ends at a layer switch
 * (LayerUndoBoundary), so a change on other layers could not be taken back.
 *
 * Fires `rearrange.changed` when what the next click does changes.
 */
export default function Rearrange(eventBus, canvas, commandStack, elementRegistry, fpbjs, injector, translate) {
  this._eventBus = eventBus;
  this._canvas = canvas;
  this._commandStack = commandStack;
  this._elementRegistry = elementRegistry;
  this._fpbjs = fpbjs;
  this._injector = injector;
  this._translate = translate;
  this._tidied = null;
  this._running = false;

  const forget = () => {
    if (!this._running && this._tidied) {
      this._tidied = null;
      eventBus.fire('rearrange.changed', { next: 'tidy' });
    }
  };
  eventBus.on('commandStack.changed', forget);
  eventBus.on(['layerPanel.processSwitched', 'import.done', 'model.new'], forget);
}

Rearrange.$inject = ['eventBus', 'canvas', 'commandStack', 'elementRegistry', 'fpbjs', 'injector', 'translate'];

/** What the next click does: 'tidy' or 'anew' */
Rearrange.prototype.nextMode = function () {
  return this._tidied && this._tidied === this._canvas.getRootElement() ? 'anew' : 'tidy';
};

/** Can the layer on the canvas be arranged (a process with a SystemLimit, not read-only)? */
Rearrange.prototype.canRun = function () {
  if (isReadOnly(this._injector)) {
    return false;
  }
  return this._elementRegistry.filter((element) => element.type === 'fpb:SystemLimit').length > 0;
};

/**
 * Arranges the layer on the canvas. `mode` 'tidy' or 'anew', by default
 * what the next click does. Returns whether anything changed.
 */
Rearrange.prototype.run = function (mode = this.nextMode()) {
  if (!this.canRun()) {
    return false;
  }
  const root = this._canvas.getRootElement();
  this._eventBus.fire('dataStore.updateAll', {});
  const data = JSON.parse(serializeModel(this._fpbjs.getProcesses(), { indent: 0 }));
  const result = layoutImportData(data, { mode: mode === 'anew' ? 'all' : 'tidy', processes: [root.id] });
  const entry = result.data.find((item) => item && item.process && item.process.id === root.id);
  if (!entry) {
    return false;
  }

  const visual = new Map(entry.elementVisualInformation.map((item) => [item.id, item]));
  anchor(visual, this._elementRegistry.find((element) => element.type === 'fpb:SystemLimit'));
  const shapes = [];
  const connections = [];
  this._elementRegistry.forEach((element) => {
    const target = visual.get(element.id);
    if (!target || element === root || element.type === 'label') {
      return;
    }
    if (element.waypoints) {
      if (Array.isArray(target.waypoints) && !sameWaypoints(element.waypoints, target.waypoints)) {
        connections.push({ element, waypoints: target.waypoints.map((point) => ({ x: point.x, y: point.y })) });
      }
    } else if (typeof target.x === 'number') {
      const bounds = { x: target.x, y: target.y, width: target.width, height: target.height };
      if (['x', 'y', 'width', 'height'].some((key) => Math.abs(element[key] - bounds[key]) > 0.01)) {
        shapes.push({ element, bounds });
      }
    }
  });

  const changed = shapes.length > 0 || connections.length > 0;
  if (changed) {
    this._running = true;
    try {
      this._commandStack.execute('fpb.rearrange', { shapes, connections, mode });
    } finally {
      this._running = false;
    }
  }
  this._tidied = mode === 'tidy' ? root : null;
  this._eventBus.fire('rearrange.changed', { next: this.nextMode() });
  this._notify(mode, changed);
  return changed;
};

Rearrange.prototype._notify = function (mode, changed) {
  const translate = this._translate;
  const undo = translate('{key}+Z brings the old drawing back.', { key: keyLabel(getCtrlKey(), translate) });
  let message;
  if (mode === 'tidy') {
    message = changed
      ? translate('Layer tidied up. Click again to arrange it anew.')
      : translate('The layer is tidy already. Click again to arrange it anew.');
  } else {
    message = changed
      ? translate('Layer arranged anew.')
      : translate('Arranged anew, the layer looks as before.');
  }
  this._injector.get('fpbNotifications').show({
    key: 'rearrange',
    type: 'info',
    message: changed ? message + ' ' + undo : message
  });
};

/**
 * The layouter starts every layer at its origin. On the canvas the layer stays
 * where it is: the upper left corner of the SystemLimit keeps its place, as
 * far as nothing comes to lie left of or above the canvas margin.
 */
const CANVAS_MARGIN = LAYOUT_CONSTANTS.CANVAS_MARGIN;

function anchor(visual, systemLimit) {
  const placed = systemLimit && visual.get(systemLimit.id);
  if (!placed || typeof placed.x !== 'number') {
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  visual.forEach((item) => {
    (item.waypoints || [item]).forEach((point) => {
      if (typeof point.x === 'number') {
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
      }
    });
  });
  const dx = Math.max(systemLimit.x - placed.x, CANVAS_MARGIN - minX);
  const dy = Math.max(systemLimit.y - placed.y, CANVAS_MARGIN - minY);
  visual.forEach((item) => {
    (item.waypoints || [item]).forEach((point) => {
      if (typeof point.x === 'number') {
        point.x += dx;
        point.y += dy;
      }
    });
  });
}

function sameWaypoints(a, b) {
  return a.length === b.length && a.every((point, i) => Math.abs(point.x - b[i].x) < 0.01 && Math.abs(point.y - b[i].y) < 0.01);
}
