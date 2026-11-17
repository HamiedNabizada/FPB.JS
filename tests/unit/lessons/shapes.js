// tests/unit/lessons/shapes.js
//
// Fake shapes for the checks of the lessons, as in
// tests/unit/validation/ModelChecker.test.js: enough of a diagram-js shape
// (type, bounds, incoming, outgoing, businessObject with $instanceOf) for the
// model view and the model check.
import { fill } from '../../../app/fpb/i18n/language.js';
import de from '../../../app/fpb/i18n/de.js';

// Type hierarchy as in fpb-moddle (Usage extends Flow there)
const SUPER = {
  'fpb:Product': ['fpb:State'],
  'fpb:Energy': ['fpb:State'],
  'fpb:Information': ['fpb:State'],
  'fpb:ParallelFlow': ['fpb:Flow'],
  'fpb:AlternativeFlow': ['fpb:Flow'],
  'fpb:Usage': ['fpb:Flow']
};

export const english = (key, replacements) => fill(key, replacements);
export const german = (key, replacements) => fill(de[key] || key, replacements);

function bo(id, type, extra = {}) {
  return { id, $type: type, $instanceOf: (t) => t === type || (SUPER[type] || []).includes(t), ...extra };
}

let counter = 0;

/** A shape with version and revision (no D8), named `name` */
export function shape(type, name, bounds, extra = {}) {
  const id = extra.id || `s${++counter}`;
  const identification = { versionNumber: '1', revisionNumber: '0', shortName: name };
  return { id, type, ...bounds, incoming: [], outgoing: [], businessObject: bo(id, type, { name, identification, ...extra }) };
}

export function connect(type, source, target) {
  const id = `c${++counter}`;
  const c = { id, type, source, target, waypoints: [{}, {}], businessObject: bo(id, type) };
  source.outgoing.push(c);
  target.incoming.push(c);
  return c;
}

const STATE = { width: 50, height: 50 };
const BOX = { width: 150, height: 80 };
export const LIMIT = { x: 100, y: 100, width: 400, height: 400 };

export const product = (name, x, y) => shape('fpb:Product', name, { x, y, ...STATE });
export const energy = (name, x, y) => shape('fpb:Energy', name, { x, y, ...STATE });
export const information = (name, x, y) => shape('fpb:Information', name, { x, y, ...STATE });
export const operator = (name, x, y) => shape('fpb:ProcessOperator', name, { x, y, ...BOX });
export const resource = (name, x, y) => shape('fpb:TechnicalResource', name, { x, y, ...BOX });

// a state centred on the upper border, on the lower border, inside, above the limit
export const UPPER = { x: 275, y: 75 };
export const BOTTOM = { x: 275, y: 475 };
export const INSIDE = { x: 275, y: 280 };
export const ABOVE = { x: 275, y: 0 };

/**
 * A process with a system limit at LIMIT (or none with `limit: false`):
 * `inner` lies in the limit, `outer` on the process (resources, usages).
 */
export function process(inner, outer = [], options = {}) {
  const id = options.id || `p${++counter}`;
  const top = [...outer];
  if (options.limit !== false) {
    top.unshift(shape('fpb:SystemLimit', 'Limit', { ...LIMIT }, { elementsContainer: inner }));
  }
  return { id, type: 'fpb:Process', businessObject: bo(id, 'fpb:Process', { elementsContainer: top, consistsOfProcesses: [] }) };
}

/** Makes `child` the decomposition of `op` in `parent` */
export function decompose(parent, op, child) {
  op.businessObject.decomposedView = child;
  parent.businessObject.consistsOfProcesses.push(child);
  child.businessObject.isDecomposedProcessOperator = op.businessObject;
  return child;
}
