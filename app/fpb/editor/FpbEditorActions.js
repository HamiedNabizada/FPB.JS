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
 * Undo/redo (Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z) come from diagram-js.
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
      return false;
    }
    if (isPaste(event)) {
      clearTimeout(pasteTimer);
      // no paste event: only the copy of this tab is at hand
      pasteTimer = setTimeout(function () {
        pasteTimer = null;
        waitedAt = Date.now();
        fpbCopyPaste.pasteText(undefined);
      }, PASTE_WAIT);
      return false;
    }
  });

  function onCopy(event) {
    if (!copied || isTyping(event, injector)) {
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
    if (isTyping(event, injector) || isReadOnly(injector)) {
      return;
    }
    event.preventDefault();
    const late = !pasteTimer && Date.now() - waitedAt < 2000;
    clearTimeout(pasteTimer);
    pasteTimer = null;
    if (late) {
      return;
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
