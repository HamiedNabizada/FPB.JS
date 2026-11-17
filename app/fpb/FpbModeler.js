import Diagram from 'diagram-js';

import FpbjsModdle from './fpb-moddle';
import Ids from 'ids';

import inherits from 'inherits';
import {
    innerSVG
} from 'tiny-svg';

import {
    assign,
    isNumber,
    omit,
    isArray
} from 'min-dash';

import {
    domify,
    query as domQuery,
    remove as domRemove

} from 'min-dom';



import KeyboardMoveModule from 'diagram-js/lib/navigation/keyboard-move';
import MoveCanvasModule from 'diagram-js/lib/navigation/movecanvas';
import ZoomScrollModule from 'diagram-js/lib/navigation/zoomscroll';
import AlignElementsModule from 'diagram-js/lib/features/align-elements';
import AutoScrollModule from 'diagram-js/lib/features/auto-scroll';
import BendpointsModule from 'diagram-js/lib/features/bendpoints';
import KeyboardMoveSelectionModule from 'diagram-js/lib/features/keyboard-move-selection';
import MoveModule from 'diagram-js/lib/features/move';
import ResizeModule from 'diagram-js/lib/features/resize';
// English and German instead of diagram-js' i18n/translate (016h T1)
import I18nModule from './i18n';
import SelectionModule from 'diagram-js/lib/features/selection';
import OverlaysModule from 'diagram-js/lib/features/overlays';
// import AutoResize from 'diagram-js/lib/features/auto-resize'; // Disabled - allows free SystemLimit resize

// Grid functionality
import GridModule from 'diagram-js-grid';
import GridSnappingModule from 'diagram-js/lib/features/grid-snapping';
import MinimapModule from 'diagram-js-minimap';
import KeepSelectionVisibleModule from 'diagram-js/lib/features/keep-selection-visible';

// Fpb Specific Module 
import FpbCoreModule from './core'
import LabelEditingModule from './label';
import ContextPadModule from './context-pad';
import PaletteModule from './palette';
import ModelingModule from './modeling';
import LayersModule from './layers';
import JsonImporter from './importer';
import ChangesModule from './changes';
import ServicesModule from './services';
import TouchModule from './touch';
import EditorModule from './editor';
import SearchModule from './search';
import ReplaceModule from './replace';
import ValidationModule from './validation';
import AppendModule from './append';
import ClipboardModule from './clipboard';
import ShareModule from './share';
import LessonsModule from './lessons';
import AccessibilityModule from './a11y';
import PreviewModule from './preview';
import AutosaveModule from './autosave';
import LayoutModule from './layout';

// the style sheet of the diagram-js package, not an old copy (016b T7, 016c T4)
import 'diagram-js/assets/diagram-js.css';
// one set of design values and the interface font for every host (016c T1, T6)
import './theme/tokens.css';
import './theme/base.css';
import './theme/fonts.css';
import ThemeModule from './theme';
import NotificationsModule from './notifications';
import DialogsModule from './dialogs';
import InfoModule from './info';
import FilesModule from './files';
import StartModule from './start';
import SheetsModule from './sheets';
import ReadOnlyModule from './read-only';
import { DebounceInputModule } from '@bpmn-io/properties-panel';
import SnappingModule from 'diagram-js/lib/features/snapping';


const DEFAULT_OPTIONS = {
    width: '100%',
    height: '100%',
    position: 'relative'
};
export default function FpbModeler(options) {
    options = assign({}, DEFAULT_OPTIONS, options);


    this._options = options;
    this._moddle = this._createModdle(options);
    this._container = this._createContainer(options);

    this._init(this._container, this._moddle, options);

    this._fpbElements = [];
    this._project;
    this._processes = [];

}


inherits(FpbModeler, Diagram);


FpbModeler.prototype.getModules = function () {
    return this._modules;
};

