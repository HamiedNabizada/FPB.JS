import { cloneModelData } from '../help/cloneModelData';

/**
 * Automatic layout for FPB.JS import data.
 *
 * Works on the JSON exchange format (array of project definition and process
 * entries), not on the canvas: the importer needs positions before it can build
 * shapes, and moving shapes on the canvas would trigger the layer consistency
 * updaters. Each process is laid out on its own.
 *
 * The drawing follows the VDI 3682 conventions used throughout FPB.JS:
 * flow from top to bottom, input states centered on the upper edge of the
 * SystemLimit, output states on the lower edge, TechnicalResources to the right
 * of the SystemLimit. Interior elements use a layered (Sugiyama) layout:
 * cycle breaking, longest path layering with dummy nodes for long flows,
 * barycenter crossing reduction and a least squares coordinate assignment.
 */

const STATE_TYPES = ['fpb:Product', 'fpb:Energy', 'fpb:Information'];
const FLOW_TYPES = ['fpb:Flow', 'fpb:ParallelFlow', 'fpb:AlternativeFlow'];

export const LAYOUT_CONSTANTS = {
  ORIGIN_X: 350,
  ORIGIN_Y: 50,
  CANVAS_MARGIN: 20,
  STATE_SIZE: { width: 50, height: 50 },
  OPERATOR_SIZE: { width: 150, height: 80 },
  RESOURCE_SIZE: { width: 150, height: 80 },
  NODE_GAP: 60,
  // State labels are drawn above the state symbol, right aligned to its left
  // edge: about 7.2 px per character (measured), wrapped at 150 px, 16 px per
  // line, at most 3 lines. The room left of a state follows its name.
  STATE_LABEL_ROOM: 100,
  LABEL_CHAR_WIDTH: 7.5,
  LABEL_MAX_WIDTH: 150,
  LABEL_LINE_HEIGHT: 16,
  LABEL_MAX_LINES: 3,
  LABEL_MIN_ROOM: 40,
  LABEL_PADDING: 6,
  DUMMY_WIDTH: 20,
  DUMMY_GAP: 25,
  LEVEL_GAP: 60,
  TRACK_SPACING: 15,
  OUTSIDE_TRACK_OFFSET: 25,
  MARGIN_LEFT: 60,
  MARGIN_RIGHT: 60,
  MARGIN_EMPTY_LEVEL: 60,
  CHANNEL_SPACING: 15,
  RESOURCE_OFFSET: 60,
  RESOURCE_GAP: 30,
  MIN_SYSTEM_LIMIT_WIDTH: 250,
  // Estimate for the SystemLimit name drawn at its upper right corner.
  NAME_CHAR_WIDTH: 7.5,
  NAME_MAX_WIDTH: 400,
  ORDERING_SWEEPS: 12,
  TRANSPOSE_PASSES: 20,
  ORDERING_RESTARTS: 12,
  // Tidy mode: element centers this close in height form one row.
  ROW_TOLERANCE: 60,
  // Tidy mode: a flow drawn upwards, one going around below its row and a
  // usage beside a flow in the row dock this far off the center, so they do
  // not run on the lines that arrive and leave there.
  PORT_OFFSET: 12,
  ROW_SIDE_BY_SIDE: 20,
  KEPT_SWEEPS: 4,
  COORDINATE_SWEEPS: 16,
  // checkIfOnSystemBorder accepts a state center within 30px of an edge.
  BORDER_TOLERANCE: 30,
  // Two line state labels sit up to about 35px above the state symbol.
  STATE_LABEL_HEIGHT: 30,
  // Flows whose ends are this close dock off center instead of bending.
  SNAP_DISTANCE: 12,
  SNAP_INSET: 8
};

const C = LAYOUT_CONSTANTS;

/**
 * Returns true if some process lacks visual information for a shape or a
 * connection, or has no elementVisualInformation at all.
 */
export function needsLayout(data) {
  if (!Array.isArray(data)) {
    return false;
  }
  return data.some((entry) => {
    if (!entry || !entry.process) {
      return false;
    }
    const model = readProcess(entry);
    return model.shapeIds.some((id) => !hasShapeVisual(model.visual.get(id)))
      || model.connectionIds.some((id) => !hasConnectionVisual(model.visual.get(id)));
  });
}

/**
 * Lays out import data.
 *
 * @param {Array} data FPB.JS JSON (project definition and process entries)
 * @param {Object} [options]
 * @param {'missing'|'all'|'tidy'} [options.mode='missing'] 'missing' keeps
 *   existing visual information and only adds what is absent, 'all' replaces
 *   it (arranged anew from the flows), 'tidy' keeps the arrangement
 *   of the drawing (rows, left to right order, sides) and tidies it up: no
 *   overlaps, straight and right angled lines, states on the border they sit
 *   on. A process without complete positions is arranged as with 'all'.
 * @param {Array<string>} [options.processes] only these processes (ids); the
 *   others stay as they are
 * @return {{ data: Array, changed: boolean, report: Array }}
 */
export function layoutImportData(data, options = {}) {
  const mode = ['all', 'tidy'].includes(options.mode) ? options.mode : 'missing';
  const only = Array.isArray(options.processes) ? new Set(options.processes) : null;
  const result = cloneModelData(data);
  const report = [];

  if (!Array.isArray(result)) {
    return { data: result, changed: false, report };
  }

  const entries = result.filter((entry) => entry && entry.process);
  entries.forEach((entry) => {
    if (!Array.isArray(entry.elementVisualInformation)) {
      entry.elementVisualInformation = [];
    }
  });
  const models = entries.map((entry) => readProcess(entry));
  const byProcessId = new Map(models.map((model) => [model.entry.process.id, model]));
  // Only arranging a process anew asks its decomposed processes for their
  // order, and only then (review 2026-11-14: building them for the whole
  // project on every call cost seconds with large decompositions).
  // A decomposed process that this call arranges anew as well has no order to
  // keep; one that stays as it is gives the order it is drawn in.
  const arrangedAnew = (child) => mode === 'all' && (!only || only.has(child.entry.process.id));
  const hintsFor = (model) => childOrderHints(models.filter((child) => findParent(child, models) === model), model, arrangedAnew);

  orderTopDown(models, byProcessId, result).forEach((model) => {
    const parent = findParent(model, models);
    const boundaryOrder = parent ? parentBoundaryOrder(model, parent) : null;
    const outcome = only && !only.has(model.entry.process.id)
      ? { mode: 'unchanged', placed: 0 }
      : layoutProcess(model, mode, boundaryOrder, hintsFor);
    const name = model.systemLimit && typeof model.systemLimit.name === 'string' ? model.systemLimit.name : '';
    report.push({ process: model.entry.process.id, name, ...outcome });
  });

  const changed = report.some((item) => item.mode !== 'unchanged');
  return { data: result, changed, report };
}

// ---------------------------------------------------------------------------
// Reading the exchange format
// ---------------------------------------------------------------------------

function refId(ref) {
  if (ref === null || ref === undefined) {
    return null;
  }
  if (typeof ref === 'string' || ref instanceof String) {
    return String(ref);
  }
  return ref.id || null;
}

function isState(item) {
  return item && STATE_TYPES.includes(item.$type);
}

function isOperator(item) {
  return item && item.$type === 'fpb:ProcessOperator';
}

function sizeOf(item) {
  if (isState(item)) {
    return C.STATE_SIZE;
  }
  if (isOperator(item)) {
    return C.OPERATOR_SIZE;
  }
  return C.RESOURCE_SIZE;
}

/**
 * Room the name of a state takes left of it (`room`, with a little padding,
 * at least LABEL_MIN_ROOM) and above it (`height`).
 */
function labelSize(name) {
  const length = typeof name === 'string' ? name.trim().length : 0;
  if (!length) {
    return { room: C.LABEL_MIN_ROOM, height: 0 };
  }
  const textWidth = length * C.LABEL_CHAR_WIDTH;
  const lines = Math.min(C.LABEL_MAX_LINES, Math.ceil(textWidth / C.LABEL_MAX_WIDTH));
  return {
    room: Math.max(C.LABEL_MIN_ROOM, Math.min(C.LABEL_MAX_WIDTH, Math.ceil(textWidth)) + C.LABEL_PADDING),
    height: lines * C.LABEL_LINE_HEIGHT
  };
}

function labelRoomOf(item) {
  return isState(item) ? labelSize(item.name).room : 0;
}

function hasShapeVisual(visual) {
  return !!visual && isFiniteNumber(visual.x) && isFiniteNumber(visual.y)
    && isFiniteNumber(visual.width) && isFiniteNumber(visual.height);
}

function hasConnectionVisual(visual) {
  return !!visual && Array.isArray(visual.waypoints) && visual.waypoints.length >= 2
    && visual.waypoints.every((point) => point && isFiniteNumber(point.x) && isFiniteNumber(point.y));
}

function isFiniteNumber(value) {
  return typeof value === 'number' && isFinite(value);
}

function readProcess(entry) {
  const visualList = Array.isArray(entry.elementVisualInformation) ? entry.elementVisualInformation : [];
  const dataList = Array.isArray(entry.elementDataInformation) ? entry.elementDataInformation : [];
  const data = new Map(dataList.filter(Boolean).map((item) => [item.id, item]));
  const visual = new Map(visualList.filter(Boolean).map((item) => [item.id, item]));

  const topLevel = (entry.process.elementsContainer || []).map((id) => data.get(refId(id))).filter(Boolean);
  const systemLimit = topLevel.find((item) => item.$type === 'fpb:SystemLimit') || null;
  const inner = systemLimit
    ? (systemLimit.elementsContainer || []).map((id) => data.get(refId(id))).filter(Boolean)
    : [];

  const nodes = inner.filter((item) => isState(item) || isOperator(item));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const flows = inner.filter((item) => FLOW_TYPES.includes(item.$type)
    && nodeIds.has(refId(item.sourceRef)) && nodeIds.has(refId(item.targetRef))
    && refId(item.sourceRef) !== refId(item.targetRef));

  const resources = topLevel.filter((item) => item.$type === 'fpb:TechnicalResource');
  const resourceIds = new Set(resources.map((resource) => resource.id));
  const usages = topLevel.filter((item) => {
    if (item.$type !== 'fpb:Usage') {
      return false;
    }
    const ends = [refId(item.sourceRef), refId(item.targetRef)];
    return ends.some((id) => resourceIds.has(id)) && ends.some((id) => nodeIds.has(id));
  });

  const shapeIds = [
    ...(systemLimit ? [systemLimit.id] : []),
    ...nodes.map((node) => node.id),
    ...resources.map((resource) => resource.id)
  ];
  const connectionIds = [...flows, ...usages].map((connection) => connection.id);

  return { entry, data, visual, systemLimit, nodes, flows, resources, usages, shapeIds, connectionIds };
}

/**
 * Parents first, so a decomposed process can take over the left to right
 * order of the states at its ProcessOperator in the parent view.
 */
function orderTopDown(models, byProcessId, data) {
  const project = data.find((item) => item && item.$type === 'fpb:Project');
  const entryPoint = project ? refId(project.entryPoint) : null;
  const ordered = [];
  const seen = new Set();

  const visit = (model) => {
    if (!model || seen.has(model)) {
      return;
    }
    seen.add(model);
    ordered.push(model);
    models.filter((child) => findParent(child, models) === model).forEach(visit);
  };

  visit(byProcessId.get(entryPoint));
  models.filter((model) => !findParent(model, models)).forEach(visit);
  models.forEach(visit);
  return ordered;
}

function decomposingOperatorId(model) {
  return refId(model.entry.process.isDecomposedProcessOperator);
}

