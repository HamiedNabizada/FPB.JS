/**
 * The undo history over the layers (043; before: ends at every layer change).
 *
 * diagram-js keeps one command stack, and the commands in it refer to the
 * shapes of the layer they ran on. A switch (SwitchProcess) takes the shapes
 * of a layer off the canvas and puts the very same shapes back when the
 * layer comes again, so the commands of a layer fit again once it is on the
 * canvas. This service therefore keeps the history of each visit of a layer
 * as a segment, in the order of the visits:
 *
 * - a switch by the user stores the stack of the layer left as a segment
 *   (an empty one is dropped) and starts the new layer with an empty stack;
 * - undo() takes back on the canvas while there is something to take back;
 *   else it goes to the layer of the nearest segment before with a step,
 *   puts its stack back and takes that step back. redo() goes forward alike;
 * - a new step after going back drops the segments ahead, as diagram-js
 *   drops the steps ahead within a stack.
 *
 * Decomposing and composing rebuild layers, and confirmed dialogs (boundary
 * placement, removal of a decomposition) change the parent layer outside of
 * any command: they still end the whole history, as does an import.
 *
 * Exception: a switch carrying the hint `fpbTransient` only passes through a
 * layer and returns to the one it started from, as the PDF export does; it
 * leaves the history alone (keepHistory).
 */
export const LAYER_COMMANDS = [
  'process.switch',
  'processOperator.decompose',
  'systemLimit.compose'
];

// the commands after which the history ends
const BOUNDARY_COMMANDS = ['processOperator.decompose', 'systemLimit.compose'];
const OWN = 'fpb.layerHistory';