FpbModeler.prototype._init = function (container, moddle, options) {

    const baseModules = options.modules || this.getModules();
    const additionalModules = options.additionalModules || [];
    const staticModules = [
            {
                fpbjs: ['value', this],
                moddle: ['value', moddle],
            }
        ];

    const diagramModules = [].concat(staticModules, baseModules, additionalModules);

    const diagramOptions = assign(omit(options, ['additionalModules']), {
        canvas: assign({}, options.canvas, { container: container }),
        modules: diagramModules
    });
    Diagram.call(this, diagramOptions);

    if (options && options.container) {
        this.attachTo(options.container);
    }
};

FpbModeler.prototype._modules = [
    KeyboardMoveModule,
    MoveCanvasModule,
    ZoomScrollModule,
    AlignElementsModule,
    AutoScrollModule,
    BendpointsModule,
    KeyboardMoveSelectionModule,
    MoveModule,
    ResizeModule,
    I18nModule,
    SelectionModule,
    OverlaysModule,
    GridModule,
    GridSnappingModule,
    MinimapModule,
    KeepSelectionVisibleModule,
    FpbCoreModule,
    ThemeModule,
    NotificationsModule,
    DialogsModule,
    InfoModule,
    FilesModule,
    // a model as a link, offered with the option shareLink (035)
    ShareModule,
    // lessons on VDI 3682, offered with the option lessons (037)
    LessonsModule,
    StartModule,
    SheetsModule,
    LabelEditingModule,
    ContextPadModule,
    PaletteModule,
    ModelingModule,
    LayersModule,
    JsonImporter,
    // edits and unsaved changes for hosts and the web app (032a)
    ChangesModule,
    ServicesModule,
    TouchModule,
    EditorModule,
    SearchModule,
    ReplaceModule,
    ValidationModule,
    AppendModule,
    ClipboardModule,
    // arranging the layer: tidy up, arrange anew (010a)
    LayoutModule,
    PreviewModule,
    AccessibilityModule,
    SnappingModule,
    AutosaveModule,
    ReadOnlyModule,
    // Debounced input for the properties panel: one undo step per pause
    DebounceInputModule
    // AML (./aml) is optional like the browser backup: the web app adds it,
    // library hosts pass it in additionalModules (fpbjs/aml)
    // AutoResize - disabled to allow free SystemLimit resize
];

FpbModeler.prototype._createContainer = function (options) {
    const container = domify('<div class="djs-container"></div>');
    assign(container.style, {
        width: ensureUnit(options.width),
        height: ensureUnit(options.height),
        position: options.position
    });
    return container;
};


FpbModeler.prototype._createModdle = function (options) {
    const moddleOptions = assign({}, this._moddleExtensions, options.moddleExtensions);
    const moddle = new FpbjsModdle(moddleOptions);
    return moddle;
};

FpbModeler.prototype.attachTo = function (parentNode) {
    if (!parentNode) {
        throw new Error('parentNode required');
    }
    // ensure we detach from the
    // previous, old parent
    this.detach();

    // unwrap jQuery if provided
    if (parentNode.get && parentNode.constructor.prototype.jquery) {
        parentNode = parentNode.get(0);
    }

    if (typeof parentNode === 'string') {
        parentNode = domQuery(parentNode);
    }

    parentNode.appendChild(this._container);

    this._emit('attach', {});

    this.get('canvas').resized();
};

FpbModeler.prototype.detach = function () {

    const container = this._container;
    const parentNode = container.parentNode;

    if (!parentNode) {
        return;
    }

    this._emit('detach', {});

    parentNode.removeChild(container);
};

FpbModeler.prototype._emit = function (type, event) {
    return this.get('eventBus').fire(type, event);
};

FpbModeler.prototype.on = function (event, priority, callback, target) {
    return this.get('eventBus').on(event, priority, callback, target);
};

FpbModeler.prototype.off = function (event, callback) {
    this.get('eventBus').off(event, callback);
};
/*
FpbModeler.prototype.getDefinitions = function () {
    return this._definitions;
};*/
/**
 * diagram-js removes only its own canvas; the wrapper this modeler put into
 * the host container stayed behind.
 */
