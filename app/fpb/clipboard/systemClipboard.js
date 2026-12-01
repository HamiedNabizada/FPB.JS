/**
 * The copy of FPB.js as text for the clipboard of the system (040): another
 * tab, or another window of FPB.js, reads it back and pastes the elements.
 *
 * The text is JSON with a marker (`fpbjs: 'elements'`) and a version; the
 * business data (identification, characteristics) goes as plain objects with
 * their `$type`, which `cloneModdle` turns back into business objects when
 * pasting. References to other elements never go along.
 */

const MARKER = 'elements';
const VERSION = 1;
const TYPES = ['fpb:Product', 'fpb:Energy', 'fpb:Information', 'fpb:ProcessOperator', 'fpb:TechnicalResource'];
const CONNECTIONS = ['fpb:Flow', 'fpb:ParallelFlow', 'fpb:AlternativeFlow', 'fpb:Usage'];

// as in help/moddleClone.js: identity, references and the drawing stay behind
const SKIP = [
  'id', 'di', 'incoming', 'outgoing', 'isAssignedTo', 'inTandemWith',
  'sourceRef', 'targetRef', 'decomposedView', 'parent', 'elementsContainer',
  'consistsOfStates', 'consistsOfProcesses', 'consistsOfProcessOperator',
  'consistsOfSystemLimit', 'isDecomposedProcessOperator', 'refObj', '$parent'
];

/** A business object (or a list of them) as plain data with its `$type` */
export function toPlain(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(toPlain);
  }
  const plain = {};
  if (value.$type) {
    plain.$type = value.$type;
  }
  Object.keys(value).forEach((key) => {
    if (SKIP.indexOf(key) === -1 && key !== '$type' && typeof value[key] !== 'function') {
      plain[key] = toPlain(value[key]);
    }
  });
  return plain;
}

/** The text for the clipboard of the system */
export function toPayload(clipboard) {
  return JSON.stringify({
    fpbjs: MARKER,
    version: VERSION,
    id: clipboard.id,
    left: clipboard.left,
    top: clipboard.top,
    shapes: clipboard.shapes.map((shape) => Object.assign({}, shape, {
      identification: toPlain(shape.identification),
      characteristics: toPlain(shape.characteristics || [])
    })),
    connections: clipboard.connections
  });
}

const isNumber = (value) => typeof value === 'number' && isFinite(value);

// Any text can stand in the clipboard: business data only of the types a
// copy carries (fpb-moddle; characteristics are in the package fpbch). An
// unknown type made the factory throw in the middle of the paste command,
// which left the command stack stuck (final review of 040).
const DATA_TYPES = [
  'fpb:Identification',
  'fpbch:Characteristics', 'fpbch:DescriptiveElement', 'fpbch:RelationalElement',
  'fpbch:ValidityLimits', 'fpbch:ValueWithUnit'
];
// a copy is small; deeper or longer text is no copy of FPB.js
const MAX_DEPTH = 12;
const MAX_LENGTH = 2000000;
const MAX_SHAPES = 2000;

function knownData(value, depth) {
  if (value === null || typeof value !== 'object') {
    return true;
  }
  if (depth > MAX_DEPTH) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every((entry) => knownData(entry, depth + 1));
  }
  if ('$type' in value && DATA_TYPES.indexOf(value.$type) === -1) {
    return false;
  }
  return Object.keys(value).every((key) => key === '$type' || knownData(value[key], depth + 1));
}

/** The identification of a shape: one object of its type, or none */
function validIdentification(value) {
  return value === null || value === undefined
    || (typeof value === 'object' && !Array.isArray(value) && value.$type === 'fpb:Identification' && knownData(value, 0));
}

/** The characteristics of a shape: a list of objects of their type */
function validCharacteristics(value) {
  return value === undefined || (Array.isArray(value)
    && value.every((entry) => entry && entry.$type === 'fpbch:Characteristics' && knownData(entry, 0)));
}

/**
 * The copy in `text`, as FpbCopyPaste keeps it, or null when the text is no
 * copy of FPB.js (another program put text there, or another version)
 */
export function parsePayload(text) {
  if (typeof text !== 'string' || text.charAt(0) !== '{' || text.length > MAX_LENGTH) {
    return null;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return null;
  }
  if (!data || data.fpbjs !== MARKER || data.version !== VERSION || !Array.isArray(data.shapes)
    || data.shapes.length > MAX_SHAPES) {
    return null;
  }
  const shapes = data.shapes.filter((shape) => shape && TYPES.indexOf(shape.type) !== -1
    && isNumber(shape.dx) && isNumber(shape.dy) && isNumber(shape.width) && isNumber(shape.height));
  if (!shapes.length || shapes.length !== data.shapes.length
    || !shapes.every((shape) => validIdentification(shape.identification) && validCharacteristics(shape.characteristics))) {
    return null;
  }
  const connections = (Array.isArray(data.connections) ? data.connections : []).filter((connection) => connection
    && CONNECTIONS.indexOf(connection.type) !== -1
    && Number.isInteger(connection.from) && Number.isInteger(connection.to)
    && connection.from >= 0 && connection.to >= 0 && connection.from < shapes.length && connection.to < shapes.length);
  return {
    id: String(data.id || ''),
    left: isNumber(data.left) ? data.left : 0,
    top: isNumber(data.top) ? data.top : 0,
    pastes: 0,
    shapes: shapes.map((shape) => ({
      type: shape.type,
      dx: shape.dx,
      dy: shape.dy,
      width: shape.width,
      height: shape.height,
      name: typeof shape.name === 'string' ? shape.name : '',
      identification: shape.identification || null,
      characteristics: Array.isArray(shape.characteristics) ? shape.characteristics : []
    })),
    connections
  };
}
