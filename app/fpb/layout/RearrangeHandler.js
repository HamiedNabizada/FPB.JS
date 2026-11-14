/**
 * Command 'fpb.rearrange' (feature 010a): puts the shapes and lines of the
 * layer on the canvas where the layouter put them. It sets bounds and
 * waypoints directly, as the importer does; moving them through modeling
 * would let the layer consistency updaters act on every single move (010:
 * the layout works on the JSON, not with moveShape). The name of a state is a
 * label of its own and moves with it. One command, so one undo brings the
 * whole drawing back.
 *
 * Context: { shapes: [{ element, bounds }], connections: [{ element, waypoints }] }
 */
export default function RearrangeHandler() {}

RearrangeHandler.prototype.execute = function (context) {
  const changed = [];
  context.oldShapes = context.shapes.map(({ element, bounds }) => {
    const old = { x: element.x, y: element.y, width: element.width, height: element.height };
    moveLabels(element, bounds.x - element.x, bounds.y - element.y, changed);
    Object.assign(element, bounds);
    changed.push(element);
    return { element, old };
  });
  context.oldConnections = context.connections.map(({ element, waypoints }) => {
    const old = element.waypoints;
    element.waypoints = waypoints;
    changed.push(element);
    return { element, old };
  });
  return changed;
};

RearrangeHandler.prototype.revert = function (context) {
  const changed = [];
  context.oldConnections.forEach(({ element, old }) => {
    element.waypoints = old;
    changed.push(element);
  });
  context.oldShapes.forEach(({ element, old }) => {
    moveLabels(element, old.x - element.x, old.y - element.y, changed);
    Object.assign(element, old);
    changed.push(element);
  });
  return changed;
};

function moveLabels(element, dx, dy, changed) {
  (element.labels || []).forEach((label) => {
    label.x += dx;
    label.y += dy;
    changed.push(label);
  });
}
