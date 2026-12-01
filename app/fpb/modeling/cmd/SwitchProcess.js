import { is } from '../../help/utils';
import {
    remove as collectionRemove
} from 'diagram-js/lib/util/Collections';


export default function SwitchProcess(canvas, modeling, elementFactory, eventBus) {
    this._canvas = canvas;
    this._modeling = modeling;
    this._elementFactory = elementFactory;
    this._eventBus = eventBus;
}

SwitchProcess.$inject = [
    'canvas',
    'modeling',
    'elementFactory',
    'eventBus'];

SwitchProcess.prototype.preExecute = function (context) {

    let process = context.process;
    let processFlows = [];
    let systemLimitFlows = [];
    let processShapes = [];
    let stateShapes = [];
    let systemlimit;
    (process.businessObject.elementsContainer || []).forEach(element => {
        if (is(element, 'fpb:Flow')) {
            processFlows.push(element);
        }
        else if (is(element, 'fpb:SystemLimit')) {
            systemlimit = element;
            if (systemlimit.businessObject.elementsContainer) {
                systemlimit.businessObject.elementsContainer.forEach(element => {
                    if (is(element, 'fpb:Flow')) {
                        systemLimitFlows.push(element);
                    } else {
                        stateShapes.push({ state: element, position: '' });
                    }
                })
            }
        }
        else {
            processShapes.push(element);
        }
    });
    context.stateShapes = stateShapes;
    context.systemLimit = systemlimit;
    context.processShapes = processShapes;
    context.processFlows = processFlows;
    context.systemLimitFlows = systemLimitFlows;
};

SwitchProcess.prototype.execute = function (context) {
    let process = context.process;
    let processFlows = context.processFlows;
    let systemLimitFlows = context.systemLimitFlows;
    let processShapes = context.processShapes;
    let stateShapes = context.stateShapes;
    let systemLimit = context.systemLimit;
    let canvas = this._canvas;
    // Clear the canvas and place the shapes
    canvas._clear();
    canvas.setRootElement(process, true);
    // the view of the layer comes from layers/LayerViews (016d V3)
    // This should be fail-safe — guard against processes imported without
    // a SystemLimit (incomplete AMLs / corrupt JSON snapshots).
    if (systemLimit) {
        canvas.addShape(systemLimit, process);
    }
    processShapes.forEach(element => {
        canvas.addShape(element, process)
    });
    if (systemLimit) {
        stateShapes.forEach(element => {
            canvas.addShape(element.state, systemLimit)
            // the name label of a state comes back as the same object, so
            // that the history of the layer still fits it (043, final review)
            const label = element.state.labels && element.state.labels[0];
            if (label) {
                canvas.addShape(label, systemLimit);
            }
        });
    }
    processFlows.forEach(element => {
        canvas.addConnection(element, process)
    });
    if (systemLimit) {
        systemLimitFlows.forEach(element => {
            canvas.addConnection(element, systemLimit)
        });
    }
}

SwitchProcess.prototype.postExecute = function (context) {
    let eventBus = this._eventBus;
    let process = context.process;

    const modeling = this._modeling;
    const stateShapes = context.stateShapes;

    // A state with a name shows it: its label came back in execute and gets
    // the name as it is now (another layer may have changed it); a state
    // without a label yet gets one. Before 043 every visit removed the label
    // and made a new one, and the steps recorded on an earlier visit went to
    // a label no longer on the canvas (final review of 043).
    stateShapes.forEach((state) => {
        if (state.state.businessObject.name) {
            modeling.updateLabel(state.state, state.state.businessObject.name);
        }
    });

    eventBus.fire('layerPanel.processSwitched', {
        selectedProcess: process
    });
    eventBus.fire('toolTips.processSwitched', {
        selectedProcess: process,
        // a switch that only passes through (PDF export) shows no hint
        transient: !!(context.hints && context.hints.fpbTransient)
    });
}