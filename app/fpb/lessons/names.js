import { markText } from '../i18n/markText';
import de from '../i18n/de';

/**
 * The names of the running example of the lessons (037): a workpiece is
 * drilled, deburred, inspected and assembled. Keys of the catalog, so that
 * start models and checks speak the language of the interface.
 */
export const NAMES = {
  RAW_PART: markText('Raw part'),
  DRILLING: markText('Drilling'),
  PART: markText('Part'),
  ELECTRICITY: markText('Electricity'),
  DRILLING_PROGRAM: markText('Drilling program'),
  DRILLING_MACHINE: markText('Drilling machine'),
  DRILLED_PART: markText('Drilled part'),
  DEBURRING: markText('Deburring'),
  CHIPS: markText('Chips'),
  INSPECTING: markText('Inspecting'),
  GOOD_PART: markText('Good part'),
  SCRAP: markText('Scrap'),
  MANUFACTURING: markText('Manufacturing')
};

const normal = (text) => String(text == null ? '' : text).trim().toLowerCase();

/**
 * Whether `actual` is the name `key` asks for: in the language of the
 * interface, in English or in German, without regard to case and to spaces
 * at the edges. Every language counts, so that a change of the language in
 * the middle of a lesson keeps its ticks.
 */
export function sameName(actual, key, translate) {
  const name = normal(actual);
  if (!name) {
    return false;
  }
  return [key, translate ? translate(key) : key, de[key]].some((candidate) => candidate && normal(candidate) === name);
}
