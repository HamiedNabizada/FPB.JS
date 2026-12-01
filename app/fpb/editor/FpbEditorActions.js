import { isCmd, isKey, isCopy, isPaste } from 'diagram-js/lib/features/keyboard/KeyboardUtil';

// how long Ctrl/Cmd+V waits for the paste event of the browser before it
// pastes the copy of this tab (Safari sends none when nothing editable has
// the focus)
const PASTE_WAIT = 150;

/**
 * FPB adjustments to the diagram-js editor actions and key bindings:
 * - removeSelection (Delete, Backspace) goes through fpbDelete, so deleting
 *   an element with consequences on another layer still asks first;
 * - selectAll (Ctrl/Cmd+A) selects every element of the current layer;
 * - copy and paste (Ctrl/Cmd+C, Ctrl/Cmd+V) through fpbCopyPaste, also
 *   between tabs (040): the keys let the copy and paste events of the browser
 *   through, which carry the text of the clipboard without asking the user.
 * Undo/redo (Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z): the keys of
 * diagram-js, the actions through layerUndoBoundary, also across layers (043).
 */
export default function FpbEditorActions(injector, eventBus, keyboard, selection, elementRegistry, canvas, fpbDelete, fpbCopyPaste) {

  eventBus.on('editorActions.init', function (event) {
    const editorActions = event.editorActions;

    if (editorActions.isRegistered('removeSelection')) {
      editorActions.unregister('removeSelection');
    }
    editorActions.register('removeSelection', function () {
      fpbDelete.remove(selection.get());
    });

    editorActions.register('copy', function () {
      fpbCopyPaste.copy(selection.get());
    });
    editorActions.register('paste', function () {
      fpbCopyPaste.paste();
    });

    // Ctrl/Cmd+Z and Ctrl/Cmd+Y also across layers (043)
    ['undo', 'redo'].forEach(function (action) {
      if (editorActions.isRegistered(action)) {
        editorActions.unregister(action);
      }
      editorActions.register(action, function () {
        const history = injector.get('layerUndoBoundary', false);
        if (history) {
          history[action]();
        } else {
          injector.get('commandStack')[action]();
        }
      });
    });

    editorActions.register('selectAll', function () {
      const root = canvas.getRootElement();
      selection.select(elementRegistry.filter(function (element) {
        return element !== root && element.type !== 'label' && element.parent;
      }));
    });
  });

  keyboard.addListener(function (context) {
    const event = context.keyEvent;
    if (isCmd(event) && isKey(['a', 'A'], event)) {
      injector.get('editorActions').trigger('selectAll');
      return true;
    }
  });

  // Copy and paste ahead of the bindings of diagram-js, which would prevent
  // the default and with it the events of the browser. `false` ends the
  // propagation without preventing the default.
  const container = canvas.getContainer();
  let copied = false;
  let pasteTimer = null;
  // presses of Ctrl/Cmd+V still waiting for their paste event
  let waiting = 0;
  // when the wait ran out and pasted: a late paste event must not paste twice
  let waitedAt = 0;

  keyboard.addListener(1500, function (context) {
    const event = context.keyEvent;
    // with Shift these keys align and distribute (Ctrl+Shift+C, Ctrl+Shift+V)
    if (event.shiftKey || isTyping(event, injector) || isReadOnly(injector)) {
      return;
    }
    if (isCopy(event)) {
      copied = Boolean(fpbCopyPaste.copy(selection.get()));
      // the copy event follows at once, or never (Safari): a later copy of
      // selected text must not get the model (final review of 040)
      setTimeout(function () {
        copied = false;
      }, 0);
      return false;
    }
    if (isPaste(event)) {
      clearTimeout(pasteTimer);
      waiting += 1;
      // no paste event: the latest copy of this site, as often as pressed
      pasteTimer = setTimeout(function () {
        const times = waiting;
        pasteTimer = null;
        waiting = 0;
        waitedAt = Date.now();
        for (let i = 0; i < times; i++) {
          fpbCopyPaste.pasteText(undefined);
        }
      }, PASTE_WAIT);
      return false;
    }
  });

  /**
   * An event of the drawing itself, not of a button or field that lies on
   * the canvas (the card of a lesson, the list of the model check)
   */
  function ofTheDrawing(event) {
    const target = event.target;
    const binding = keyboard.getBinding ? keyboard.getBinding() : null;
    return target === container || target === document.body || Boolean(binding && binding.contains && binding.contains(target));
  }

  function onCopy(event) {
    if (!copied || isTyping(event, injector) || !ofTheDrawing(event)) {
      return;
    }
    copied = false;
    const text = fpbCopyPaste.text();
    if (text && event.clipboardData) {
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    }
  }

  function onPaste(event) {
    if (isTyping(event, injector) || isReadOnly(injector) || !ofTheDrawing(event)) {
      return;
    }
    event.preventDefault();
    const late = !pasteTimer && Date.now() - waitedAt < 2000;
    if (late) {
      return;
    }
    // one press answered; the others keep waiting
    waiting = Math.max(0, waiting - 1);
    if (!waiting) {
      clearTimeout(pasteTimer);
      pasteTimer = null;
    }
    const data = event.clipboardData;
    fpbCopyPaste.pasteText(data ? data.getData('text/plain') : undefined);
  }

  container.addEventListener('copy', onCopy);
  container.addEventListener('paste', onPaste);
  eventBus.on('diagram.destroy', function () {
    clearTimeout(pasteTimer);
    container.removeEventListener('copy', onCopy);
    container.removeEventListener('paste', onPaste);
  });
}

FpbEditorActions.$inject = ['injector', 'eventBus', 'keyboard', 'selection', 'elementRegistry', 'canvas', 'fpbDelete', 'fpbCopyPaste'];

function isTyping(event, injector) {
  const directEditing = injector.get('directEditing', false);
  if (directEditing && directEditing.isActive()) {
    return true;
  }
  const target = event.target;
  return Boolean(target) && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(target.tagName) !== -1);
}

function isReadOnly(injector) {
  const readOnly = injector.get('readOnly', false);
  return Boolean(readOnly && readOnly.isEnabled());
}
