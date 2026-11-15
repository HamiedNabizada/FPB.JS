import { describe, it, expect } from 'vitest';

import { FIRST_STEPS, emphasis } from '../../../app/fpb/info/firstSteps.js';
import de from '../../../app/fpb/i18n/de.js';

/**
 * The first steps in Help (033): six sentences in the words of the screen,
 * the words to find there marked **bold** in English and German alike.
 */

const marks = (text) => (text.match(/\*\*/g) || []).length;

describe('FIRST_STEPS', () => {

  it('are six sentences', () => {
    expect(FIRST_STEPS).toHaveLength(6);
    FIRST_STEPS.forEach((step) => expect(step).toMatch(/^[A-Z{].*\.$/));
  });

  it('mark the same number of words in German', () => {
    FIRST_STEPS.forEach((step) => {
      expect(de[step], step).toBeTruthy();
      expect(marks(de[step]), step).toBe(marks(step));
      expect(marks(step) % 2, step).toBe(0);
    });
  });

  it('name the key to save by a placeholder', () => {
    expect(FIRST_STEPS[5]).toContain('{key}+S');
    expect(de[FIRST_STEPS[5]]).toContain('{key}+S');
  });
});

describe('emphasis', () => {

  it('splits a text at its bold words', () => {
    expect(emphasis('Place a **system limit**. It is first.')).toEqual(['Place a ', { strong: 'system limit' }, '. It is first.']);
  });

  it('leaves a text without marks as it is', () => {
    expect(emphasis('Plain text.')).toEqual(['Plain text.']);
  });

  it('keeps an unclosed mark as text', () => {
    expect(emphasis('A **b** and **c')).toEqual(['A ', { strong: 'b' }, ' and **c']);
  });
});
