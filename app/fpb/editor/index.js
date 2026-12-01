import EditorActionsModule from 'diagram-js/lib/features/editor-actions';
import KeyboardModule from 'diagram-js/lib/features/keyboard';
import PopupMenuModule from 'diagram-js/lib/features/popup-menu';
import FpbEditorActions from './FpbEditorActions';
import ToolShortcuts from './ToolShortcuts';
import KeyboardModeling from './KeyboardModeling';

export default {
  __depends__: [
    EditorActionsModule,
    KeyboardModule,
    PopupMenuModule
  ],
  __init__: ['fpbEditorActions', 'toolShortcuts', 'keyboardModeling'],
  fpbEditorActions: ['type', FpbEditorActions],
  toolShortcuts: ['type', ToolShortcuts],
  keyboardModeling: ['type', KeyboardModeling]
};
