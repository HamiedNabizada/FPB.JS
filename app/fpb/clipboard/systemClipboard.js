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

// any text can stand in the clipboard: business data only of the types of
// FPB.js (fpb-moddle), which the factory knows
function onlyFpbTypes(value) {
  if (value === null || typeof value !== 'object') {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(onlyFpbTypes);
  }
  if ('$type' in value && !(typeof value.$type === 'string' && /^fpb:[A-Za-z]+$/.test(value.$type))) {
    return false;
  }
  return Object.keys(value).every((key) => key === '$type' || onlyFpbTypes(value[key]));
}

/**
 * The copy in `text`, as FpbCopyPaste keeps it, or null when the text is no
 * copy of FPB.js (another program put text there, or another version)
 */
export function parsePayload(text) {
  if (typeof text !== 'string' || text.charAt(0) !== '{') {
    return null;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return null;
  }
  if (!data || data.fpbjs !== MARKER || data.version !== VERSION || !Array.isArray(data.shapes)) {
    return null;
  }
  const shapes = data.shapes.filter((shape) => shape && TYPES.indexOf(shape.type) !== -1
    && isNumber(shape.dx) && isNumber(shape.dy) && isNumber(shape.width) && isNumber(shape.height));
  if (!shapes.length || shapes.length !== data.shapes.length
    || !shapes.every((shape) => onlyFpbTypes(shape.identification) && onlyFpbTypes(shape.characteristics))) {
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
      identification: shape.identification && typeof shape.identification === 'object' ? shape.identification : null,
      characteristics: Array.isArray(shape.characteristics) ? shape.characteristics : []
    })),
    connections
  };
}
