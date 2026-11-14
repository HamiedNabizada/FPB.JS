// tests/unit/layout/layoutMetrics.js
/**
 * Measures the quality of a layout on the JSON exchange format, the way a
 * reader sees it: elements on top of each other, lines through elements,
 * crossings, pieces of line shared by flows that have nothing in common (the
 * reader cannot tell them apart), lines through the names of states, bends.
 *
 * State names are drawn above the state, right aligned to its left edge, at
 * about 7.2 px per character, wrapped at 150 px, 16 px per line (measured in
 * the browser on the MPS 500 model). The estimate here errs on the wide side.
 */

const STATE_TYPES = ['fpb:Product', 'fpb:Energy', 'fpb:Information'];
const FLOW_TYPES = ['fpb:Flow', 'fpb:ParallelFlow', 'fpb:AlternativeFlow'];
const LABEL_CHAR_WIDTH = 7.7;
const LABEL_MAX_WIDTH = 150;
const LABEL_LINE_HEIGHT = 16;
const EPS = 0.5;

const refId = (ref) => (ref && typeof ref === 'object' ? ref.id : ref) || null;

/** Box of the name of a state */
export function labelBox(state, name) {
  const length = String(name || '').length;
  if (!length) {
    return null;
  }
  const width = Math.min(LABEL_MAX_WIDTH, length * LABEL_CHAR_WIDTH);
  const lines = Math.min(3, Math.ceil((length * 7.2) / LABEL_MAX_WIDTH));
  const height = lines * LABEL_LINE_HEIGHT;
  return { x: state.x - width, y: state.y - height - 2, width, height };
}

function segmentsOf(points) {
  const result = [];
  for (let i = 0; i < points.length - 1; i++) {
    result.push([points[i], points[i + 1]]);
  }
  return result;
}

function inside(box, point, shrink) {
  return point.x > box.x + shrink && point.x < box.x + box.width - shrink
    && point.y > box.y + shrink && point.y < box.y + box.height - shrink;
}

/** Does the segment pass through the inside of the box (shrunk by `shrink`)? */
function segmentHitsBox([a, b], box, shrink = 2) {
  const inner = { x: box.x + shrink, y: box.y + shrink, width: box.width - 2 * shrink, height: box.height - 2 * shrink };
  if (inner.width <= 0 || inner.height <= 0) {
    return false;
  }
  // Liang Barsky clipping
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks = [[-dx, a.x - inner.x], [dx, inner.x + inner.width - a.x], [-dy, a.y - inner.y], [dy, inner.y + inner.height - a.y]];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) {
        return false;
      }
    } else {
      const r = q / p;
      if (p < 0) {
        t0 = Math.max(t0, r);
      } else {
        t1 = Math.min(t1, r);
      }
      if (t0 > t1) {
        return false;
      }
    }
  }
  return t1 - t0 > 1e-6;
}

function orientation(a, b, c) {
  const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(value) < 1e-6 ? 0 : Math.sign(value);
}

/** Proper crossing of two segments (not touching at an end, not collinear) */
function crosses([a, b], [c, d]) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** Length two collinear axis parallel segments share */
function sharedLength([a, b], [c, d]) {
  const horizontal = (s, t) => Math.abs(s.y - t.y) < EPS;
  const vertical = (s, t) => Math.abs(s.x - t.x) < EPS;
  if (horizontal(a, b) && horizontal(c, d) && Math.abs(a.y - c.y) < EPS) {
    const lo = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    const hi = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
    return Math.max(0, hi - lo);
  }
  if (vertical(a, b) && vertical(c, d) && Math.abs(a.x - c.x) < EPS) {
    const lo = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
    const hi = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
    return Math.max(0, hi - lo);
  }
  return 0;
}

function boxesOverlap(a, b, margin = 0) {
  return a.x < b.x + b.width - margin && b.x < a.x + a.width - margin
    && a.y < b.y + b.height - margin && b.y < a.y + a.height - margin;
}

/**
 * Metrics of one process entry of the JSON format. `boundary` (optional):
 * ids of the inputs and outputs of the operator this process decomposes,
 * which the model check (B6) wants on the upper or lower border.
 * @return {{ shapeOverlaps, labelOverlaps, linesThroughShapes, crossings,
 *   ambiguous, labelHits, bends, detour, offBorder, width, height, problems: string[] }}
 */