function findParent(model, models) {
  const processId = model.entry.process.id;
  const operatorId = decomposingOperatorId(model);
  return models.find((candidate) => candidate !== model && candidate.nodes.some((node) => isOperator(node)
    && (refId(node.decomposedView) === processId || (operatorId && node.id === operatorId)))) || null;
}

/**
 * Input and output states of a decomposed process are the states connected to
 * the decomposed ProcessOperator in the parent process, ordered by their
 * position there.
 */
function parentBoundaryOrder(model, parent) {
  const processId = model.entry.process.id;
  const operatorId = decomposingOperatorId(model);
  const operator = parent.nodes.find((node) => isOperator(node)
    && (refId(node.decomposedView) === processId || node.id === operatorId));
  if (!operator) {
    return null;
  }
  const centerX = (id) => {
    const visual = parent.visual.get(id);
    return hasShapeVisual(visual) ? visual.x + visual.width / 2 : 0;
  };
  const byParentPosition = (ids) => ids
    .map((id, index) => ({ id, index, x: centerX(id) }))
    .sort((a, b) => (a.x - b.x) || (a.index - b.index))
    .map((item) => item.id);

  const inputs = parent.flows.filter((flow) => refId(flow.targetRef) === operator.id)
    .map((flow) => refId(flow.sourceRef));
  const outputs = parent.flows.filter((flow) => refId(flow.sourceRef) === operator.id)
    .map((flow) => refId(flow.targetRef));
  return { inputs: byParentPosition(unique(inputs)), outputs: byParentPosition(unique(outputs)) };
}

function unique(list) {
  return list.filter((item, index) => list.indexOf(item) === index);
}

/**
 * The left to right order the decomposed processes of `parent` have for
 * their input and output states: state id to { group, rank }. The parent
 * places the states at a decomposed ProcessOperator in this order where it
 * costs no crossing, so both views read the same way. A decomposed process
 * that keeps its drawing gives the order it is drawn in; one arranged anew in
 * the same call, or without positions, the order its own layout would choose.
 */
function childOrderHints(children, parent, arrangedAnew) {
  const hints = new Map();
  children.forEach((model) => {
    if (!model.systemLimit) {
      return;
    }
    const group = model.entry.process.id;
    const order = parentBoundaryOrder(model, parent);
    const ids = order ? [...order.inputs, ...order.outputs] : [];
    const drawn = !arrangedAnew(model) && ids.length
      && ids.every((id) => !model.data.has(id) || hasShapeVisual(model.visual.get(id)));
    let lists;
    if (drawn) {
      const x = (id) => model.visual.get(id).x;
      const present = (list) => list.filter((id) => model.data.has(id)).sort((a, b) => x(a) - x(b));
      lists = [present(order.inputs), present(order.outputs)];
    } else {
      const graph = buildGraph(model, order, null);
      orderLayers(graph);
      lists = [graph.layers[0], graph.layers[graph.lastLevel]]
        .map((layer) => layer.filter((node) => node.boundary).map((node) => node.id));
    }
    lists.forEach((list) => list.forEach((id, rank) => {
      if (!hints.has(id)) {
        hints.set(id, { group, rank });
      }
    }));
  });
  return hints;
}

// ---------------------------------------------------------------------------
// Process level decision
// ---------------------------------------------------------------------------

function layoutProcess(model, mode, boundaryOrder, hintsFor) {
  const missingShapes = model.shapeIds.filter((id) => !hasShapeVisual(model.visual.get(id)));
  const missingConnections = model.connectionIds.filter((id) => !hasConnectionVisual(model.visual.get(id)));

  if (mode === 'missing' && missingShapes.length === 0 && missingConnections.length === 0) {
    return { mode: 'unchanged', placed: 0 };
  }

  // A lone SystemLimit position (some generators write a default one) is no
  // layout to build on: arrange everything when no element inside has a place.
  const nothingPlaced = model.shapeIds
    .filter((id) => !model.systemLimit || id !== model.systemLimit.id)
    .every((id) => missingShapes.includes(id));
  const systemLimitMissing = model.systemLimit && missingShapes.includes(model.systemLimit.id);

  if (mode === 'tidy' && model.systemLimit && !missingShapes.length) {
    const geometry = computeFullLayout(model, null, null, true);
    writeGeometry(model, geometry);
    return { mode: 'tidy', placed: model.shapeIds.length + model.connectionIds.length };
  }

  if (mode === 'all' || mode === 'tidy' || nothingPlaced || systemLimitMissing || !model.systemLimit) {
    const geometry = computeFullLayout(model, boundaryOrder, model.systemLimit ? hintsFor(model) : null);
    writeGeometry(model, geometry);
    return { mode: 'full', placed: model.shapeIds.length + model.connectionIds.length };
  }

  // Connections of newly placed (or pushed aside) shapes are rerouted too,
  // their stored waypoints still point at the old position.
  const moved = new Set(missingShapes);
  if (missingShapes.length > 0) {
    placeMissingShapes(model, missingShapes, boundaryOrder).forEach((id) => moved.add(id));
  }
  const connections = [...model.flows, ...model.usages]
    .filter((connection) => missingConnections.includes(connection.id)
      || moved.has(refId(connection.sourceRef)) || moved.has(refId(connection.targetRef)));
  // Stale routes must not act as obstacles for the new ones.
  connections.forEach((connection) => model.visual.delete(connection.id));
  connections.forEach((connection) => {
    setVisual(model, connection.id, {
      id: connection.id,
      type: connection.$type,
      waypoints: simpleRoute(model, connection)
    });
  });
  return {
    mode: missingShapes.length > 0 ? 'incremental' : 'connections',
    placed: missingShapes.length + connections.length
  };
}

function setVisual(model, id, visual) {
  const list = model.entry.elementVisualInformation;
  const index = list.findIndex((item) => item && item.id === id);
  if (index === -1) {
    list.push(visual);
  } else {
    list[index] = visual;
  }
  model.visual.set(id, visual);
}

function writeGeometry(model, geometry) {
  geometry.shapes.forEach((box, id) => {
    const item = model.data.get(id);
    setVisual(model, id, {
      id,
      type: item.$type,
      x: round(box.x),
      y: round(box.y),
      width: box.width,
      height: box.height
    });
  });
  geometry.connections.forEach((waypoints, id) => {
    const item = model.data.get(id);
    setVisual(model, id, {
      id,
      type: item.$type,
      waypoints: waypoints.map((point) => ({ x: round(point.x), y: round(point.y) }))
    });
  });
}

function round(value) {
  return Math.round(value * 10) / 10;
}

// ---------------------------------------------------------------------------
// Full layout
// ---------------------------------------------------------------------------

/**
 * @return {{ shapes: Map<string, {x,y,width,height}>, connections: Map<string, Array> }}
 */