FpbModeler.prototype.destroy = function () {

    // diagram destroy
    Diagram.prototype.destroy.call(this);

    // dom detach
    domRemove(this._container);
};

FpbModeler.prototype.clear = function () {

    this.get('elementRegistry').forEach(function (element) {
        const bo = element.businessObject;

        if (bo && bo.di) {
            delete bo.di;
        }
    });

    // Reset internal collections so clear() is self-contained. Without this,
    // every host integration has to remember to zero out _processes/_project
    // before importing — and forgetting it stacks ghost entries in the
    // LayerPanel on every reimport.
    this._processes = [];
    this._project = null;
    this._fpbElements = [];

    // remove drawn elements
    Diagram.prototype.clear.call(this);
};

/**
 * Start over with an empty model: canvas, layers, project and undo history.
 * The next shape placed creates a new project, as after a fresh start.
 *
 * Unlike clear() it empties the model lists in place, the data store and the
 * importer hold references to them.
 */
FpbModeler.prototype.newModel = function () {
    this._processes.length = 0;
    this._fpbElements.length = 0;
    this._project = null;

    const eventBus = this.get('eventBus');
    eventBus.fire('layerPanel.reset', {});

    // Canvas, element registry and command stack
    Diagram.prototype.clear.call(this);

    eventBus.fire('model.new', {});
};

function ensureUnit(val) {
    return val + (isNumber(val) ? 'px' : '');
}

FpbModeler.prototype._addFpbShape = function (fpbElement) {

    this._fpbElements.push(fpbElement);

    const canvas = this.get('canvas');
    const elementFactory = this.get('elementFactory');


    const fpbAttrs = assign({ businessObject: fpbElement }, fpbElement);
    const fpbShape = elementFactory.create('shape', fpbAttrs);
    return canvas.addShape(fpbShape);

};

FpbModeler.prototype._addFpbConnection = function (fpbElement) {

    this._fpbElements.push(fpbElement);

    const canvas = this.get('canvas');
    const elementFactory = this.get('elementFactory');
    const elementRegistry = this.get('elementRegistry');
    const fpbAttrs = assign({ businessObject: fpbElement }, fpbElement);

    const connection = elementFactory.create('connection', assign(fpbAttrs, {
        source: elementRegistry.get(fpbElement.source),
        target: elementRegistry.get(fpbElement.target)
    }),
        elementRegistry.get(fpbElement.source).parent);


    return canvas.addConnection(connection);

};


// a leftover of the old API (032a V10): it says so once per page
let addFpbElementsWarned = false;

/**
 * @deprecated since 2.1, removed in 3.0: import models with importJSON.
 */
FpbModeler.prototype.addFpbElements = function (fpbElements) {
    if (!addFpbElementsWarned) {
        addFpbElementsWarned = true;
        console.warn('FPB.js: addFpbElements is deprecated and goes in 3.0; import models with importJSON.');
    }
    if (!isArray(fpbElements)) {
        throw new Error('argument must be an array');
    }

    const shapes = [];
    const connections = [];

    fpbElements.forEach(function (fpbElement) {
        if (isFpbConnection(fpbElement)) {
            connections.push(fpbElement);
        } else {
            shapes.push(fpbElement);
        }
    });

    shapes.forEach(this._addFpbShape, this);

    connections.forEach(this._addFpbConnection, this);
};

FpbModeler.prototype.getFpbElements = function () {
    return this._fpbElements;
};

FpbModeler.prototype.setProjectDefinition = function (project) {
    this._project = project;
};

FpbModeler.prototype.getProjectDefinition = function () {
    return this._project;
}