export function measureProcess(entry, boundary = null) {
  const data = new Map((entry.elementDataInformation || []).map((item) => [item.id, item]));
  const visual = new Map((entry.elementVisualInformation || []).map((item) => [item.id, item]));
  const problems = [];

  const shapes = [];
  let systemLimit = null;
  visual.forEach((v, id) => {
    if (v.waypoints) {
      return;
    }
    const item = data.get(id);
    if (!item) {
      return;
    }
    if (item.$type === 'fpb:SystemLimit') {
      systemLimit = v;
      return;
    }
    shapes.push({ id, item, box: { x: v.x, y: v.y, width: v.width, height: v.height } });
  });
  const labels = shapes.filter((s) => STATE_TYPES.includes(s.item.$type))
    .map((s) => ({ id: s.id, box: labelBox(s.box, s.item.name) }))
    .filter((l) => l.box);

  const connections = [];
  visual.forEach((v, id) => {
    const item = data.get(id);
    if (!v.waypoints || !item || ![...FLOW_TYPES, 'fpb:Usage'].includes(item.$type)) {
      return;
    }
    const ends = [refId(item.sourceRef), refId(item.targetRef)];
    const points = v.waypoints;
    const length = segmentsOf(points).reduce((sum, [a, b]) => sum + Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 0);
    const first = points[0];
    const last = points[points.length - 1];
    const detour = length - (Math.abs(first.x - last.x) + Math.abs(first.y - last.y));
    connections.push({ id, item, ends, segments: segmentsOf(points), bends: Math.max(0, points.length - 2), detour });
  });

  let shapeOverlaps = 0;
  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      if (boxesOverlap(shapes[i].box, shapes[j].box)) {
        shapeOverlaps++;
        problems.push(`overlap ${shapes[i].item.name} / ${shapes[j].item.name}`);
      }
    }
  }

  let labelOverlaps = 0;
  labels.forEach((label) => {
    shapes.forEach((shape) => {
      if (shape.id !== label.id && boxesOverlap(label.box, shape.box, 1)) {
        labelOverlaps++;
        problems.push(`name of ${data.get(label.id).name} on ${shape.item.name}`);
      }
    });
  });
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      if (boxesOverlap(labels[i].box, labels[j].box, 1)) {
        labelOverlaps++;
        problems.push(`names of ${data.get(labels[i].id).name} / ${data.get(labels[j].id).name}`);
      }
    }
  }

  let linesThroughShapes = 0;
  connections.forEach((connection) => {
    shapes.forEach((shape) => {
      if (connection.ends.includes(shape.id)) {
        return;
      }
      if (connection.segments.some((segment) => segmentHitsBox(segment, shape.box))) {
        linesThroughShapes++;
        problems.push(`line ${connection.item.$type} through ${shape.item.name}`);
      }
    });
  });

  let labelHits = 0;
  connections.forEach((connection) => {
    labels.forEach((label) => {
      if (connection.segments.some((segment) => segmentHitsBox(segment, label.box, 1))) {
        labelHits++;
        problems.push(`name of ${data.get(label.id).name} crossed by a line`);
      }
    });
  });

  // Lines that share an end may meet (a fork, a join, one resource for
  // several operators); lines without a common end must not run on top of
  // each other, and every crossing counts. Two lines that only meet where one
  // arrives and the other leaves must not share a piece either (`opposed`),
  // nor may a usage line run on a flow.
  // Lines on top of each other (the usages of one resource share their
  // channel) cross another line once on the screen: count crossing points.
  const points = new Set();
  const usagePoints = new Set();
  const pointOf = ([p, q], [r, t]) => {
    const d = (q.x - p.x) * (t.y - r.y) - (q.y - p.y) * (t.x - r.x);
    const u = ((r.x - p.x) * (t.y - r.y) - (r.y - p.y) * (t.x - r.x)) / d;
    return Math.round(p.x + u * (q.x - p.x)) + ',' + Math.round(p.y + u * (q.y - p.y));
  };
  let ambiguous = 0;
  let opposed = 0;
  for (let i = 0; i < connections.length; i++) {
    for (let j = i + 1; j < connections.length; j++) {
      const a = connections[i];
      const b = connections[j];
      const related = a.ends.some((end) => b.ends.includes(end));
      const sameSource = a.ends[0] === b.ends[0];
      const sameTarget = a.ends[1] === b.ends[1];
      const usageAndFlow = (a.item.$type === 'fpb:Usage') !== (b.item.$type === 'fpb:Usage');
      a.segments.forEach((s) => b.segments.forEach((t) => {
        if (crosses(s, t)) {
          const at = pointOf(s, t);
          if (!points.has(at)) {
            const label = (c) => c.item.$type.slice(4) + ' ' + c.ends.map((id) => (data.get(id) || {}).name).join('>');
            problems.push(`cross ${label(a)} x ${label(b)}`);
          }
          points.add(at);
          if (a.item.$type === 'fpb:Usage' || b.item.$type === 'fpb:Usage') {
            usagePoints.add(at);
          }
        }
        const shared = sharedLength(s, t);
        if (shared > 2 && (!related || usageAndFlow)) {
          ambiguous++;
          problems.push(`shared line ${a.item.$type} / ${b.item.$type}`);
        } else if (shared > 2 && related && !sameSource && !sameTarget) {
          opposed++;
          problems.push(`opposed lines ${a.item.$type} / ${b.item.$type}`);
        }
      }));
    }
  }

  // Pieces of line neither level nor upright (alternative flows of one step
  // are drawn straight on purpose and do not count)
  const diagonals = connections.filter((c) => c.item.$type !== 'fpb:AlternativeFlow').reduce((sum, c) => sum + c.segments
    .filter(([p, q]) => Math.abs(p.x - q.x) > EPS && Math.abs(p.y - q.y) > EPS).length, 0);
  const crossings = points.size;
  const usageCrossings = usagePoints.size;
  const bends = connections.reduce((sum, c) => sum + c.bends, 0);
  const detour = Math.round(connections.reduce((sum, c) => sum + c.detour, 0));

  // B6: in a decomposition, the inputs and outputs of the parent operator
  let offBorder = 0;
  if (systemLimit && boundary) {
    const top = systemLimit.y;
    const bottom = systemLimit.y + systemLimit.height;
    shapes.filter((s) => boundary.has(s.id)).forEach((s) => {
      const cy = s.box.y + s.box.height / 2;
      if (Math.abs(cy - top) > 30 && Math.abs(cy - bottom) > 30) {
        offBorder++;
        problems.push(`boundary state ${s.item.name} off the upper and lower border`);
      }
    });
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (box) => {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  };
  shapes.forEach((s) => extend(s.box));
  if (systemLimit) {
    extend(systemLimit);
  }

  return {
    shapeOverlaps,
    labelOverlaps,
    linesThroughShapes,
    crossings,
    usageCrossings,
    ambiguous,
    opposed,
    labelHits,
    bends,
    diagonals,
    detour,
    offBorder,
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    problems
  };
}

