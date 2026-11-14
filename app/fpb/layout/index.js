import Rearrange from './Rearrange';
import RearrangeHandler from './RearrangeHandler';

function registerRearrange(commandStack) {
  commandStack.registerHandler('fpb.rearrange', RearrangeHandler);
}
registerRearrange.$inject = ['commandStack'];

/** Arranging the layer on the canvas (feature 010a): service fpbRearrange, command fpb.rearrange */
export default {
  __init__: [registerRearrange, 'fpbRearrange'],
  fpbRearrange: ['type', Rearrange]
};
