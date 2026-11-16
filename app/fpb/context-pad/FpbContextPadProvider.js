import { typeName } from '../i18n/typeNames';
import { is, isAny } from '../help/utils';
import { ELEMENT_GROUPS } from '../rules/RuleConstants';
import { getBusinessObjectFromElementsContainer, noOfUsageConnections, checkIfOnSystemBorder, getSystemLimit } from '../help/helpUtils';
import { assign } from 'min-dash';

// Import our new constants and utilities
import { 
  ELEMENT_TYPES, 
  CONTEXT_PAD_ICONS, 
  ENTRY_GROUPS, 
  ENTRY_IDS, 
  TOOLTIP_KEYS,
  FLOW_TYPES,
  UNAVAILABLE_CLASS,
  UNAVAILABLE_REASONS
} from './ContextPadConstants';
import { canChangeType, CHANGE_TYPE_MENU } from '../replace/ChangeTypeMenuProvider';
import { APPEND_MENU } from '../append/FpbAppend';
import { 
  ContextHelper, 
  ConnectionUtils, 
  ElementValidationUtils, 
  ElementTypeUtils 
} from './ContextPadUtils';


export default function FpbContextPadProvider(
  config, injector, eventBus,
  contextPad, modeling, elementFactory,
  connect, create,
  canvas, fpbRuleProvider, translate) {
  config = config || {};
  contextPad.registerProvider(this);
  this._connect = connect;
  this._modeling = modeling;
  this._contextPad = contextPad;
  this._elementFactory = elementFactory;
  this._create = create;
  this._canvas = canvas;
  this._rules = fpbRuleProvider;
  this._translate = translate;
  this._eventBus = eventBus;

  // Initialize context helper for element lookups
  this._contextHelper = new ContextHelper(canvas);

  if (config.autoPlace !== false) {
    this._autoPlace = injector.get('autoPlace', false);
  }

  // Deletion incl. the confirmation for other layers (shared with the Delete key)
  this._fpbDelete = injector.get('fpbDelete');
  this._popupMenu = injector.get('popupMenu', false);
  this._fpbAppend = injector.get('fpbAppend', false);
  this._notifications = injector.get('fpbNotifications', false);

  // the pad and its menus close when the language changes; opened again
  // they speak the new one (016h V3)
  const self = this;
  eventBus.on('i18n.changed', function () {
    contextPad.close();
    if (self._popupMenu) {
      self._popupMenu.close();
    }
  });
}
FpbContextPadProvider.$inject = [
  'config.contextPad',
  'injector',
  'eventBus',
  'contextPad',
  'modeling',
  'elementFactory',
  'connect',
  'create',
  'canvas',
  'fpbRuleProvider',
  'translate',
  'config'
];