/** Metrics of every process of a model, keyed by process id */
export function measureModel(model) {
  const entries = model.filter((entry) => entry && entry.process);
  // inputs and outputs of every operator, over all processes
  const ends = new Map();
  entries.forEach((entry) => (entry.elementDataInformation || [])
    .filter((item) => FLOW_TYPES.includes(item.$type))
    .forEach((flow) => {
      [refId(flow.sourceRef), refId(flow.targetRef)].forEach((id, i, both) => {
        if (!ends.has(id)) {
          ends.set(id, new Set());
        }
        ends.get(id).add(both[1 - i]);
      });
    }));
  return entries.map((entry) => {
    const operator = refId(entry.process.isDecomposedProcessOperator);
    const boundary = operator ? (ends.get(operator) || new Set()) : null;
    return { process: entry.process.id, ...measureProcess(entry, boundary) };
  });
}

/** Centers of the shapes of a model by id, without the SystemLimit (for comparing two layouts) */
export function centers(model) {
  const result = new Map();
  model.filter((entry) => entry && entry.process).forEach((entry) => {
    (entry.elementVisualInformation || []).forEach((v) => {
      if (!v.waypoints && typeof v.x === 'number' && v.type !== 'fpb:SystemLimit') {
        result.set(entry.process.id + '|' + v.id, { x: v.x + v.width / 2, y: v.y + v.height / 2 });
      }
    });
  });
  return result;
}

/**
 * Share of element pairs whose left/right and above/below relation is the
 * same in both layouts (1 = the arrangement is kept). Pairs closer than
 * `tolerance` on an axis count as level on that axis in the first layout;
 * pairs lined up in the second count as kept.
 */
export function arrangementKept(before, after, tolerance = 40) {
  const a = centers(before);
  const b = centers(after);
  const ids = [...a.keys()].filter((id) => b.has(id));
  let same = 0;
  let total = 0;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (ids[i].split('|')[0] !== ids[j].split('|')[0]) {
        continue;
      }
      ['x', 'y'].forEach((axis) => {
        const d1 = a.get(ids[i])[axis] - a.get(ids[j])[axis];
        if (Math.abs(d1) < tolerance) {
          return;
        }
        const d2 = b.get(ids[i])[axis] - b.get(ids[j])[axis];
        total++;
        // lined up counts as kept: tidying lines things up
        if (Math.abs(d2) < 1 || Math.sign(d1) === Math.sign(d2)) {
          same++;
        }
      });
    }
  }
  return total ? same / total : 1;
}
