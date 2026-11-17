import { is } from '../help/utils';
import { checkIfOnSystemBorder, getSystemLimit } from '../help/helpUtils';
import { checkModel } from '../validation/ModelChecker';
import { sameName } from './names';

/**
 * A view of the model for the checks of the lessons (037): the shapes of
 * every layer, read as the model check reads them (shapes of layers not on
 * the canvas come from elementsContainer).
 *
 * @param {Array} processShapes the process root shapes, entry point first
 * @param {Object} current the process root shape on the canvas
 * @param {Function} translate
 */
export function createView(processShapes, current, translate) {
  const shapes = (processShapes || []).filter(Boolean);
  let issues = null;

  function contents(process) {
    if (!process || !process.businessObject) {
      return [];
    }
    const top = (process.businessObject.elementsContainer || []).filter(Boolean);
    const limit = getSystemLimit(process);
    const inner = limit ? (limit.businessObject.elementsContainer || []).filter(Boolean) : [];
    return top.concat(inner);
  }

  function isFlow(connection) {
    return is(connection, 'fpb:Flow') && !is(connection, 'fpb:Usage');
  }

  return {
    top: shapes[0] || null,
    current: current || null,

    /** The element of `type` named `key` on the layer of `process` */
    find(type, key, process = shapes[0]) {
      return contents(process).find((element) => is(element, type)
        && sameName(element.businessObject.name, key, translate)) || null;
    },

    limitOf(process = shapes[0]) {
      return getSystemLimit(process);
    },

    /**
     * 'upper', 'bottom' (a state on a border), 'inside', 'outside', or null.
     * A state counts by its centre, as rule B1; an operator or a resource
     * only wholly inside or wholly outside, as B2 and B3: one that crosses
     * the border is 'across'.
     */
    place(element, process = shapes[0]) {
      const limit = getSystemLimit(process);
      if (!element || !limit) {
        return null;
      }
      if (!is(element, 'fpb:State')) {
        const left = element.x;
        const right = element.x + element.width;
        const top = element.y;
        const bottom = element.y + element.height;
        if (left >= limit.x && right <= limit.x + limit.width && top >= limit.y && bottom <= limit.y + limit.height) {
          return 'inside';
        }
        const apart = right <= limit.x || left >= limit.x + limit.width || bottom <= limit.y || top >= limit.y + limit.height;
        return apart ? 'outside' : 'across';
      }
      const cx = element.x + element.width / 2;
      const cy = element.y + element.height / 2;
      const within = cx >= limit.x && cx <= limit.x + limit.width;
      const border = within ? checkIfOnSystemBorder(limit, element) : '';
      if (border === 'onUpperBorder') {
        return 'upper';
      }
      if (border === 'onBottomBorder') {
        return 'bottom';
      }
      return within && cy >= limit.y && cy <= limit.y + limit.height ? 'inside' : 'outside';
    },

    /** A flow from `from` to `to`, of `type` if given; a usage is no flow */
    flow(from, to, type) {
      if (!from || !to) {
        return false;
      }
      return (from.outgoing || []).some((connection) => connection.target === to
        && isFlow(connection) && (!type || connection.type === type));
    },

    /** A usage between `a` and `b`, whichever way it points */
    usage(a, b) {
      if (!a || !b) {
        return false;
      }
      return (a.outgoing || []).concat(a.incoming || []).some((connection) => is(connection, 'fpb:Usage')
        && ((connection.source === a && connection.target === b) || (connection.source === b && connection.target === a)));
    },

    /** The process of the decomposition of `operator`, or null */
    childOf(operator) {
      const child = operator && operator.businessObject && operator.businessObject.decomposedView;
      return child && child.businessObject ? child : null;
    },

    /** The findings of the model check, worked out once */
    issues() {
      if (!issues) {
        issues = checkModel(shapes);
      }
      return issues;
    }
  };
}