export default function LayerUndoBoundary(eventBus, commandStack, canvas, injector) {
  const self = this;
  let boundary = false;
  // a switch by the user: its target starts a new segment once it is done
  let switched = false;
  // a switch of this service, going to a segment: none of the above
  let moving = false;
  // keepHistory runs (PDF export): its switches only pass through
  let keeping = false;
  // the visits of layers; segments[pos] is the layer on the canvas, whose
  // steps are the live stack of diagram-js
  let segments = [];
  let pos = 0;

  const live = () => ({ stack: commandStack._stack.slice(), idx: commandStack._stackIdx });

  function put(segment) {
    commandStack._stack.length = 0;
    segment.stack.forEach((action) => commandStack._stack.push(action));
    commandStack._stackIdx = segment.idx;
    eventBus.fire('commandStack.changed', { trigger: OWN });
  }

  function reset() {
    segments = [{ layer: canvas.getRootElement(), stack: [], idx: -1 }];
    pos = 0;
  }

  BOUNDARY_COMMANDS.forEach(function (command) {
    eventBus.on('commandStack.' + command + '.postExecuted', function () {
      boundary = true;
    });
  });

  // a switch by the user (not one of this service, not one passing through):
  // the steps of the layer left are taken before the switch adds to them,
  // and kept once the switch went through (a failed one changes nothing)
  let leaving = null;
  const byUser = (event) => {
    const hints = (event.context && event.context.hints) || {};
    return !(moving || keeping || hints.fpbTransient || hints.fpbHistory);
  };
  eventBus.on('commandStack.process.switch.preExecute', function (event) {
    leaving = byUser(event) ? Object.assign({ layer: canvas.getRootElement() }, live()) : null;
  });
  eventBus.on('commandStack.process.switch.postExecuted', function (event) {
    if (!leaving || !byUser(event)) {
      return;
    }
    // the layer left keeps its steps; one without any is no stop on the way
    // back. Going somewhere drops nothing: only a new step does (below)
    segments[pos] = leaving;
    leaving = null;
    if (!segments[pos].stack.length) {
      segments.splice(pos, 1);
    }
    switched = true;
  });

  // Dialogs are answered outside of command execution. Low priority: clear
  // after the confirmed action has run, so it is not left undoable either.
  eventBus.on('confirmation.confirmed', 250, function () {
    commandStack.clear();
    reset();
  });

  eventBus.on(['import.done', 'model.new'], function () {
    reset();
  });

  // Fired after the outermost command has finished, so changing the stack is safe here.
  eventBus.on('commandStack.changed', function (event) {
    const trigger = event && event.trigger;
    // keepHistory puts everything back as it was: its switches are no steps
    // (final review of 043: a PDF export dropped the steps to redo elsewhere)
    if (moving || keeping || trigger === OWN || trigger === 'clear' || trigger === 'fpb.historyKept') {
      return;
    }
    if (boundary) {
      boundary = false;
      switched = false;
      commandStack.clear();
      reset();
      return;
    }
    if (switched) {
      switched = false;
      // the new layer starts with no steps: the switch itself is none
      commandStack.clear();
      segments.push({ layer: canvas.getRootElement(), stack: [], idx: -1 });
      pos = segments.length - 1;
      return;
    }
    // a new step: the steps taken back, on any layer, are gone; the steps
    // taken back form the end of the history, so the new step is the last
    if (trigger === 'execute') {
      dropTakenBack();
    }
  });

  function dropTakenBack() {
    const current = segments[pos];
    segments = segments.filter((segment, i) => {
      if (i === pos) {
        return true;
      }
      segment.stack = segment.stack.slice(0, segment.idx + 1);
      return segment.stack.length > 0;
    });
    pos = segments.indexOf(current);
  }

  /** Takes the layer of segment `j` onto the canvas with its steps, then runs `then` */
  function moveTo(j, then) {
    segments[pos] = Object.assign({ layer: canvas.getRootElement() }, live());
    const target = segments[j];
    if (canvas.getRootElement() !== target.layer) {
      moving = true;
      try {
        injector.get('modeling').switchProcess(target.layer, { fpbHistory: true });
      } finally {
        moving = false;
      }
    }
    pos = j;
    put(target);
    then();
    return true;
  }

  // The steps of all segments in order form the history: the steps done come
  // first, the steps taken back last. Undo takes back the latest done step,
  // redo takes the earliest taken back, on whatever layer they are.
  const done = (i) => (i === pos ? commandStack._stackIdx : segments[i].idx) >= 0;
  const takenBack = (i) => (i === pos
    ? commandStack._stackIdx < commandStack._stack.length - 1
    : segments[i].idx < segments[i].stack.length - 1);

  function latestDone() {
    for (let i = segments.length - 1; i >= 0; i--) {
      if (done(i)) {
        return i;
      }
    }
    return -1;
  }

  function earliestTakenBack() {
    for (let i = 0; i < segments.length; i++) {
      if (takenBack(i)) {
        return i;
      }
    }
    return -1;
  }

  /** Undo, also of a step on another layer (Ctrl+Z); false when there is none */
  this.undo = function () {
    const j = latestDone();
    if (j === -1) {
      return false;
    }
    if (j === pos) {
      commandStack.undo();
      return true;
    }
    return moveTo(j, () => commandStack.undo());
  };

  /** Redo, also of a step on another layer (Ctrl+Y); false when there is none */
  this.redo = function () {
    const j = earliestTakenBack();
    if (j === -1) {
      return false;
    }
    if (j === pos) {
      commandStack.redo();
      return true;
    }
    return moveTo(j, () => commandStack.redo());
  };

  this.canUndo = function () {
    return latestDone() !== -1;
  };

  this.canRedo = function () {
    return earliestTakenBack() !== -1;
  };

  eventBus.on('diagram.init', reset);
  reset();

  /**
   * Run `work` and leave the undo history as it was before.
   *
   * A transient switch is still a command and lands in the history, so after a
   * PDF export the first presses of undo would only walk back through the
   * export's own layer switches instead of the user's last change. diagram-js
   * has no way to run a command without recording it, so the recorded actions
   * are taken down beforehand and put back afterwards.
   */
  this.keepHistory = async function (work) {
    const recorded = commandStack._stack.slice();
    const position = commandStack._stackIdx;

    keeping = true;
    try {
      return await work();
    } finally {
      keeping = false;
      commandStack._stack.length = 0;
      recorded.forEach(function (action) {
        commandStack._stack.push(action);
      });
      commandStack._stackIdx = position;
      eventBus.fire('commandStack.changed', { trigger: 'fpb.historyKept' });
    }
  };

  self._segments = () => segments.map((segment, i) => ({ layer: segment.layer && segment.layer.id, steps: i === pos ? commandStack._stack.length : segment.stack.length, current: i === pos }));
}

LayerUndoBoundary.$inject = ['eventBus', 'commandStack', 'canvas', 'injector'];