FpbContextPadProvider.prototype.getContextPadEntries = function (element) {
  // the service, so the entries speak the language in effect (016h)
  const translate = this._translate;
  const connect = this._connect;
  const modeling = this._modeling;
  const eventBus = this._eventBus;
  const self = this;

  // Get process context using helper
  const context = this._contextHelper.getProcessContext();
  const { process, systemLimit, processOperators, states, technicalResources } = context;

  function removeElement() {
    self._fpbDelete.remove([element]);
  }

  function startConnect(event, element, autoActivate) {
    // Determine flow hint from event using utility
    const hint = ConnectionUtils.getFlowHintFromEvent(event);
    element.TemporaryFlowHint = hint;

    // Calculate source position using utility
    const sourcePos = ConnectionUtils.getConnectionSourcePosition(element);
    connect.start(event, element, sourcePos, autoActivate);
  };

  function compose(event, element) {
    modeling.composeProcess(element);
  };
  function decompose(event, element) {
    modeling.decomposeProcessOperator(element);
  }

  // Helper functions using utilities
  const anyOutgoingFlowOfType = (element, type) => ElementValidationUtils.anyOutgoingFlowOfType(element, type);
  const noOfElementsUnderTheSource = (source, container, minDistance) => ElementValidationUtils.countElementsUnderSource(source, container, minDistance);
  const technicalResourcesAvailable = (source, technicalResources) => ElementValidationUtils.technicalResourcesAvailable(source, technicalResources);


  const pad = {};
  
  // Get clean element type for tooltips using utility
  const elementType = typeName(element.type, translate);

  /**
   * An entry shown grey instead of hidden (036): its name and why it is not
   * offered; a click (or a tap, touch has no hover) tells the reason and
   * does nothing else
   */
  const notifications = this._notifications;
  function unavailable(id, className, name, reasonKey) {
    const reason = translate(reasonKey);
    return {
      [id]: {
        group: ENTRY_GROUPS.EDIT,
        className: className + ' ' + UNAVAILABLE_CLASS,
        title: name + '. ' + reason,
        action: {
          click: function () {
            if (notifications) {
              notifications.show({ key: 'contextPad.unavailable', type: 'info', message: reason });
            }
          }
        }
      }
    };
  }
  
  // No ContextPad for labels
  if (element.type === ELEMENT_TYPES.LABEL) {
    return pad;
  }

  // Delete entry for all element types
  assign(pad, {
    [ENTRY_IDS.DELETE]: {
      group: ENTRY_GROUPS.EDIT,
      className: CONTEXT_PAD_ICONS.REMOVE,
      title: translate(TOOLTIP_KEYS.REMOVE, { type: elementType }),
      action: {
        click: removeElement,
        dragstart: removeElement
      }
    }
  });
  // Append a new connected element below this one
  if (this._fpbAppend && this._popupMenu && this._fpbAppend.canAppend(element)) {
    const fpbAppend = this._fpbAppend;
    const popupMenu = this._popupMenu;
    assign(pad, {
      [ENTRY_IDS.APPEND]: {
        group: ENTRY_GROUPS.EDIT,
        className: CONTEXT_PAD_ICONS.APPEND,
        title: translate(TOOLTIP_KEYS.APPEND),
        action: {
          click: function (event, target) {
            const options = fpbAppend.getOptions(target);
            if (options.length === 1) {
              fpbAppend.append(target, options[0].type);
              return;
            }
            const padNode = event.target.closest('.djs-context-pad') || event.target;
            const padRect = padNode.getBoundingClientRect();
            popupMenu.open(target, APPEND_MENU, {
              x: padRect.left,
              y: padRect.bottom + 5,
              cursor: { x: event.x, y: event.y }
            }, { title: translate(TOOLTIP_KEYS.APPEND), search: false, width: 240 });
          }
        }
      }
    });
  }

  // Change the type of a state or of a branching, keeping id and connections
  if (this._popupMenu && canChangeType(element)) {
    const popupMenu = this._popupMenu;
    assign(pad, {
      [ENTRY_IDS.CHANGE_TYPE]: {
        group: ENTRY_GROUPS.EDIT,
        className: CONTEXT_PAD_ICONS.CHANGE_TYPE,
        title: translate(TOOLTIP_KEYS.CHANGE_TYPE),
        action: {
          click: function (event, target) {
            // The pad's own box (ContextPad#getPad is deprecated in diagram-js 15)
            const padNode = event.target.closest('.djs-context-pad') || event.target;
            const padRect = padNode.getBoundingClientRect();
            popupMenu.open(target, CHANGE_TYPE_MENU, {
              x: padRect.left,
              y: padRect.bottom + 5,
              cursor: { x: event.x, y: event.y }
            }, {
              title: translate(TOOLTIP_KEYS.CHANGE_TYPE),
              search: false,
              width: 240
            });
          }
        }
      }
    });
  }

  // ContextPad for States (Product, Information, Energy)
  if (is(element, ELEMENT_TYPES.STATE)) {
    // Nothing free below: one grey entry says why (036); an output on the
    // lower border ends the process and stays without one
    if (element.outgoing.length === 0 && noOfElementsUnderTheSource(element, processOperators) === 0 &&
        !(systemLimit && checkIfOnSystemBorder(systemLimit, element) === 'onBottomBorder')) {
      assign(pad, unavailable(ENTRY_IDS.CONNECT, CONTEXT_PAD_ICONS.CONNECT,
        translate(TOOLTIP_KEYS.CONNECT_WITH_PROCESS_OPERATOR, { type: elementType }), UNAVAILABLE_REASONS.NO_OPERATOR_BELOW));
    }
    // Show all connection types if no outgoing flows and ProcessOperators available below
    if (element.outgoing.length === 0 && noOfElementsUnderTheSource(element, processOperators) > 0) {
      assign(pad, {
        [ENTRY_IDS.CONNECT]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.CONNECT,
          title: translate(TOOLTIP_KEYS.CONNECT_WITH_PROCESS_OPERATOR, { type: elementType }),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        },
        [ENTRY_IDS.CONNECT_PARALLEL]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.PARALLEL_CONNECTION,
          title: translate(TOOLTIP_KEYS.PARALLEL_USED, { type: elementType }),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        },
        [ENTRY_IDS.CONNECT_ALTERNATIVE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.ALTERNATIVE_CONNECTION,
          title: translate(TOOLTIP_KEYS.ALTERNATIVE_PROCESS),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        }
      });
    }
    // Show additional flow types when outgoing flows exist
    if (element.outgoing.length > 0 && noOfElementsUnderTheSource(element, processOperators) > 0) {
      if (anyOutgoingFlowOfType(element, FLOW_TYPES.ALTERNATIVE_FLOW)) {
        assign(pad, {
          [ENTRY_IDS.CONNECT_PARALLEL]: {
            group: ENTRY_GROUPS.EDIT,
            className: CONTEXT_PAD_ICONS.PARALLEL_CONNECTION,
            title: translate(TOOLTIP_KEYS.PARALLEL_USED, { type: elementType }),
            action: {
              click: startConnect,
              dragstart: startConnect
            }
          }
        });
      }
      if (anyOutgoingFlowOfType(element, FLOW_TYPES.PARALLEL_FLOW)) {
        assign(pad, {
          [ENTRY_IDS.CONNECT_ALTERNATIVE]: {
            group: ENTRY_GROUPS.EDIT,
            className: CONTEXT_PAD_ICONS.ALTERNATIVE_CONNECTION,
            title: translate(TOOLTIP_KEYS.ALTERNATIVE_FLOW),
            action: {
              click: startConnect,
              dragstart: startConnect
            }
          }
        });
      }
    }
  };
  // ProcessOperator - no flow conditions, all types are shown
  if (is(element, ELEMENT_TYPES.PROCESS_OPERATOR)) {
    if (noOfElementsUnderTheSource(element, states) > 0) {
      assign(pad, {
        [ENTRY_IDS.CONNECT]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.CONNECT,
          title: translate(TOOLTIP_KEYS.CONNECT_WITH_STATES, { type: elementType }),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        },
        [ENTRY_IDS.CONNECT_PARALLEL]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.PARALLEL_CONNECTION,
          title: translate(TOOLTIP_KEYS.PARALLEL_PROCESS),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        },
        [ENTRY_IDS.CONNECT_ALTERNATIVE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.ALTERNATIVE_CONNECTION,
          title: translate(TOOLTIP_KEYS.ALTERNATIVE_PROCESS),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        }
      });
    } else {
      assign(pad, unavailable(ENTRY_IDS.CONNECT, CONTEXT_PAD_ICONS.CONNECT,
        translate(TOOLTIP_KEYS.CONNECT_WITH_STATES, { type: elementType }), UNAVAILABLE_REASONS.NO_STATE_BELOW));
    }
    if (technicalResourcesAvailable(element, technicalResources)) {
      assign(pad, {
        [ENTRY_IDS.CONNECT_USAGE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.USAGE,
          title: translate(TOOLTIP_KEYS.CONNECT_PROCESS_OPERATOR_WITH_TR),
          action: {
            click: startConnect,
            dragstart: startConnect
          }
        }
      });
    } else if (!technicalResources || technicalResources.length === 0) {
      // grey only while the layer has no resource at all; an operator that
      // already uses every one has nothing to explain (036, user 2026-11-16)
      assign(pad, unavailable(ENTRY_IDS.CONNECT_USAGE, CONTEXT_PAD_ICONS.USAGE,
        translate(TOOLTIP_KEYS.CONNECT_PROCESS_OPERATOR_WITH_TR), UNAVAILABLE_REASONS.NO_RESOURCE));
    }
    // Show decompose button only if ProcessOperator has at least one input and one output
    if (ElementTypeUtils.canDecompose(element, noOfUsageConnections)) {
      assign(pad, {
        [ENTRY_IDS.DECOMPOSE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.DECOMPOSE,
          title: translate(TOOLTIP_KEYS.DECOMPOSE_PROCESS_OPERATOR),
          action: {
            click: decompose
          }
        }
      });
    }
    // Remove the decomposition right here (036): the question of deleting
    // the system limit below (scenario 14), in the words of the operator
    const decomposedView = element.businessObject.decomposedView;
    if (decomposedView) {
      assign(pad, {
        [ENTRY_IDS.REMOVE_DECOMPOSITION]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.REMOVE_DECOMPOSITION,
          title: translate(TOOLTIP_KEYS.REMOVE_DECOMPOSITION),
          action: {
            click: function () {
              eventBus.fire('systemLimit.deleteRequested', {
                systemLimit: getSystemLimit(decomposedView),
                process: decomposedView,
                origin: 'operator'
              });
            }
          }
        }
      });
    }

  };
  // TechnicalResource can create Usage flows
  if (is(element, ELEMENT_TYPES.TECHNICAL_RESOURCE)) {
    assign(pad, {
      [ENTRY_IDS.CONNECT_USAGE]: {
        group: ENTRY_GROUPS.EDIT,
        className: CONTEXT_PAD_ICONS.USAGE,
        title: translate(TOOLTIP_KEYS.CONNECT_TR_WITH_PROCESS_OPERATOR),
        action: {
          click: startConnect,
          dragstart: startConnect
        }
      }
    });
  }
  // SystemLimit provides compose/switch functionality
  //TODO: Check if StateShapes lie on system boundary
  if (is(element, ELEMENT_TYPES.SYSTEM_LIMIT)) {
    if (process.businessObject.isDecomposedProcessOperator) {
      assign(pad, {
        [ENTRY_IDS.COMPOSE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.SWITCH_UP,
          title: translate(TOOLTIP_KEYS.SWITCH_TO_PARENT),
          action: {
            click: compose
          }
        }
      });
    } else {
      assign(pad, {
        [ENTRY_IDS.COMPOSE]: {
          group: ENTRY_GROUPS.EDIT,
          className: CONTEXT_PAD_ICONS.COMPOSE,
          title: translate(TOOLTIP_KEYS.COMPOSE_SYSTEM_LIMIT),
          action: {
            click: compose
          }
        }
      });
    }
  }
  return pad
};


