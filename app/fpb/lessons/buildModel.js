import { v4 as uuid } from 'uuid';

/**
 * The start models of the lessons (037), built from a short description in
 * the format the importer reads (as app/examples/temperieren.json, after the
 * builder of the tests, tests/e2e/helpers/modelBuilder.js). With waypoints,
 * so that the import routes nothing and reports no incomplete layout.
 *
 * spec = { name, limitName?, limit: { x, y, width, height },
 *   nodes: [{ key, type: 'product'|'energy'|'information'|'operator'|'resource', name, x, y }],
 *   flows: [{ from, to, type?: 'parallel'|'alternative', toX? }],
 *   usages: [{ operator, resource }] }
 * Names are keys of the catalog; `translate` gives them in the language of
 * the interface.
 */

const TYPES = {
  product: 'fpb:Product',
  energy: 'fpb:Energy',
  information: 'fpb:Information',
  operator: 'fpb:ProcessOperator',
  resource: 'fpb:TechnicalResource'
};
const FLOW_TYPES = { parallel: 'fpb:ParallelFlow', alternative: 'fpb:AlternativeFlow' };
const STATE = { width: 50, height: 50 };
const BOX = { width: 150, height: 80 };
const NAMESPACE = 'http://www.hsu-ifa.de/fpbjs';

const isState = (type) => type === 'product' || type === 'energy' || type === 'information';

function identification(id, name) {
  return { $type: 'fpb:Identification', uniqueIdent: id, longName: '', shortName: name, versionNumber: '1', revisionNumber: '0' };
}

/**
 * From the bottom of the source to the top of the target, bent once in the
 * middle; `toX` enters the target there instead of in its middle
 */
function route(source, target, straight, toX) {
  const from = { x: source.x + source.width / 2, y: source.y + source.height };
  const to = { x: typeof toX === 'number' ? toX : target.x + target.width / 2, y: target.y };
  if (straight || from.x === to.x) {
    return [from, to];
  }
  const middle = Math.round((from.y + to.y) / 2);
  return [from, { x: from.x, y: middle }, { x: to.x, y: middle }, to];
}

/** Between the sides of operator and resource that face each other */
function routeSideways(operator, resource) {
  const right = resource.x >= operator.x + operator.width;
  const from = { x: right ? operator.x + operator.width : operator.x, y: operator.y + operator.height / 2 };
  const to = { x: right ? resource.x : resource.x + resource.width, y: resource.y + resource.height / 2 };
  if (from.y === to.y) {
    return [from, to];
  }
  const middle = Math.round((from.x + to.x) / 2);
  return [from, { x: middle, y: from.y }, { x: middle, y: to.y }, to];
}

/**
 * @param {Object} spec
 * @param {Function} translate
 * @return {Array} [project, { process, elementDataInformation, elementVisualInformation }]
 */
export function buildModel(spec, translate) {
  const name = (key) => (translate ? translate(key) : key);
  const processId = uuid();
  const limitId = uuid();
  const data = [];
  const visual = [];
  const inner = [];
  const outer = [];
  const byKey = new Map();

  (spec.nodes || []).forEach((node) => {
    const id = uuid();
    const type = TYPES[node.type];
    const size = isState(node.type) ? STATE : BOX;
    const item = {
      $type: type,
      id,
      identification: identification(id, name(node.name)),
      isAssignedTo: [],
      incoming: [],
      outgoing: [],
      name: name(node.name),
      characteristics: []
    };
    const box = { id, type, x: node.x, y: node.y, ...size };
    byKey.set(node.key, { item, box, kind: node.type });
    data.push(item);
    visual.push(box);
    (node.type === 'resource' ? outer : inner).push(id);
  });

  const connect = (type, source, target, waypoints, where) => {
    const id = uuid();
    const item = { $type: type, id, sourceRef: source.item.id, targetRef: target.item.id };
    if (type === FLOW_TYPES.parallel || type === FLOW_TYPES.alternative) {
      item.inTandemWith = [];
    }
    source.item.outgoing.push(id);
    target.item.incoming.push(id);
    data.push(item);
    visual.push({ id, type, waypoints });
    where.push(id);
    return item;
  };

  const assign = (a, b) => {
    if (!a.item.isAssignedTo.includes(b.item.id)) {
      a.item.isAssignedTo.push(b.item.id);
    }
  };

  const branches = new Map();
  (spec.flows || []).forEach((flow) => {
    const source = byKey.get(flow.from);
    const target = byKey.get(flow.to);
    const type = FLOW_TYPES[flow.type] || 'fpb:Flow';
    const item = connect(type, source, target, route(source.box, target.box, flow.type === 'alternative', flow.toX), inner);
    // a state is assigned to the operators it is connected with
    if (isState(source.kind)) {
      assign(source, target);
    }
    if (isState(target.kind)) {
      assign(target, source);
    }
    if (item.inTandemWith) {
      const group = `${flow.from}|${type}`;
      branches.set(group, (branches.get(group) || []).concat(item));
    }
  });
  branches.forEach((group) => {
    group.forEach((item) => {
      item.inTandemWith = group.filter((other) => other !== item).map((other) => other.id);
    });
  });

  (spec.usages || []).forEach((usage) => {
    const operator = byKey.get(usage.operator);
    const resource = byKey.get(usage.resource);
    connect('fpb:Usage', operator, resource, routeSideways(operator.box, resource.box), outer);
    assign(operator, resource);
    assign(resource, operator);
  });

  const typeOf = (id) => data.find((item) => item.id === id).$type;
  const project = { $type: 'fpb:Project', name: name(spec.name), targetNamespace: NAMESPACE, entryPoint: processId };
  const systemLimit = { $type: 'fpb:SystemLimit', id: limitId, elementsContainer: inner.slice(), name: name(spec.limitName || spec.name) };

  return [project, {
    process: {
      $type: 'fpb:Process',
      id: processId,
      elementsContainer: [limitId, ...outer],
      isDecomposedProcessOperator: null,
      consistsOfStates: inner.filter((id) => /Product|Energy|Information/.test(typeOf(id))),
      consistsOfSystemLimit: limitId,
      consistsOfProcesses: [],
      consistsOfProcessOperator: inner.filter((id) => typeOf(id) === 'fpb:ProcessOperator'),
      parent: { ...project }
    },
    elementDataInformation: [systemLimit, ...data],
    elementVisualInformation: [{ id: limitId, type: 'fpb:SystemLimit', ...spec.limit }, ...visual]
  }];
}