function computeFullLayout(model, boundaryOrder, hints, keep = false) {
  const shapes = new Map();
  const connections = new Map();

  if (!model.systemLimit) {
    placeResourcesWithoutSystemLimit(model, shapes);
    return { shapes, connections };
  }

  const graph = buildGraph(model, boundaryOrder, hints, keep);
  if (keep) {
    orderKept(graph);
  } else {
    orderLayers(graph);
  }
  assignX(graph);
  const usagePlan = planUsages(model, graph);
  assignY(graph, usagePlan);

  // Translate so the SystemLimit starts at the origin.
  const bounds = systemLimitBounds(graph);
  const dx = C.ORIGIN_X - bounds.x;
  const dy = C.ORIGIN_Y - bounds.y;
  graph.nodes.forEach((node) => {
    node.x += dx;
    node.cy += dy;
  });
  graph.levelTop = graph.levelTop.map((value) => value + dy);
  graph.levelBottom = graph.levelBottom.map((value) => value + dy);
  graph.trackY = shiftTracks(graph.trackY, dy);
  bounds.x += dx;
  bounds.y += dy;
  graph.channelX = graph.channelX.map((value) => value + dx);

  shapes.set(model.systemLimit.id, { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
  graph.nodes.filter((node) => !node.dummy).forEach((node) => {
    shapes.set(node.id, {
      x: node.x - node.width / 2,
      y: node.cy - node.height / 2,
      width: node.width,
      height: node.height
    });
  });

  routeFlows(graph, connections);
  placeResources(model, graph, bounds, usagePlan, shapes, connections);
  keepOnCanvas(shapes, connections);

  return { shapes, connections };
}

/**
 * Many TechnicalResources on the left can reach past the origin. Shift the
 * whole process so nothing lies at negative coordinates.
 */
function keepOnCanvas(shapes, connections) {
  let minX = Infinity;
  let minY = Infinity;
  shapes.forEach((box) => {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
  });
  connections.forEach((points) => points.forEach((point) => {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
  }));
  const dx = minX < C.CANVAS_MARGIN ? C.CANVAS_MARGIN - minX : 0;
  const dy = minY < C.CANVAS_MARGIN ? C.CANVAS_MARGIN - minY : 0;
  if (!dx && !dy) {
    return;
  }
  shapes.forEach((box) => {
    box.x += dx;
    box.y += dy;
  });
  connections.forEach((points) => points.forEach((point) => {
    point.x += dx;
    point.y += dy;
  }));
}

/**
 * Levels from the flows (arranging anew), the interior by longest path. In a
 * decomposed process the inputs and outputs of the parent operator are the
 * boundary states, the ones the model check (B6) wants on the border, and no
 * other state is; elsewhere a state that only leaves is an input, one that
 * only arrives is an output. (Deciding by the flows inside a decomposition
 * too put a parent output that is also used inside into the interior, and a
 * state the parent lacks onto the border; review 2026-11-14.)
 */
function flowLevels(model, out, incoming, boundaryOrder) {
  const states = model.nodes.filter(isState);
  let inputs;
  let outputs;
  if (boundaryOrder) {
    const present = new Set(states.map((node) => node.id));
    inputs = boundaryOrder.inputs.filter((id) => present.has(id));
    outputs = boundaryOrder.outputs.filter((id) => present.has(id) && !inputs.includes(id));
  } else {
    inputs = states.filter((node) => incoming.get(node.id).length === 0 && out.get(node.id).length > 0)
      .map((node) => node.id);
    outputs = states.filter((node) => out.get(node.id).length === 0 && incoming.get(node.id).length > 0)
      .map((node) => node.id);
  }
  const inputSet = new Set(inputs);
  const outputSet = new Set(outputs);
  const interior = model.nodes.filter((node) => !inputSet.has(node.id) && !outputSet.has(node.id));
  const interiorSet = new Set(interior.map((node) => node.id));

  // Cycle breaking on interior flows: depth first search in document order,
  // flows closing a cycle are drawn as back edges.
  const backEdges = new Set();
  const color = new Map();
  const interiorFlows = model.flows.filter((flow) => interiorSet.has(refId(flow.sourceRef))
    && interiorSet.has(refId(flow.targetRef)));
  const interiorOut = new Map(interior.map((node) => [node.id, []]));
  const interiorIn = new Map(interior.map((node) => [node.id, []]));
  interiorFlows.forEach((flow) => {
    interiorOut.get(refId(flow.sourceRef)).push(flow);
    interiorIn.get(refId(flow.targetRef)).push(flow);
  });
  const dfs = (id) => {
    color.set(id, 'gray');
    interiorOut.get(id).forEach((flow) => {
      const target = refId(flow.targetRef);
      if (color.get(target) === 'gray') {
        backEdges.add(flow.id);
      } else if (!color.has(target)) {
        dfs(target);
      }
    });
    color.set(id, 'black');
  };
  interior.filter((node) => interiorIn.get(node.id).length === 0).forEach((node) => {
    if (!color.has(node.id)) {
      dfs(node.id);
    }
  });
  interior.forEach((node) => {
    if (!color.has(node.id)) {
      dfs(node.id);
    }
  });

  // Longest path layering. Level 0 holds the inputs, the last level the outputs.
  const level = new Map();
  const levelOf = (id, stack = new Set()) => {
    if (level.has(id)) {
      return level.get(id);
    }
    if (stack.has(id)) {
      return 1;
    }
    stack.add(id);
    let value = 1;
    interiorIn.get(id).forEach((flow) => {
      if (!backEdges.has(flow.id)) {
        value = Math.max(value, levelOf(refId(flow.sourceRef), stack) + 1);
      }
    });
    stack.delete(id);
    level.set(id, value);
    return value;
  };
  interior.forEach((node) => levelOf(node.id));
  const maxInterior = interior.reduce((max, node) => Math.max(max, level.get(node.id)), 0);
  const lastLevel = maxInterior + 1;
  inputs.forEach((id) => level.set(id, 0));
  outputs.forEach((id) => level.set(id, lastLevel));
  return { inputs, outputs, level, lastLevel, backEdges };
}

/**
 * Levels as drawn (tidy mode). States on the upper border form the first
 * level, on the lower border the last; a state on the left or right border
 * goes to the nearer of the two. The other elements form rows by height: an
 * element whose center lies within ROW_TOLERANCE below the first of a row
 * joins it, unless a flow connects it with an element of the row that it
 * sits more than ROW_SIDE_BY_SIDE below (in a process drawn from top to
 * bottom such two are one row apart; elements drawn by hand of one row
 * spread as far as elements of two rows). drawnX keeps the left to right
 * order of the drawing.
 */
function drawnLevels(model) {
  const box = model.visual.get(model.systemLimit.id);
  const centerOf = (id) => {
    const visual = model.visual.get(id);
    return { x: visual.x + visual.width / 2, y: visual.y + visual.height / 2 };
  };
  const top = box.y;
  const bottom = box.y + box.height;
  const left = box.x;
  const right = box.x + box.width;
  const near = C.BORDER_TOLERANCE;
  const inputs = [];
  const outputs = [];
  const interior = [];
  model.nodes.forEach((node) => {
    const c = centerOf(node.id);
    const withinY = c.y >= top - near && c.y <= bottom + near;
    // on the upper or lower border by height alone, as the editor decides
    // (checkIfOnSystemBorder), also beside a narrowed system limit
    if (isState(node) && Math.abs(c.y - top) <= near) {
      inputs.push(node.id);
    } else if (isState(node) && Math.abs(c.y - bottom) <= near) {
      outputs.push(node.id);
    } else if (isState(node) && withinY && (Math.abs(c.x - left) <= near || Math.abs(c.x - right) <= near)) {
      (c.y - top <= bottom - c.y ? inputs : outputs).push(node.id);
    } else {
      interior.push(node.id);
    }
  });
  const linked = new Map(model.nodes.map((node) => [node.id, new Set()]));
  model.flows.forEach((flow) => {
    linked.get(refId(flow.sourceRef)).add(refId(flow.targetRef));
    linked.get(refId(flow.targetRef)).add(refId(flow.sourceRef));
  });
  const rows = [];
  interior.map((id, index) => ({ id, index, y: centerOf(id).y }))
    .sort((a, b) => (a.y - b.y) || (a.index - b.index))
    .forEach((item) => {
      const row = rows[rows.length - 1];
      const below = (other) => linked.get(item.id).has(other.id) && item.y - other.y > C.ROW_SIDE_BY_SIDE;
      if (row && item.y - row.first <= C.ROW_TOLERANCE && !row.items.some(below)) {
        row.items.push(item);
      } else {
        rows.push({ first: item.y, items: [item] });
      }
    });
  const level = new Map();
  inputs.forEach((id) => level.set(id, 0));
  rows.forEach((row, i) => row.items.forEach((item) => level.set(item.id, i + 1)));
  const lastLevel = rows.length + 1;
  outputs.forEach((id) => level.set(id, lastLevel));
  const drawnX = new Map(model.nodes.map((node) => [node.id, centerOf(node.id).x]));
  return { inputs, outputs, level, lastLevel, backEdges: new Set(), drawnX };
}

function buildGraph(model, boundaryOrder, hints, keep = false) {
  const documentIndex = new Map(model.nodes.map((node, index) => [node.id, index]));
  const out = new Map(model.nodes.map((node) => [node.id, []]));
  const incoming = new Map(model.nodes.map((node) => [node.id, []]));
  model.flows.forEach((flow) => {
    out.get(refId(flow.sourceRef)).push(flow);
    incoming.get(refId(flow.targetRef)).push(flow);
  });

  const kept = keep ? drawnLevels(model) : null;
  const { inputs, outputs, level, lastLevel, backEdges } = kept || flowLevels(model, out, incoming, boundaryOrder);
  const inputSet = new Set(inputs);
  const outputSet = new Set(outputs);

  const nodes = [];
  const nodeById = new Map();
  const addNode = (node) => {
    nodes.push(node);
    nodeById.set(node.id, node);
    return node;
  };
  model.nodes.forEach((item) => {
    const size = sizeOf(item);
    const label = isState(item) ? labelSize(item.name) : { room: 0, height: 0 };
    addNode({
      id: item.id,
      kind: isState(item) ? 'state' : 'operator',
      boundary: inputSet.has(item.id) ? 'input' : outputSet.has(item.id) ? 'output' : null,
      level: level.get(item.id),
      width: size.width,
      height: size.height,
      labelRoom: label.room,
      labelHeight: label.height,
      order: kept ? kept.drawnX.get(item.id) : documentIndex.get(item.id),
      dummy: false,
      up: [],
      down: []
    });
  });

  // Usages leave their operator sideways to the resources outside: the
  // ordering keeps lines and elements out of their way (usageCost).
  const usageItems = [];
  model.usages.forEach((usage) => {
    const sourceId = refId(usage.sourceRef);
    const targetId = refId(usage.targetRef);
    const operator = nodeById.get(sourceId) || nodeById.get(targetId);
    if (operator) {
      usageItems.push({ usage, operator, resourceId: operator.id === sourceId ? targetId : sourceId, reversed: operator.id !== sourceId });
    }
  });

  // Forward segments (with dummy nodes for flows spanning several levels),
  // flows within one row (tidy mode only) and back edges.
  const chains = new Map();
  const back = [];
  const side = [];
  model.flows.forEach((flow) => {
    const source = nodeById.get(refId(flow.sourceRef));
    const target = nodeById.get(refId(flow.targetRef));
    if (kept && target.level === source.level) {
      side.push({ flow, source, target });
      return;
    }
    // Tidy mode: a flow drawn upwards stays upwards. It is placed like a flow
    // from its target down to its source and drawn the other way round,
    // leaving the source at the top and entering the target from below.
    const reversed = !!kept && target.level < source.level;
    if (!reversed && (backEdges.has(flow.id) || target.level <= source.level)) {
      back.push({ flow, source, target });
      return;
    }
    const upper = reversed ? target : source;
    const lower = reversed ? source : target;
    const chain = [upper];
    for (let k = upper.level + 1; k < lower.level; k++) {
      chain.push(addNode({
        id: `dummy:${flow.id}:${k}`,
        kind: 'dummy',
        level: k,
        width: C.DUMMY_WIDTH,
        height: 0,
        // as drawn, the line runs from its source to its target
        order: kept
          ? upper.order + (lower.order - upper.order) * (k - upper.level) / (lower.level - upper.level)
          : source.order,
        dummy: true,
        up: [],
        down: []
      }));
    }
    chain.push(lower);
    for (let i = 0; i < chain.length - 1; i++) {
      chain[i].down.push(chain[i + 1]);
      chain[i + 1].up.push(chain[i]);
    }
    chains.set(flow.id, { flow, chain, reversed });
  });

  const layers = [];
  for (let k = 0; k <= lastLevel; k++) {
    layers.push(nodes.filter((node) => node.level === k).sort((a, b) => a.order - b.order));
  }
  // The parent's left to right order is where the borders start; the crossing
  // reduction may still change it (it used to be fixed, which drew avoidable
  // crossings whenever the parent's order came from the document order).
  if (boundaryOrder && !kept) {
    const rank = (list) => (node) => {
      const index = list.indexOf(node.id);
      return index === -1 ? list.length + node.order : index;
    };
    const byRank = (key) => (a, b) => key(a) - key(b);
    layers[0].sort(byRank(rank(boundaryOrder.inputs)));
    layers[lastLevel].sort(byRank(rank(boundaryOrder.outputs)));
  }
  if (hints && !kept) {
    applyHints(layers, hints, model.entry.process.id);
  }

  // Tidy mode: a resource stays on the side and in the order it was drawn.
  const drawnSide = new Map();
  const drawnY = new Map();
  if (kept) {
    const box = model.visual.get(model.systemLimit.id);
    model.resources.forEach((resource) => {
      const visual = model.visual.get(resource.id);
      if (hasShapeVisual(visual)) {
        drawnSide.set(resource.id, visual.x + visual.width / 2 < box.x + box.width / 2 ? 'left' : 'right');
        drawnY.set(resource.id, visual.y + visual.height / 2);
      }
    });
  }

  return {
    nodes,
    nodeById,
    layers,
    lastLevel,
    chains,
    back,
    side,
    usageItems,
    keep: !!kept,
    drawnSide,
    drawnY,
    fixedLayers: new Set(),
    systemLimitName: typeof model.systemLimit.name === 'string' ? model.systemLimit.name.trim() : '',
    channelX: [],
    trackY: new Map()
  };
}

/**
 * States around a decomposed ProcessOperator take the order its process would
 * like (childOrderHints). They keep the places the document order gave the
 * group in the level and only swap among themselves.
 */
function applyHints(layers, hints, ownProcessId) {
  layers.forEach((layer) => {
    const groups = new Map();
    layer.forEach((node, slot) => {
      const hint = hints.get(node.id);
      if (!hint || hint.group === ownProcessId) {
        return;
      }
      if (!groups.has(hint.group)) {
        groups.set(hint.group, []);
      }
      groups.get(hint.group).push({ node, slot, rank: hint.rank });
    });
    groups.forEach((items) => {
      const slots = items.map((item) => item.slot);
      items.slice().sort((a, b) => a.rank - b.rank).forEach((item, i) => {
        layer[slots[i]] = item.node;
      });
    });
  });
}

// --- Crossing reduction ----------------------------------------------------

/**
 * Orders the levels from several starts and keeps the cheapest result: the
 * given order first (document order, or what the parent and the decomposed
 * processes ask for; it wins a tie), then the reverse, then shuffled first
 * levels. The shuffles use a fixed seed, so a model always gets the same
 * layout. Crossing reduction from one start ends in a local minimum; FPB
 * models are small enough to try a few.
 */
function orderLayers(graph) {
  const { layers } = graph;
  const start = layers.map((layer) => layer.slice());
  const size = graph.nodes.length;
  const restarts = size > 400 ? 0 : size > 150 ? 2 : C.ORDERING_RESTARTS;
  let seed = 0x9e3779b9;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  let best = null;
  let bestCost = Infinity;
  for (let run = 0; run <= restarts + 1; run++) {
    start.forEach((layer, k) => {
      layers[k] = layer.slice();
    });
    if (run === 1) {
      layers.forEach((layer, k) => {
        if (!graph.fixedLayers.has(k)) {
          layer.reverse();
        }
      });
    } else if (run > 1) {
      layers.forEach((layer, k) => {
        if (graph.fixedLayers.has(k)) {
          return;
        }
        for (let i = layer.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          [layer[i], layer[j]] = [layer[j], layer[i]];
        }
      });
    }
    orderFrom(graph);
    const cost = orderCost(graph);
    if (cost < bestCost) {
      bestCost = cost;
      best = layers.map((layer) => layer.slice());
    }
    if (bestCost === 0) {
      break;
    }
  }
  best.forEach((layer, k) => {
    layers[k] = layer;
  });
  graph.crossings = countAllCrossings(layers);
}

/**
 * Tidy mode: the elements keep the left to right order of the drawing. Only
 * the pieces of long flows (dummy nodes) find their places between them, by
 * the barycenter of their neighbors, so the lines cross no more than the
 * drawing makes them.
 */
function orderKept(graph) {
  const { layers } = graph;
  for (let sweep = 0; sweep < C.KEPT_SWEEPS; sweep++) {
    for (let k = 1; k < layers.length; k++) {
      mergeDummies(layers[k], layers[k - 1], 'up');
    }
    for (let k = layers.length - 2; k >= 0; k--) {
      mergeDummies(layers[k], layers[k + 1], 'down');
    }
  }
  graph.crossings = countAllCrossings(layers);
}

/**
 * Sorts the dummy nodes of a level by the position of their neighbor in the
 * reference level and merges them with the elements, which keep their order.
 * An element without neighbor there takes the key of the element before it,
 * keys never decrease along the elements.
 */
function mergeDummies(layer, reference, direction) {
  if (!layer.some((node) => node.dummy)) {
    return;
  }
  const position = new Map(reference.map((node, index) => [node, index]));
  const keyOf = (node) => {
    const neighbors = node[direction].filter((neighbor) => position.has(neighbor));
    return neighbors.length
      ? neighbors.reduce((sum, neighbor) => sum + position.get(neighbor), 0) / neighbors.length
      : null;
  };
  let running = -Infinity;
  const elements = layer.map((node, index) => ({ node, index }))
    .filter((item) => !item.node.dummy)
    .map((item) => {
      const key = keyOf(item.node);
      if (key !== null) {
        running = Math.max(running, key);
      }
      return { ...item, key: running };
    });
  const dummies = layer.map((node, index) => ({ node, index, key: node.dummy ? keyOf(node) : null }))
    .filter((item) => item.node.dummy)
    .map((item) => ({ ...item, key: item.key === null ? item.index : item.key }))
    .sort((a, b) => (a.key - b.key) || (a.index - b.index));
  // on a tie the present order stands
  const before = (dummy, element) => dummy.key < element.key || (dummy.key === element.key && dummy.index < element.index);
  const result = [];
  let next = 0;
  elements.forEach((element) => {
    while (next < dummies.length && before(dummies[next], element)) {
      result.push(dummies[next++].node);
    }
    result.push(element.node);
  });
  while (next < dummies.length) {
    result.push(dummies[next++].node);
  }
  layer.splice(0, layer.length, ...result);
}

/** Barycenter sweeps, then the local improvements, from the current order */
function orderFrom(graph) {
  const { layers } = graph;

  // Initial order below the first level follows the upper neighbors.
  for (let k = 1; k < layers.length; k++) {
    if (!graph.fixedLayers.has(k)) {
      sortByBarycenter(layers[k], layers[k - 1], 'up');
    }
  }

  let best = layers.map((layer) => layer.slice());
  let bestCost = orderCost(graph);

  for (let sweep = 0; sweep < C.ORDERING_SWEEPS && bestCost > 0; sweep++) {
    for (let k = 1; k < layers.length; k++) {
      if (!graph.fixedLayers.has(k)) {
        sortByBarycenter(layers[k], layers[k - 1], 'up');
      }
    }
    for (let k = layers.length - 2; k >= 0; k--) {
      if (!graph.fixedLayers.has(k)) {
        sortByBarycenter(layers[k], layers[k + 1], 'down');
      }
    }
    const cost = orderCost(graph);
    if (cost < bestCost) {
      bestCost = cost;
      best = layers.map((layer) => layer.slice());
    }
  }

  best.forEach((layer, k) => {
    layers[k] = layer;
  });
  transpose(graph);
  for (let round = 0; round < 2 && siftChains(graph); round++) {
    transpose(graph);
  }
}

/**
 * A long flow (one with dummy nodes) moves as a whole: try it along the left
 * and along the right side of the levels it passes, keep what costs least.
 * The swaps of transpose move one node at a time and leave such a flow where
 * moving any single piece of it would add crossings, even when the whole
 * line would cross less at the side (energy coming in from above, waste heat
 * leaving downwards next to operators with resources).
 */
function siftChains(graph) {
  const { layers } = graph;
  let changed = false;
  graph.chains.forEach(({ chain }) => {
    const dummies = chain.slice(1, -1);
    if (!dummies.length || dummies.some((dummy) => graph.fixedLayers.has(dummy.level))) {
      return;
    }
    // A border state with this flow only goes along, else the last piece
    // of the line would cross over to where it stayed.
    const source = chain[0];
    const target = chain[chain.length - 1];
    const movable = dummies.slice();
    if (source.boundary === 'input' && source.down.length === 1 && !source.up.length && !graph.fixedLayers.has(source.level)) {
      movable.push(source);
    }
    if (target.boundary === 'output' && target.up.length === 1 && !target.down.length && !graph.fixedLayers.has(target.level)) {
      movable.push(target);
    }
    const place = (side) => {
      movable.forEach((dummy) => {
        const layer = layers[dummy.level];
        layer.splice(layer.indexOf(dummy), 1);
        if (side === 'left') {
          layer.unshift(dummy);
        } else {
          layer.push(dummy);
        }
      });
    };
    // Only the levels of the moved pieces and their gaps change: count those
    // (with all usage costs, a usage elsewhere may share their resource).
    const levels = [...new Set(movable.map((node) => node.level))];
    const gaps = new Set();
    levels.forEach((k) => {
      if (k > 0) {
        gaps.add(k - 1);
      }
      if (k < layers.length - 1) {
        gaps.add(k);
      }
    });
    const cost = () => [...gaps].reduce((sum, k) => sum + countCrossings(layers[k], layers[k + 1]), 0) + usageCost(graph);
    const before = new Map(levels.map((k) => [k, layers[k].slice()]));
    const restore = (saved) => saved.forEach((layer, k) => {
      layers[k] = layer.slice();
    });
    let bestCost = cost();
    let bestOrder = null;
    ['left', 'right'].forEach((side) => {
      place(side);
      const value = cost();
      if (value < bestCost) {
        bestCost = value;
        bestOrder = new Map(levels.map((k) => [k, layers[k].slice()]));
      }
      restore(before);
    });
    if (bestOrder) {
      restore(bestOrder);
      changed = true;
    }
  });
  return changed;
}

/**
 * What an order costs: crossings between levels, and for every usage the
 * lines (1) and elements (2) between its operator and the nearer side, which
 * the usage line has to cross or go around on its way to the resource.
 */
function orderCost(graph) {
  return countAllCrossings(graph.layers) + usageCost(graph);
}

function usageCost(graph) {
  let cost = 0;
  usageSides(graph).forEach((sides) => {
    cost += Math.min(sides.left, sides.right);
  });
  return cost;
}

/**
 * The part of usageCost that changes when level k is reordered: the
 * resources used in level k, with what the other levels add (`base`,
 * usageSides without level k) held fixed.
 */
function levelUsageCost(graph, k, base) {
  const own = usageSides(graph, (level) => level === k);
  let cost = 0;
  own.forEach((sides, resourceId) => {
    const other = base.get(resourceId) || { left: 0, right: 0 };
    cost += Math.min(other.left + sides.left, other.right + sides.right);
  });
  return cost;
}

/**
 * Per TechnicalResource what its usage lines meet on the way to either side
 * of the SystemLimit: 1 for a line passing the level, 2 for an element (the
 * line has to go around it). All usages of a resource go to one side.
 */
function usageSides(graph, levels = null) {
  const sides = new Map();
  graph.usageItems.forEach(({ operator, resourceId }) => {
    if (levels && !levels(operator.level)) {
      return;
    }
    const layer = graph.layers[operator.level];
    const at = layer.indexOf(operator);
    let left = 0;
    let right = 0;
    layer.forEach((node, i) => {
      if (i === at) {
        return;
      }
      const weight = node.dummy ? 1 : 2;
      if (i < at) {
        left += weight;
      } else {
        right += weight;
      }
    });
    const entry = sides.get(resourceId) || { left: 0, right: 0 };
    entry.left += left;
    entry.right += right;
    sides.set(resourceId, entry);
  });
  return sides;
}

/**
 * Local improvement after the barycenter sweeps: swap neighbors in a level
 * while that lowers the cost of the level and its two gaps.
 */
function transpose(graph) {
  const { layers } = graph;
  const users = new Set(graph.usageItems.map((item) => item.operator));
  const usedIn = new Set(graph.usageItems.map((item) => item.operator.level));
  for (let pass = 0; pass < C.TRANSPOSE_PASSES; pass++) {
    let improved = false;
    layers.forEach((layer, k) => {
      if (graph.fixedLayers.has(k)) {
        return;
      }
      // Swapping neighbors a and b changes only the crossings among their own
      // lines; the neighbor levels stay as they are while this level is done.
      const above = k > 0 ? new Map(layers[k - 1].map((node, index) => [node, index])) : null;
      const below = k < layers.length - 1 ? new Map(layers[k + 1].map((node, index) => [node, index])) : null;
      const between = (left, right) => pairCrossings(left, right, 'up', above) + pairCrossings(left, right, 'down', below);
      // what the other levels add to the usage costs stays the same here
      const base = usedIn.has(k) ? usageSides(graph, (level) => level !== k) : null;
      for (let i = 0; i < layer.length - 1; i++) {
        const a = layer[i];
        const b = layer[i + 1];
        const usage = base && (users.has(a) || users.has(b));
        const before = between(a, b) + (usage ? levelUsageCost(graph, k, base) : 0);
        layer[i] = b;
        layer[i + 1] = a;
        const after = between(b, a) + (usage ? levelUsageCost(graph, k, base) : 0);
        if (after < before) {
          improved = true;
        } else {
          layer[i] = a;
          layer[i + 1] = b;
        }
      }
    });
    if (!improved) {
      break;
    }
  }
}

/**
 * Crossings among the lines of `left` and `right` (left standing left of
 * right) towards the level indexed by `position` ('up' or 'down').
 */
function pairCrossings(left, right, direction, position) {
  if (!position) {
    return 0;
  }
  let crossings = 0;
  left[direction].forEach((x) => {
    const p = position.get(x);
    if (p === undefined) {
      return;
    }
    right[direction].forEach((y) => {
      const q = position.get(y);
      if (q !== undefined && p > q) {
        crossings++;
      }
    });
  });
  return crossings;
}

function sortByBarycenter(layer, reference, direction) {
  const position = new Map(reference.map((node, index) => [node, index]));
  const keys = new Map();
  layer.forEach((node, index) => {
    const neighbors = node[direction].filter((neighbor) => position.has(neighbor));
    const key = neighbors.length
      ? neighbors.reduce((sum, neighbor) => sum + position.get(neighbor), 0) / neighbors.length
      : index;
    keys.set(node, { key, index });
  });
  layer.sort((a, b) => (keys.get(a).key - keys.get(b).key) || (keys.get(a).index - keys.get(b).index));
}

function countAllCrossings(layers) {
  let total = 0;
  for (let k = 0; k < layers.length - 1; k++) {
    total += countCrossings(layers[k], layers[k + 1]);
  }
  return total;
}

/**
 * Crossings between two levels: pairs of lines whose ends are in opposite
 * order in the two levels (lines from one element or into one never cross).
 * Counted as inversions with a Fenwick tree, O(E log V) instead of comparing
 * every pair; the ordering calls this very often (review 2026-11-14).
 */
function countCrossings(upper, lower) {
  const lowerIndex = new Map(lower.map((node, index) => [node, index]));
  const tree = new Array(lower.length + 1).fill(0);
  const add = (i) => {
    for (let k = i + 1; k <= lower.length; k += k & -k) {
      tree[k]++;
    }
  };
  // how many inserted lines end at or left of lower index i
  const upTo = (i) => {
    let sum = 0;
    for (let k = i + 1; k > 0; k -= k & -k) {
      sum += tree[k];
    }
    return sum;
  };
  let inserted = 0;
  let crossings = 0;
  upper.forEach((node) => {
    const ends = [];
    node.down.forEach((neighbor) => {
      const index = lowerIndex.get(neighbor);
      if (index !== undefined) {
        ends.push(index);
      }
    });
    // lines from elements further left that end further right cross these
    ends.forEach((index) => {
      crossings += inserted - upTo(index);
    });
    ends.forEach((index) => {
      add(index);
      inserted++;
    });
  });
  return crossings;
}

// --- Horizontal coordinates --------------------------------------------------

function separation(left, right) {
  const gap = left.dummy || right.dummy ? C.DUMMY_GAP : C.NODE_GAP;
  const labelRoom = right.kind === 'state' ? right.labelRoom : 0;
  return left.width / 2 + right.width / 2 + gap + labelRoom;
}

function assignX(graph) {
  const { layers } = graph;
  // Tidy mode too starts from the order alone, not from the drawn x: an
  // element without lines to align with would keep its drawn place while the
  // aligned rest moves, and every tidy would push the two further apart
  // (review 2026-11-14). From the order alone a second tidy changes nothing.
  layers.forEach((layer) => {
    let x = 0;
    layer.forEach((node, index) => {
      x = index === 0 ? 0 : x + separation(layer[index - 1], node);
      node.x = x;
    });
  });

  // A one to one link (single neighbor on both sides) or a dummy node weighs
  // more, so these connections end up straight. Locked dummy nodes keep the
  // vertical line chosen for their flow.
  const align = (layer, direction) => {
    const opposite = direction === 'up' ? 'down' : 'up';
    const desired = [];
    const weights = [];
    layer.forEach((node) => {
      if (node.lock !== undefined) {
        desired.push(node.lock);
        weights.push(1000);
        return;
      }
      const neighbors = node[direction];
      if (!neighbors.length) {
        desired.push(node.x);
        weights.push(1);
        return;
      }
      desired.push(neighbors.reduce((sum, neighbor) => sum + neighbor.x, 0) / neighbors.length);
      const oneToOne = neighbors.length === 1 && neighbors[0][opposite].length === 1;
      weights.push(node.dummy || oneToOne ? 8 : 1);
    });
    placeInOrder(layer, desired, weights);
  };
  const sweeps = (count) => {
    for (let sweep = 0; sweep < count; sweep++) {
      for (let k = 1; k < layers.length; k++) {
        align(layers[k], 'up');
      }
      for (let k = layers.length - 2; k >= 0; k--) {
        align(layers[k], 'down');
      }
    }
  };

  sweeps(C.COORDINATE_SWEEPS);
  // One vertical line per long flow, then let the other elements settle around it.
  graph.chains.forEach(({ chain }) => {
    const dummies = chain.slice(1, -1);
    if (!dummies.length) {
      return;
    }
    const xs = dummies.map((dummy) => dummy.x).sort((a, b) => a - b);
    const lock = xs[Math.floor(xs.length / 2)];
    dummies.forEach((dummy) => {
      dummy.lock = lock;
    });
  });
  sweeps(C.COORDINATE_SWEEPS / 2);
  straighten(graph);
}

/**
 * Final pass: put all dummy nodes of a long flow on one vertical line and align
 * one to one links, wherever the neighbors in the level leave room.
 */
function straighten(graph) {
  const { layers } = graph;
  const index = new Map();
  layers.forEach((layer) => layer.forEach((node, i) => index.set(node, i)));
  const fits = (node, x) => {
    const layer = layers[node.level];
    const i = index.get(node);
    const left = layer[i - 1];
    const right = layer[i + 1];
    return (!left || left.x + separation(left, node) <= x + 0.01)
      && (!right || x + separation(node, right) <= right.x + 0.01);
  };

  graph.chains.forEach(({ chain }) => {
    const dummies = chain.slice(1, -1);
    if (!dummies.length) {
      return;
    }
    const xs = dummies.map((dummy) => dummy.x).sort((a, b) => a - b);
    // Straight on from an element the flow leaves alone, or straight into one
    // it reaches alone, saves the two bends of a jog; then the locked line.
    const source = chain[0];
    const target = chain[chain.length - 1];
    const candidates = [
      source.down.length === 1 ? source.x : undefined,
      target.up.length === 1 ? target.x : undefined,
      dummies[0].lock, target.x, source.x, xs[Math.floor(xs.length / 2)], ...xs
    ].filter((x) => x !== undefined);
    const straightX = candidates.find((x) => dummies.every((dummy) => fits(dummy, x)));
    if (straightX !== undefined) {
      dummies.forEach((dummy) => {
        dummy.x = straightX;
      });
    }
  });

  // Links that are only a few pixels off vertical: move one end if the level
  // leaves room, a nearly straight line reads worse than a straight one.
  layers.forEach((layer) => {
    layer.forEach((upper) => {
      upper.down.forEach((lower) => {
        const dx = Math.abs(upper.x - lower.x);
        if (dx <= 0.5 || dx > C.SNAP_DISTANCE || (upper.dummy && lower.dummy)) {
          return;
        }
        if (!lower.dummy && lower.up.length === 1 && fits(lower, upper.x)) {
          lower.x = upper.x;
        } else if (!upper.dummy && upper.down.length === 1 && fits(upper, lower.x)) {
          upper.x = lower.x;
        } else if (!lower.dummy && fits(lower, upper.x)) {
          lower.x = upper.x;
        }
      });
    });
  });

  for (let pass = 0; pass < 2; pass++) {
    layers.forEach((layer) => {
      layer.forEach((upper) => {
        if (upper.dummy || upper.down.length !== 1) {
          return;
        }
        const lower = upper.down[0];
        if (lower.dummy || lower.up.length !== 1 || Math.abs(upper.x - lower.x) < 0.5) {
          return;
        }
        if (fits(lower, upper.x) && lower.down.length <= 1) {
          lower.x = upper.x;
        } else if (fits(upper, lower.x) && upper.up.length === 0) {
          upper.x = lower.x;
        }
      });
    });
  }
}

/**
 * Least squares placement that keeps the order and the minimum separation:
 * with offsets o_i for the separations the positions minus offsets must be non
 * decreasing, which is a weighted isotonic regression solved by pool adjacent
 * violators.
 */
function placeInOrder(layer, desired, weights) {
  if (!layer.length) {
    return;
  }
  const offsets = [0];
  for (let i = 1; i < layer.length; i++) {
    offsets.push(offsets[i - 1] + separation(layer[i - 1], layer[i]));
  }
  const blocks = [];
  layer.forEach((node, i) => {
    blocks.push({ value: desired[i] - offsets[i], weight: weights ? weights[i] : 1, count: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const last = blocks.pop();
      const previous = blocks.pop();
      const weight = previous.weight + last.weight;
      blocks.push({
        value: (previous.value * previous.weight + last.value * last.weight) / weight,
        weight,
        count: previous.count + last.count
      });
    }
  });
  let i = 0;
  blocks.forEach((block) => {
    for (let n = 0; n < block.count; n++, i++) {
      layer[i].x = block.value + offsets[i];
    }
  });
}

// --- Usage planning (needs x positions, feeds the gap heights) --------------

function planUsages(model, graph) {
  // A resource goes to the side where its usage lines meet fewer lines and
  // elements (usageSides, the rule the ordering optimized for), to the right
  // when both are alike. A usage is blocked when an element stands between
  // its operator and that side.
  const sides = usageSides(graph);
  const sideOf = (resourceId) => {
    const entry = sides.get(resourceId);
    return entry && entry.left < entry.right ? 'left' : 'right';
  };
  return graph.usageItems.map(({ usage, operator, resourceId, reversed }) => {
    const others = graph.layers[operator.level].filter((node) => !node.dummy && node !== operator);
    const side = graph.drawnSide.get(resourceId) || sideOf(resourceId);
    const rightFree = !others.some((node) => node.x > operator.x);
    const leftFree = !others.some((node) => node.x < operator.x);
    return {
      usage,
      operator,
      resourceId,
      reversed,
      rightFree,
      leftFree,
      side,
      blocked: side === 'right' ? !rightFree : !leftFree
    };
  });
}

// --- Vertical coordinates ------------------------------------------------------

function gapKey(level) {
  return String(level);
}

function assignY(graph, usagePlan) {
  const { layers, lastLevel } = graph;

  // Horizontal tracks per gap between level k and k+1: one per source of a
  // bending segment, so all flows leaving one element share their bend (the
  // usual FPB fork), one per back edge end, one per blocked usage.
  const tracks = new Map();
  const addTrack = (level, key, x, upX, downX) => {
    const id = gapKey(level);
    if (!tracks.has(id)) {
      tracks.set(id, []);
    }
    let item = tracks.get(id).find((candidate) => candidate.key === key);
    if (!item) {
      item = { key, x, up: [], down: [] };
      tracks.get(id).push(item);
    }
    item.x = Math.min(item.x, x);
    if (upX !== undefined) {
      item.up.push(upX);
    }
    if (downX !== undefined) {
      item.down.push(downX);
    }
  };

  graph.chains.forEach((entry) => {
    const { flow, chain } = entry;
    const straightAlternative = flow.$type === 'fpb:AlternativeFlow' && chain.length === 2;
    if (straightAlternative) {
      return;
    }
    for (let i = 0; i < chain.length - 1; i++) {
      if (segmentBends(chain, i)) {
        addTrack(chain[i].level, chainTrackKey(entry, i), chain[i].x, chain[i].x, chain[i + 1].x);
      }
    }
  });
  graph.back.forEach(({ flow, source, target }) => {
    addTrack(source.level, `back:${flow.id}`, source.x, source.x, undefined);
    addTrack(target.level - 1, `back:${flow.id}`, target.x, undefined, target.x);
  });
  usagePlan.filter((item) => item.blocked).forEach((item) => {
    addTrack(item.operator.level, `usage:${item.usage.id}`, item.operator.x, item.operator.x, undefined);
  });
  (graph.side || []).filter((item) => sideBlocked(graph, item)).forEach(({ flow, source, target }) => {
    addTrack(source.level, `side:${flow.id}`, Math.min(source.x, target.x), source.x, undefined);
    addTrack(source.level, `side:${flow.id}`, Math.min(source.x, target.x), target.x, undefined);
  });

  tracks.forEach((items, id) => tracks.set(id, orderTracks(items)));

  const levelHeight = layers.map((layer) => layer.reduce((max, node) => Math.max(max, node.height), 0));
  // Labels of states are drawn above the symbol, keep the tracks clear of them.
  const labelReserve = (k) => (layers[k + 1] || [])
    .filter((node) => node.kind === 'state' && node.labelHeight)
    .reduce((max, node) => Math.max(max, node.labelHeight + C.LABEL_PADDING), 0);
  const gapHeight = (k) => {
    const count = (tracks.get(gapKey(k)) || []).length;
    return C.LEVEL_GAP + Math.max(0, count - 1) * C.TRACK_SPACING + labelReserve(k);
  };

  const top = [];
  const bottom = [];
  let y = 0;
  for (let k = 0; k <= lastLevel; k++) {
    top[k] = y;
    bottom[k] = y + levelHeight[k];
    if (k < lastLevel) {
      y = bottom[k] + gapHeight(k);
    }
  }
  graph.levelTop = top;
  graph.levelBottom = bottom;
  graph.levelHeight = levelHeight;

  graph.nodes.forEach((node) => {
    node.cy = top[node.level] + levelHeight[node.level] / 2;
  });

  const trackY = new Map();
  tracks.forEach((items, id) => {
    const k = Number(id);
    items.forEach(({ key }, index) => {
      let value;
      if (k < 0) {
        value = top[0] - C.OUTSIDE_TRACK_OFFSET - index * C.TRACK_SPACING;
      } else if (k >= lastLevel) {
        value = bottom[lastLevel] + C.OUTSIDE_TRACK_OFFSET + index * C.TRACK_SPACING;
      } else {
        const span = (items.length - 1) * C.TRACK_SPACING;
        value = bottom[k] + (gapHeight(k) - labelReserve(k) - span) / 2 + index * C.TRACK_SPACING;
      }
      trackY.set(`${id}|${key}`, value);
    });
  });
  graph.trackY = trackY;
}

/**
 * Orders the tracks of one gap from top to bottom. Base order is the x of the
 * element a track starts at. A track with a line coming down at x has to lie
 * above a track with a line leaving downwards at the same x, otherwise the two
 * vertical pieces overlap and the flows cannot be told apart.
 */
function orderTracks(items) {
  const base = items.slice().sort((a, b) => (a.x - b.x) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const same = (a, b) => Math.abs(a - b) < 1;
  const above = new Map(base.map((item) => [item, new Set()]));
  base.forEach((a) => {
    base.forEach((b) => {
      if (a !== b && a.up.some((x) => b.down.some((y) => same(x, y)))) {
        above.get(b).add(a);
      }
    });
  });
  const result = [];
  const placed = new Set();
  while (result.length < base.length) {
    const next = base.find((item) => !placed.has(item) && [...above.get(item)].every((other) => placed.has(other)))
      || base.find((item) => !placed.has(item));
    result.push(next);
    placed.add(next);
  }
  return result;
}

/**
 * Whether segment i of a flow chain needs a horizontal piece. Ends that are
 * only a few pixels apart dock off center on the element instead.
 */
function segmentBends(chain, i) {
  return Math.abs(chain[i].x - chain[i + 1].x) > 0.5 && snapEnd(chain, i) === null;
}

/**
 * For a segment whose ends are a few pixels apart: the end that docks off
 * center ('target' or 'source'), or null if the segment bends. Only an end
 * without other lines forking or joining there may dock off center, otherwise
 * two almost parallel lines would be drawn.
 */
function snapEnd(chain, i) {
  const from = chain[i];
  const to = chain[i + 1];
  const dx = Math.abs(from.x - to.x);
  const snapsAt = (node) => !node.dummy && dx <= Math.min(C.SNAP_DISTANCE, node.width / 2 - C.SNAP_INSET);
  if (i === chain.length - 2 && snapsAt(to) && to.up.length === 1) {
    return 'target';
  }
  if (i === 0 && snapsAt(from) && from.down.length === 1) {
    return 'source';
  }
  return null;
}

/**
 * Track of a bending segment: flows leaving one element share a bend (fork),
 * flows joining into one element share a bend (join), as in hand drawn FPBs.
 */
/**
 * A flow drawn upwards (tidy mode) bends on a track of its own: it must not
 * share a fork or join with the flows that really leave or enter there.
 */
function chainTrackKey(entry, i) {
  return entry.reversed ? `rev:${entry.flow.id}:${i}` : trackKey(entry.chain, i);
}

function trackKey(chain, i) {
  const from = chain[i];
  const to = chain[i + 1];
  if (from.down.length <= 1 && to.up.length > 1) {
    return `in:${to.id}`;
  }
  return `node:${from.id}`;
}

function shiftTracks(trackY, dy) {
  const shifted = new Map();
  trackY.forEach((value, key) => shifted.set(key, value + dy));
  return shifted;
}

function track(graph, level, key) {
  return graph.trackY.get(`${gapKey(level)}|${key}`);
}

function systemLimitBounds(graph) {
  const { layers, lastLevel } = graph;
  let minLeft = Infinity;
  let maxRight = -Infinity;
  graph.nodes.forEach((node) => {
    const half = node.dummy ? 0 : node.width / 2;
    const labelRoom = node.kind === 'state' ? node.labelRoom : 0;
    minLeft = Math.min(minLeft, node.x - half - labelRoom);
    maxRight = Math.max(maxRight, node.x + half);
  });
  if (!isFinite(minLeft)) {
    minLeft = 0;
    maxRight = 0;
  }

  const channels = graph.back.length;
  const left = minLeft - C.MARGIN_LEFT;
  let right = maxRight + C.MARGIN_RIGHT + channels * C.CHANNEL_SPACING;
  // The SystemLimit name is drawn right aligned at the top edge, where the
  // input states sit. Keep the rightmost input state clear of it.
  const nameWidth = graph.systemLimitName ? Math.min(C.NAME_MAX_WIDTH, graph.systemLimitName.length * C.NAME_CHAR_WIDTH) + C.NODE_GAP / 2 : 0;
  layers[0].forEach((node) => {
    right = Math.max(right, node.x + node.width / 2 + nameWidth);
  });
  graph.channelX = graph.back.map((item, index) => maxRight + C.MARGIN_RIGHT / 2 + index * C.CHANNEL_SPACING);
  if (right - left < C.MIN_SYSTEM_LIMIT_WIDTH) {
    right = left + C.MIN_SYSTEM_LIMIT_WIDTH;
  }

  const topY = layers[0].length
    ? graph.levelTop[0] + graph.levelHeight[0] / 2
    : graph.levelTop[0] - C.MARGIN_EMPTY_LEVEL;
  const bottomY = layers[lastLevel].length
    ? graph.levelTop[lastLevel] + graph.levelHeight[lastLevel] / 2
    : graph.levelTop[lastLevel] + C.MARGIN_EMPTY_LEVEL;

  return { x: left, y: topY, width: right - left, height: Math.max(bottomY - topY, 2 * C.MARGIN_EMPTY_LEVEL) };
}

// --- Routing -------------------------------------------------------------------

function routeFlows(graph, connections) {
  graph.chains.forEach((entry) => {
    const { flow, chain, reversed } = entry;
    // chain[0] is the upper end; for a flow drawn upwards that is its target
    const source = chain[0];
    const target = chain[chain.length - 1];
    const start = { x: source.x, y: source.cy + source.height / 2 };
    const end = { x: target.x, y: target.cy - target.height / 2 };
    const store = (points) => connections.set(flow.id, reversed ? offsetEnds(points).reverse() : points);

    if (flow.$type === 'fpb:AlternativeFlow' && chain.length === 2) {
      store([start, end]);
      return;
    }

    const points = [start];
    let x = start.x;
    for (let i = 0; i < chain.length - 1; i++) {
      const to = chain[i + 1];
      if (segmentBends(chain, i)) {
        const y = track(graph, chain[i].level, chainTrackKey(entry, i));
        points.push({ x, y }, { x: to.x, y });
        x = to.x;
      } else if (Math.abs(x - to.x) > 0.5 && snapEnd(chain, i) === 'source') {
        // Leave the source a little off center, the line arrives straight.
        start.x = to.x;
        x = to.x;
      }
    }
    // Snapped at the target (or straight): dock where the line arrives.
    end.x = x;
    points.push(end);
    store(simplify(points));
  });

  // Tidy mode: a flow to a neighbor in the same row runs level from side to
  // side; with an element between them it goes around below the row.
  (graph.side || []).forEach((item) => {
    const { flow, source, target } = item;
    if (!sideBlocked(graph, item)) {
      const direction = Math.sign(target.x - source.x) || 1;
      connections.set(flow.id, [
        { x: source.x + direction * source.width / 2, y: source.cy },
        { x: target.x - direction * target.width / 2, y: target.cy }
      ]);
      return;
    }
    const below = track(graph, source.level, `side:${flow.id}`);
    // off the bottom center, where the flows of the next row leave and arrive
    const off = C.PORT_OFFSET;
    connections.set(flow.id, simplify([
      { x: source.x + off, y: source.cy + source.height / 2 },
      { x: source.x + off, y: below },
      { x: target.x + off, y: below },
      { x: target.x + off, y: target.cy + target.height / 2 }
    ]));
  });

  graph.back.forEach(({ flow, source, target }, index) => {
    const channel = graph.channelX[index];
    const below = track(graph, source.level, `back:${flow.id}`);
    const above = track(graph, target.level - 1, `back:${flow.id}`);
    connections.set(flow.id, simplify([
      { x: source.x, y: source.cy + source.height / 2 },
      { x: source.x, y: below },
      { x: channel, y: below },
      { x: channel, y: above },
      { x: target.x, y: above },
      { x: target.x, y: target.cy - target.height / 2 }
    ]));
  });
}

/**
 * A flow drawn upwards (tidy mode) leaves its source at the top and enters
 * its target from below, where the other flows of those elements arrive and
 * leave in the middle: its upright end pieces move PORT_OFFSET to the side.
 */
function offsetEnds(points) {
  const result = points.map((point) => ({ x: point.x, y: point.y }));
  const upright = (a, b) => Math.abs(a.x - b.x) < 0.01;
  const shift = (i, j) => {
    result[i].x += C.PORT_OFFSET;
    result[j].x += C.PORT_OFFSET;
  };
  const last = result.length - 1;
  if (last < 1) {
    return result;
  }
  if (upright(result[0], result[1])) {
    shift(0, 1);
  }
  if (last > 1 && upright(result[last - 1], result[last])) {
    shift(last - 1, last);
  }
  return result;
}

/** Does an element stand between the two ends of a flow within one row? */
function sideBlocked(graph, { source, target }) {
  const layer = graph.layers[source.level];
  const from = Math.min(layer.indexOf(source), layer.indexOf(target));
  const to = Math.max(layer.indexOf(source), layer.indexOf(target));
  return layer.slice(from + 1, to).some((node) => !node.dummy);
}

function simplify(points) {
  const result = [];
  points.forEach((point) => {
    const last = result[result.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) {
      return;
    }
    result.push({ x: point.x, y: point.y });
  });
  for (let i = result.length - 2; i > 0; i--) {
    const a = result[i - 1];
    const b = result[i];
    const c = result[i + 1];
    const vertical = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01;
    const horizontal = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01;
    if (vertical || horizontal) {
      result.splice(i, 1);
    }
  }
  return result;
}

// --- TechnicalResources ------------------------------------------------------

function placeResources(model, graph, bounds, usagePlan, shapes, connections) {
  if (!model.resources.length) {
    return;
  }
  const systemLeft = bounds.x;
  const systemRight = bounds.x + bounds.width;

  // Height: a resource used once sits level with its operator, so the line is
  // straight; one used by several operators sits level with the middle one.
  const entries = model.resources.map((resource, index) => {
    const items = usagePlan.filter((item) => item.resourceId === resource.id);
    const ys = items.map((item) => item.operator.cy).sort((a, b) => a - b);
    return {
      resource,
      index,
      items,
      cy: ys.length ? ys[Math.floor((ys.length - 1) / 2)] : null,
      // tidy mode: the order of the drawing, top to bottom
      drawnY: graph.drawnY.has(resource.id) ? graph.drawnY.get(resource.id) : null,
      side: items.length ? items[0].side : (graph.drawnSide.get(resource.id) || 'right')
    };
  });
  let fallback = bounds.y;
  entries.forEach((entry) => {
    if (entry.cy === null) {
      entry.cy = fallback + C.RESOURCE_SIZE.height / 2;
    }
    fallback = Math.max(fallback, entry.cy + C.RESOURCE_SIZE.height);
  });
  ['right', 'left'].forEach((side) => {
    const sortKey = (entry) => (graph.keep && entry.drawnY !== null ? entry.drawnY : entry.cy);
    const column = entries.filter((entry) => entry.side === side)
      .sort((a, b) => (sortKey(a) - sortKey(b)) || (a.index - b.index));
    const centers = placeVertically(column, column.map((entry) => entry.cy));
    column.forEach((entry, i) => {
      entry.y = centers[i];
    });
  });

  // Where each usage line leaves its level: level with the operator, or for a
  // blocked one on its track below the level.
  const leaveY = (item) => (item.blocked ? track(graph, item.operator.level, `usage:${item.usage.id}`) : item.operator.cy);
  const straight = (entry) => entry.items.every((item) => !item.blocked && Math.abs(item.operator.cy - entry.y) < 0.5);

  ['right', 'left'].forEach((side) => {
    const sign = side === 'right' ? 1 : -1;
    const systemEdge = side === 'right' ? systemRight : systemLeft;
    const onSide = entries.filter((entry) => entry.side === side);
    // One channel per resource: its usage lines join there and run as one
    // line to the resource. A resource whose lines are all straight needs none.
    const channelled = orderChannels(onSide.filter((entry) => entry.items.length && !straight(entry)), leaveY);
    const columnX = side === 'right'
      ? systemRight + C.RESOURCE_OFFSET + channelled.length * C.CHANNEL_SPACING
      : systemLeft - C.RESOURCE_OFFSET - channelled.length * C.CHANNEL_SPACING - C.RESOURCE_SIZE.width;
    const resourceEdge = side === 'right' ? columnX : columnX + C.RESOURCE_SIZE.width;
    const channelX = new Map(channelled.map((entry, i) => [entry, systemEdge + sign * (C.RESOURCE_OFFSET / 2 + i * C.CHANNEL_SPACING)]));

    onSide.forEach((entry) => {
      shapes.set(entry.resource.id, {
        x: columnX,
        y: entry.y - C.RESOURCE_SIZE.height / 2,
        width: C.RESOURCE_SIZE.width,
        height: C.RESOURCE_SIZE.height
      });
      entry.items.forEach((item) => {
        const { operator, usage } = item;
        const startX = operator.x + sign * operator.width / 2;
        // tidy mode: a flow in the row may leave this side in the middle
        const exitY = graph.keep && (graph.side || []).some((flow) => flow.source === operator || flow.target === operator)
          ? operator.cy + C.PORT_OFFSET
          : operator.cy;
        const channel = channelX.has(entry) ? channelX.get(entry) : null;
        let points;
        if (!item.blocked) {
          points = channel === null
            ? [{ x: startX, y: operator.cy }, { x: resourceEdge, y: entry.y }]
            : [
              { x: startX, y: operator.cy },
              { x: channel, y: operator.cy },
              { x: channel, y: entry.y },
              { x: resourceEdge, y: entry.y }
            ];
        } else {
          // Leave the operator sideways into the free space next to it, then
          // run below the level to the channel.
          const layer = graph.layers[operator.level];
          const neighbors = layer.filter((node) => !node.dummy && sign * (node.x - operator.x) > 0)
            .map((node) => node.x - sign * (node.width / 2 + (sign > 0 && node.kind === 'state' ? node.labelRoom : 0)));
          const nearest = neighbors.length
            ? (sign > 0 ? Math.min(...neighbors) : Math.max(...neighbors))
            : startX + sign * C.NODE_GAP;
          const detourX = sign > 0
            ? Math.min(startX + C.NODE_GAP / 2, (startX + nearest) / 2)
            : Math.max(startX - C.NODE_GAP / 2, (startX + nearest) / 2);
          const trackValue = leaveY(item);
          const x = channel === null ? systemEdge + sign * C.RESOURCE_OFFSET / 2 : channel;
          points = [
            { x: startX, y: exitY },
            { x: detourX, y: exitY },
            { x: detourX, y: trackValue },
            { x, y: trackValue },
            { x, y: entry.y },
            { x: resourceEdge, y: entry.y }
          ];
        }
        points = simplify(points);
        connections.set(usage.id, item.reversed ? points.reverse() : points);
      });
    });
  });
}

/**
 * Orders the channels of one side from the SystemLimit outwards. A usage line
 * runs level from its operator to its channel and crosses every channel
 * nearer to the SystemLimit whose vertical span it passes; the line into a
 * resource crosses every channel further out. Up to seven channels all orders
 * are tried, more are sorted by span (shortest innermost).
 */
function orderChannels(entries, leaveY) {
  const spans = new Map(entries.map((entry) => {
    const ys = [entry.y, ...entry.items.map(leaveY)];
    return [entry, { lo: Math.min(...ys), hi: Math.max(...ys) }];
  }));
  const within = (y, span) => y > span.lo + 0.5 && y < span.hi - 0.5;
  const cost = (order) => {
    let total = 0;
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const inner = order[i];
        const outer = order[j];
        outer.items.forEach((item) => {
          if (within(leaveY(item), spans.get(inner))) {
            total++;
          }
        });
        if (within(inner.y, spans.get(outer))) {
          total++;
        }
      }
    }
    return total;
  };
  const bySpan = entries.slice().sort((a, b) => ((spans.get(a).hi - spans.get(a).lo) - (spans.get(b).hi - spans.get(b).lo)) || (a.index - b.index));
  if (entries.length > 7) {
    return bySpan;
  }
  let best = bySpan;
  let bestCost = cost(bySpan);
  const permute = (rest, chosen) => {
    if (bestCost === 0) {
      return;
    }
    if (!rest.length) {
      const value = cost(chosen);
      if (value < bestCost) {
        bestCost = value;
        best = chosen.slice();
      }
      return;
    }
    rest.forEach((entry, i) => {
      chosen.push(entry);
      permute(rest.slice(0, i).concat(rest.slice(i + 1)), chosen);
      chosen.pop();
    });
  };
  permute(bySpan, []);
  return best;
}

function placeVertically(column, desired) {
  const offsets = [0];
  for (let i = 1; i < column.length; i++) {
    offsets.push(offsets[i - 1] + C.RESOURCE_SIZE.height + C.RESOURCE_GAP);
  }
  const blocks = [];
  desired.forEach((value, i) => {
    blocks.push({ value: value - offsets[i], weight: 1, count: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const last = blocks.pop();
      const previous = blocks.pop();
      const weight = previous.weight + last.weight;
      blocks.push({
        value: (previous.value * previous.weight + last.value * last.weight) / weight,
        weight,
        count: previous.count + last.count
      });
    }
  });
  const result = [];
  blocks.forEach((block) => {
    for (let n = 0; n < block.count; n++) {
      result.push(block.value + offsets[result.length]);
    }
  });
  return result;
}

function placeResourcesWithoutSystemLimit(model, shapes) {
  model.resources.forEach((resource, index) => {
    shapes.set(resource.id, {
      x: C.ORIGIN_X + index * (C.RESOURCE_SIZE.width + C.NODE_GAP),
      y: C.ORIGIN_Y,
      width: C.RESOURCE_SIZE.width,
      height: C.RESOURCE_SIZE.height
    });
  });
}

// ---------------------------------------------------------------------------
// Incremental placement (existing visual information is kept)
// ---------------------------------------------------------------------------

function boxOf(model, id) {
  const visual = model.visual.get(id);
  return hasShapeVisual(visual) ? { x: visual.x, y: visual.y, width: visual.width, height: visual.height } : null;
}

function overlaps(a, b, margin) {
  return a.x < b.x + b.width + margin && b.x < a.x + a.width + margin
    && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;
}

function placeMissingShapes(model, missingIds, boundaryOrder) {
  const missing = new Set(missingIds);
  const moved = new Set();
  const systemLimit = boxOf(model, model.systemLimit.id);
  const graph = buildGraph(model, boundaryOrder, null);
  const placedBoxes = () => model.shapeIds
    .filter((id) => id !== model.systemLimit.id && !missing.has(id))
    .map((id) => ({ id, box: boxOf(model, id) }))
    .filter((item) => item.box);
  // Existing lines between placed elements: a new element must not cover them.
  const existingLines = [...model.flows, ...model.usages]
    .filter((connection) => !missing.has(refId(connection.sourceRef)) && !missing.has(refId(connection.targetRef)))
    .map((connection) => model.visual.get(connection.id))
    .filter(hasConnectionVisual)
    .map((visual) => visual.waypoints);
  // Room for the label left of a state counts as occupied, for the new
  // element and for the ones already there.
  const withLabelRoom = (box, room) => ({ x: box.x - room, y: box.y, width: box.width + room, height: box.height });
  const isFree = (box, labelRoom) => {
    const extended = withLabelRoom(box, labelRoom);
    const occupied = placedBoxes().some((other) => overlaps(extended, withLabelRoom(other.box, labelRoomOf(model.data.get(other.id))), 20));
    if (occupied) {
      return false;
    }
    const padded = { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 };
    return !existingLines.some((points) => points.slice(0, -1)
      .some((point, i) => segmentIntersectsBox(point, points[i + 1], padded)));
  };

  const place = (id, box) => {
    const item = model.data.get(id);
    setVisual(model, id, { id, type: item.$type, x: round(box.x), y: round(box.y), width: box.width, height: box.height });
    missing.delete(id);
  };
  const shift = (id, dx, dy = 0) => {
    const visual = model.visual.get(id);
    visual.x = round(visual.x + dx);
    visual.y = round(visual.y + dy);
    moved.add(id);
  };
  // Growing downwards keeps the output states on the lower edge and moves
  // whatever lies below the SystemLimit along.
  const growDown = (bottom) => {
    const oldBottom = systemLimit.y + systemLimit.height;
    if (bottom <= oldBottom) {
      return;
    }
    const dy = bottom - oldBottom;
    model.shapeIds.forEach((id) => {
      if (id === model.systemLimit.id || missing.has(id)) {
        return;
      }
      const box = boxOf(model, id);
      if (!box) {
        return;
      }
      const onLowerEdge = isState(model.data.get(id))
        && Math.abs(box.y + box.height / 2 - oldBottom) <= C.BORDER_TOLERANCE;
      if (onLowerEdge || box.y >= oldBottom - 1) {
        shift(id, 0, dy);
      }
    });
    systemLimit.height = bottom - systemLimit.y;
    model.visual.get(model.systemLimit.id).height = round(systemLimit.height);
  };
  // Growing the SystemLimit to the right pushes the TechnicalResources beside
  // it along, so it never grows over them.
  const growRight = (right) => {
    const oldRight = systemLimit.x + systemLimit.width;
    if (right <= oldRight) {
      return;
    }
    const dx = right - oldRight;
    model.resources.forEach((resource) => {
      const box = !missing.has(resource.id) && boxOf(model, resource.id);
      if (box && box.x >= oldRight - 1) {
        shift(resource.id, dx);
      }
    });
    systemLimit.width = right - systemLimit.x;
    model.visual.get(model.systemLimit.id).width = round(systemLimit.width);
  };
  // Candidate x positions inside [from, to], nearest to the preferred x first.
  const candidatesX = (from, to, preferred) => {
    const list = [];
    for (let x = from; x <= to; x += 10) {
      list.push(x);
    }
    return list.sort((p, q) => (Math.abs(p - preferred) - Math.abs(q - preferred)) || (p - q));
  };
  const connectedCenterX = (id) => {
    const ends = model.flows
      .filter((flow) => refId(flow.sourceRef) === id || refId(flow.targetRef) === id)
      .map((flow) => boxOf(model, refId(flow.sourceRef) === id ? refId(flow.targetRef) : refId(flow.sourceRef)))
      .filter(Boolean);
    return ends.length ? ends.reduce((sum, box) => sum + box.x + box.width / 2, 0) / ends.length : null;
  };
  const nameWidth = typeof model.systemLimit.name === 'string' && model.systemLimit.name.trim()
    ? Math.min(C.NAME_MAX_WIDTH, model.systemLimit.name.trim().length * C.NAME_CHAR_WIDTH) + C.NODE_GAP / 2
    : 0;

  // Boundary states: a free place on their edge, otherwise right of the outermost state there.
  graph.nodes.filter((node) => !node.dummy && node.boundary && missing.has(node.id)).forEach((node) => {
    const item = model.data.get(node.id);
    const edge = node.boundary === 'input' ? 'top' : 'bottom';
    const edgeY = edge === 'top' ? systemLimit.y : systemLimit.y + systemLimit.height;
    const y = edgeY - node.height / 2;
    const labelRoom = labelRoomOf(item);
    const from = systemLimit.x + C.MARGIN_LEFT + labelRoom;
    const to = systemLimit.x + systemLimit.width - C.MARGIN_RIGHT - node.width - (edge === 'top' ? nameWidth : 0);
    const center = connectedCenterX(node.id);
    const preferred = center === null ? from : center - node.width / 2;
    let x = candidatesX(from, to, preferred)
      .find((candidate) => isFree({ x: candidate, y, width: node.width, height: node.height }, labelRoom));
    if (x === undefined) {
      const right = placedBoxes()
        .filter((other) => Math.abs(other.box.y + other.box.height / 2 - edgeY) <= C.BORDER_TOLERANCE)
        .reduce((max, other) => Math.max(max, other.box.x + other.box.width), systemLimit.x);
      x = right + C.NODE_GAP + labelRoom;
      while (!isFree({ x, y, width: node.width, height: node.height }, labelRoom)) {
        x += 10;
      }
      growRight(x + node.width + C.MARGIN_RIGHT + (edge === 'top' ? nameWidth : 0));
    }
    place(node.id, { x, y, width: node.width, height: node.height });
  });

  // Interior elements in level order: below their placed predecessors, at a
  // free place inside the SystemLimit, otherwise in a new column on the right.
  graph.nodes.filter((node) => !node.dummy && !node.boundary && missing.has(node.id))
    .sort((a, b) => (a.level - b.level) || (a.order - b.order))
    .forEach((node) => {
      const item = model.data.get(node.id);
      const predecessors = model.flows.filter((flow) => refId(flow.targetRef) === node.id)
        .map((flow) => boxOf(model, refId(flow.sourceRef))).filter(Boolean);
      const successors = model.flows.filter((flow) => refId(flow.sourceRef) === node.id)
        .map((flow) => boxOf(model, refId(flow.targetRef))).filter(Boolean);
      let y;
      if (predecessors.length) {
        y = Math.max(...predecessors.map((box) => box.y + box.height)) + C.LEVEL_GAP;
      } else if (successors.length) {
        y = Math.min(...successors.map((box) => box.y)) - C.LEVEL_GAP - node.height;
      } else {
        y = systemLimit.y + C.LEVEL_GAP + C.BORDER_TOLERANCE;
      }
      const minY = systemLimit.y + C.BORDER_TOLERANCE + C.STATE_SIZE.height / 2 + 10;
      y = Math.max(minY, y);
      // Keep a level gap (and room for labels) above the output states.
      growDown(y + node.height + C.LEVEL_GAP + C.STATE_LABEL_HEIGHT + C.STATE_SIZE.height / 2);

      const labelRoom = labelRoomOf(item);
      const from = systemLimit.x + C.MARGIN_LEFT + labelRoom;
      const to = systemLimit.x + systemLimit.width - C.MARGIN_RIGHT - node.width;
      const center = connectedCenterX(node.id);
      const preferred = center === null ? from : center - node.width / 2;
      let x = candidatesX(from, to, preferred)
        .find((candidate) => isFree({ x: candidate, y, width: node.width, height: node.height }, labelRoom));
      if (x === undefined) {
        x = placedBoxes()
          .filter((other) => model.nodes.some((n) => n.id === other.id))
          .reduce((max, other) => Math.max(max, other.box.x + other.box.width), systemLimit.x) + C.NODE_GAP + labelRoom;
        while (!isFree({ x, y, width: node.width, height: node.height }, labelRoom)) {
          x += 10;
        }
        growRight(x + node.width + C.MARGIN_RIGHT);
      }
      place(node.id, { x, y, width: node.width, height: node.height });
    });

  // TechnicalResources right of the SystemLimit at the height of their operator.
  model.resources.filter((resource) => missing.has(resource.id)).forEach((resource) => {
    const operatorBoxes = model.usages
      .filter((usage) => refId(usage.sourceRef) === resource.id || refId(usage.targetRef) === resource.id)
      .map((usage) => boxOf(model, refId(usage.sourceRef) === resource.id ? refId(usage.targetRef) : refId(usage.sourceRef)))
      .filter(Boolean);
    const cy = operatorBoxes.length
      ? operatorBoxes.reduce((sum, box) => sum + box.y + box.height / 2, 0) / operatorBoxes.length
      : systemLimit.y + C.RESOURCE_SIZE.height / 2;
    const candidate = {
      x: systemLimit.x + systemLimit.width + C.RESOURCE_OFFSET,
      y: cy - C.RESOURCE_SIZE.height / 2,
      width: C.RESOURCE_SIZE.width,
      height: C.RESOURCE_SIZE.height
    };
    let guard = 0;
    while (!isFree(candidate, 0) && guard++ < 500) {
      candidate.y += C.RESOURCE_SIZE.height + C.RESOURCE_GAP;
    }
    place(resource.id, candidate);
  });

  return moved;
}

/**
 * Routes a single connection between placed shapes the way FpbLayouter draws
 * new connections (vertical flows with bends, straight alternative flows,
 * horizontal usages). Tries several bend positions and takes the first route
 * that does not run through another element.
 */
function simpleRoute(model, connection) {
  const sourceId = refId(connection.sourceRef);
  const targetId = refId(connection.targetRef);
  const source = boxOf(model, sourceId);
  const target = boxOf(model, targetId);
  if (!source || !target) {
    return [];
  }
  const obstacles = model.shapeIds
    .filter((id) => id !== sourceId && id !== targetId && (!model.systemLimit || id !== model.systemLimit.id))
    .map((id) => boxOf(model, id))
    .filter(Boolean);
  // Lines of connections without a common end must not be covered or run
  // closely alongside; forks and joins may share their lines.
  const lines = [...model.flows, ...model.usages]
    .filter((other) => other !== connection
      && refId(other.sourceRef) !== sourceId && refId(other.targetRef) !== targetId
      && refId(other.sourceRef) !== targetId && refId(other.targetRef) !== sourceId)
    .map((other) => model.visual.get(other.id))
    .filter(hasConnectionVisual)
    .map((visual) => visual.waypoints);
  const candidates = connection.$type === 'fpb:Usage'
    ? usageCandidates(source, target)
    : flowCandidates(source, target, obstacles, connection.$type === 'fpb:AlternativeFlow');
  const free = candidates.find((points) => !routeHits(points, obstacles) && !routeCrowds(points, lines))
    || candidates.find((points) => !routeHits(points, obstacles))
    || candidates[0];
  return simplify(free).map((point) => ({ x: round(point.x), y: round(point.y) }));
}

/**
 * True if a horizontal or vertical piece of the route lies on, or closer than
 * a track spacing next to, a parallel piece of another line.
 */
function routeCrowds(points, lines) {
  const pieces = (list) => list.slice(0, -1).map((point, i) => [point, list[i + 1]]);
  const own = pieces(simplify(points));
  const others = [];
  lines.forEach((line) => others.push(...pieces(line)));
  return own.some(([a, b]) => others.some(([c, d]) => {
    const vertical = Math.abs(a.x - b.x) < 0.5 && Math.abs(c.x - d.x) < 0.5;
    const horizontal = Math.abs(a.y - b.y) < 0.5 && Math.abs(c.y - d.y) < 0.5;
    if (vertical) {
      const overlap = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
      return overlap > 2 && Math.abs(a.x - c.x) < C.TRACK_SPACING / 2 + 1;
    }
    if (horizontal) {
      const overlap = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
      return overlap > 2 && Math.abs(a.y - c.y) < C.TRACK_SPACING / 2 + 1;
    }
    return false;
  }));
}

function flowCandidates(source, target, obstacles, alternative) {
  const start = { x: source.x + source.width / 2, y: source.y + source.height };
  const end = { x: target.x + target.width / 2, y: target.y };
  const candidates = [];
  if (alternative || Math.abs(start.x - end.x) < 0.5) {
    candidates.push([start, end]);
  }
  const bend = C.TRACK_SPACING + 5;
  if (end.y - start.y > 2 * bend) {
    const bends = [(start.y + end.y) / 2, start.y + bend, end.y - bend];
    for (let y = start.y + bend + C.TRACK_SPACING; y < end.y - bend; y += C.TRACK_SPACING) {
      bends.push(y);
    }
    bends.forEach((y) => {
      candidates.push([start, { x: start.x, y }, { x: end.x, y }, end]);
    });
  }
  // Around obstacles: down, sideways into a lane, along it, back. Lanes right
  // beside an element come first (nearest to the direct line), the lanes
  // outside everything last.
  const all = [source, target, ...obstacles];
  const right = all.reduce((max, box) => Math.max(max, box.x + box.width), -Infinity) + C.NODE_GAP / 2;
  const left = all.reduce((min, box) => Math.min(min, box.x), Infinity) - C.NODE_GAP / 2;
  const middle = (start.x + end.x) / 2;
  const nearLanes = [];
  obstacles.forEach((box) => {
    if (box.y + box.height > start.y && box.y < end.y) {
      nearLanes.push(box.x - C.NODE_GAP / 3, box.x + box.width + C.NODE_GAP / 3);
    }
  });
  nearLanes.sort((a, b) => (Math.abs(a - middle) - Math.abs(b - middle)) || (a - b));
  [...nearLanes, right, left].forEach((lane) => {
    candidates.push([
      start,
      { x: start.x, y: start.y + bend },
      { x: lane, y: start.y + bend },
      { x: lane, y: end.y - bend },
      { x: end.x, y: end.y - bend },
      end
    ]);
  });
  return candidates;
}

function usageCandidates(source, target) {
  const sourceMid = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const targetMid = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  const toRight = sourceMid.x <= targetMid.x;
  const start = { x: toRight ? source.x + source.width : source.x, y: sourceMid.y };
  const end = { x: toRight ? target.x : target.x + target.width, y: targetMid.y };
  const step = toRight ? C.TRACK_SPACING + 5 : -(C.TRACK_SPACING + 5);
  return [(start.x + end.x) / 2, end.x - step, start.x + step].map((x) => [
    start, { x, y: start.y }, { x, y: end.y }, end
  ]);
}

function routeHits(points, obstacles) {
  for (let i = 0; i < points.length - 1; i++) {
    if (obstacles.some((box) => segmentIntersectsBox(points[i], points[i + 1], box))) {
      return true;
    }
  }
  return false;
}

/**
 * Liang-Barsky clipping against the box shrunk by one pixel, so a segment that
 * only touches an edge does not count.
 */
function segmentIntersectsBox(p, q, box) {
  const minX = box.x + 1;
  const maxX = box.x + box.width - 1;
  const minY = box.y + 1;
  const maxY = box.y + box.height - 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (pValue, qValue) => {
    if (pValue === 0) {
      return qValue >= 0;
    }
    const t = qValue / pValue;
    if (pValue < 0) {
      if (t > t1) {
        return false;
      }
      t0 = Math.max(t0, t);
    } else {
      if (t < t0) {
        return false;
      }
      t1 = Math.min(t1, t);
    }
    return true;
  };
  return clip(-dx, p.x - minX) && clip(dx, maxX - p.x) && clip(-dy, p.y - minY) && clip(dy, maxY - p.y) && t0 <= t1;
}
