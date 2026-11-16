import { markText } from '../i18n/markText';

/**
 * Context Pad Constants
 * 
 * Centralized constants for FPB Context Pad functionality
 */

// FPB Element Types
export const ELEMENT_TYPES = {
  STATE: 'fpb:State',
  PROCESS_OPERATOR: 'fpb:ProcessOperator', 
  TECHNICAL_RESOURCE: 'fpb:TechnicalResource',
  SYSTEM_LIMIT: 'fpb:SystemLimit',
  LABEL: 'label'
};

// Context Pad Icons
export const CONTEXT_PAD_ICONS = {
  REMOVE: 'context-pad-icon-remove',
  CONNECT: 'context-pad-icon-fpbconnection',
  PARALLEL_CONNECTION: 'context-pad-icon-fpbparallelconnection',
  ALTERNATIVE_CONNECTION: 'context-pad-icon-fpbalternativeconnection',
  USAGE: 'context-pad-icon-fpbusage',
  DECOMPOSE: 'context-pad-icon-fpbdecompose',
  REMOVE_DECOMPOSITION: 'context-pad-icon-fpbremovedecomposition',
  COMPOSE: 'context-pad-icon-fpbcompose',
  SWITCH_UP: 'context-pad-icon-fpbswitchup',
  CHANGE_TYPE: 'context-pad-icon-fpbchangetype',
  APPEND: 'context-pad-icon-fpbappend'
};

// added to the class of an entry that is shown but not offered (036)
export const UNAVAILABLE_CLASS = 'fpb-entry-unavailable';

// Flow Types and Hints
export const FLOW_HINTS = {
  FLOW: 'Flow',
  PARALLEL: 'Parallel',
  ALTERNATIVE: 'Alternative', 
  USAGE: 'Usage'
};

// Flow Element Types (for validation)
export const FLOW_TYPES = {
  ALTERNATIVE_FLOW: 'fpb:AlternativeFlow',
  PARALLEL_FLOW: 'fpb:ParallelFlow'
};

// Context Pad Entry Groups
export const ENTRY_GROUPS = {
  EDIT: 'edit'
};

// Context Pad Entry IDs
export const ENTRY_IDS = {
  DELETE: 'delete',
  CONNECT: 'connect',
  CONNECT_PARALLEL: 'connect_parallel', 
  CONNECT_ALTERNATIVE: 'connect_alternative',
  CONNECT_USAGE: 'connect_usage',
  DECOMPOSE: 'decompose',
  REMOVE_DECOMPOSITION: 'remove_decomposition',
  COMPOSE: 'compose',
  CHANGE_TYPE: 'change_type',
  APPEND: 'append'
};

// Translation Keys for Tooltips
export const TOOLTIP_KEYS = {
  REMOVE: markText('Remove {type}'),
  CONNECT_WITH_PROCESS_OPERATOR: markText('Connect {type} with ProcessOperator'),
  PARALLEL_USED: markText('Parallel used {type}'),
  ALTERNATIVE_PROCESS: markText('Alternative Process'),
  CONNECT_WITH_STATES: markText('Connect {type} with Product, Energy or Information'),
  PARALLEL_PROCESS: markText('Parallel Process'),
  CONNECT_PROCESS_OPERATOR_WITH_TR: markText('Connect Process Operator with a Technical Resource'),
  DECOMPOSE_PROCESS_OPERATOR: markText('Decompose this ProcessOperator'),
  REMOVE_DECOMPOSITION: markText('Remove the decomposition'),
  CONNECT_TR_WITH_PROCESS_OPERATOR: markText('Connect Technical Resource with a Process Operator'),
  SWITCH_TO_PARENT: markText('Switch to parent process'),
  COMPOSE_SYSTEM_LIMIT: markText('Compose SystemLimit'),
  ALTERNATIVE_FLOW: markText('Alternative Flow'),
  CHANGE_TYPE: markText('Change type'),
  APPEND: markText('Append a connected element below')
};

// Why an entry is shown grey instead of hidden (036): no free target below
export const UNAVAILABLE_REASONS = {
  NO_OPERATOR_BELOW: markText('No free process operator below this state. The process runs from top to bottom: place one lower down.'),
  NO_STATE_BELOW: markText('No free state below this operator. The process runs from top to bottom: place one lower down.'),
  NO_RESOURCE: markText('No free technical resource. Place one outside the system limit.')
};

// Layout Constants
export const LAYOUT_CONSTANTS = {
  MIN_DISTANCE: 50, // Minimum distance for element positioning
  HALF_ELEMENT_OFFSET: 2 // Divisor for element positioning calculations
};