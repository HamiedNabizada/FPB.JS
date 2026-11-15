import { markText } from '../i18n/markText';

/**
 * The first steps in Help (033): from an empty canvas to a model, in the
 * words of the screen. Words to find there stand in **bold**; the German
 * catalog marks the same words. {key} is the key of the platform for Ctrl.
 * The sentences were checked against the app (tests/e2e/info.spec.js, "the
 * first steps name what the screen shows"). The sixth step names only what
 * the host offers (lastStep).
 */
export const FIRST_STEPS = [
  markText('Place a **system limit** on the canvas. It is the first tool on the left.'),
  markText('Place products, energies, information and process operators inside it, from top to bottom in the order of the process. States on its border are the inputs and outputs of the process.'),
  markText('Click an element, choose a connection in the menu next to it and then click the target below. Technical resources stand outside and are attached to the operator by a **usage**.'),
  markText('For parallel or alternative paths choose the parallel or alternative connection in the same menu. **Change type** on the flow switches between the two later.'),
  markText('Click a process operator and choose **Decompose**. The new layer shows what happens inside it. Switch between layers under **Layers**.')
];

/** The sixth step, sentence by sentence: the check with its list, saving with files, else only the export */
export const CHECK_STEP = markText('The **model check** shows where the model departs from VDI 3682.');
export const SAVE_STEP = markText('{key}+S saves, **Export** puts it out as an image, as a PDF or as a file for other tools.');
export const EXPORT_STEP = markText('**Export** puts the model out as an image, as a PDF or as a file for other tools.');

/**
 * The sentences of the sixth step for what the host offers: a host like the
 * plugin of the AML Editor opens and saves itself (`files: false`) and lists
 * the findings itself (`validation: { list: false }`).
 *
 * @param {{ check: boolean, save: boolean }} offers
 * @return {string[]} keys to translate
 */
export function lastStep(offers) {
  return [offers.check && CHECK_STEP, offers.save ? SAVE_STEP : EXPORT_STEP].filter(Boolean);
}

/**
 * A text split at its words in **bold**: plain parts as strings, bold ones
 * as { strong }. A mark without its closing pair stays text.
 *
 * @param {string} text
 * @return {Array<string|{ strong: string }>}
 */
export function emphasis(text) {
  const parts = [];
  let rest = text;
  for (;;) {
    const open = rest.indexOf('**');
    const close = open < 0 ? -1 : rest.indexOf('**', open + 2);
    if (close < 0) {
      break;
    }
    if (open > 0) {
      parts.push(rest.slice(0, open));
    }
    parts.push({ strong: rest.slice(open + 2, close) });
    rest = rest.slice(close + 2);
  }
  if (rest) {
    parts.push(rest);
  }
  return parts;
}