FpbModeler.prototype.getProcesses = function () {
    return this._processes;
}
FpbModeler.prototype.getProcess = function (id) {
    let process;
    this._processes.forEach((pro) => {
        if (pro.process) {
            if (pro.process.id === id) {
                process = pro;
            }
        }
    })
    return process;
}
FpbModeler.prototype.getSelectedElements = function (processId) {
    let selectedElements = this.get('selection').get();
    let pro = this.getProcess(processId);
    let vsInfos = [];
    let dataInfos = [];
    let elementIds = [];

    // Bail out cleanly if the process was deleted while still marked as the
    // active selection — pro.elementVisualInformation would otherwise throw.
    if (!pro) {
        return { elementDataInformation: [], elementVisualInformation: [] };
    }

    selectedElements.forEach((el) => {
        elementIds.push(el.id);
    })
    while (elementIds.length > 0) {
        let id = elementIds.pop();
        pro.elementVisualInformation.forEach((vs) => {
            if (vs.id === id) {
                vsInfos.push(vs);
            }
        })
        pro.elementDataInformation.forEach((edi) => {
            if (edi.id === id) {
                dataInfos.push(edi);
            }
        })
    }
    return { elementDataInformation: dataInfos, elementVisualInformation: vsInfos }

}



function isFpbConnection(element) {
    return element.type === 'fpb:connection' || element.type === 'fpb:Usage';
}

// room around the drawing in an SVG export, see saveSVG
const SVG_EXPORT_MARGIN = 5;

FpbModeler.prototype.saveSVG = function (options, done) {
    if (!done) {
        done = options;
        options = {};
    }

    this._emit('saveSVG.start');

    let svg, err;

    try {
        const canvas = this.get('canvas');

        // Get the root element's layer which contains all visible content
        const rootElement = canvas.getRootElement();
        const contentNode = canvas.getGraphics(rootElement);
        const defsNode = domQuery('defs', canvas._svg);

        let contents = innerSVG(contentNode);
        
        // Fix SVG paths without fill="none" to prevent black fills
        contents = contents.replace(/<path([^>]*?)style="([^"]*?)"([^>]*?)>/g, function(match, before, styleContent, after) {
            // Only add fill="none" if no fill is specified and it's not a hit detection path
            if (!styleContent.includes('fill:') && !match.includes('djs-hit')) {
                const newStyle = styleContent + (styleContent.endsWith(';') ? '' : ';') + ' fill: none;';
                return '<path' + before + 'style="' + newStyle + '"' + after + '>';
            }
            return match;
        });
        
        // Clean defs from grid patterns
        let cleanDefs = '';
        if (defsNode) {
            const defsClone = defsNode.cloneNode(true);
            const gridPatterns = defsClone.querySelectorAll('pattern[id*="djs-grid-pattern"]');
            Array.prototype.forEach.call(gridPatterns, function(pattern) {
                if (pattern.parentNode) {
                    pattern.parentNode.removeChild(pattern);
                }
            });
            cleanDefs = '<defs>' + innerSVG(defsClone) + '</defs>';
        }

        // Measured without the selection and hover outlines, which diagram-js
        // draws only when needed: with them the size of the export depended
        // on what had been selected before. The margin keeps the outer half
        // of the strokes at the edge (as bpmn-js does since 18.22.1).
        const container = canvas.getContainer();
        container.classList.add('djs-outline-hidden');
        let measured;
        try {
            measured = contentNode.getBBox();
        } finally {
            container.classList.remove('djs-outline-hidden');
        }
        const margin = SVG_EXPORT_MARGIN;
        const bbox = {
            x: measured.x - margin,
            y: measured.y - margin,
            width: measured.width + 2 * margin,
            height: measured.height + 2 * margin
        };

        svg =
            '<?xml version="1.0" encoding="utf-8"?>\n' +
            '<!-- created with fpb.js / https://github.com/HamiedNabizada/FPB.JS -->\n' +
            '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
            'width="' + bbox.width + '" height="' + bbox.height + '" ' +
            'viewBox="' + bbox.x + ' ' + bbox.y + ' ' + bbox.width + ' ' + bbox.height + '" version="1.1">' +
            cleanDefs + contents +
            '</svg>';
    } catch (e) {
        console.error('SVG generation failed:', e);
        err = e;
    }

    this._emit('saveSVG.done', {
        error: err,
        svg: svg
    });

    done(err, svg);
};