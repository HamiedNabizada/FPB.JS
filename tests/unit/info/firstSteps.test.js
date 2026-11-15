import { describe, it, expect } from 'vitest';

import { FIRST_STEPS, CHECK_STEP, SAVE_STEP, EXPORT_STEP, lastStep, emphasis } from '../../../app/fpb/info/firstSteps.js';
import de from '../../../app/fpb/i18n/de.js';

/**
 * The first steps in Help (033): six sentences in the words of the screen,
 * the words to find there marked **bold** in English and German alike.
 */

const marks = (text) => (text.match(/\*\*/g) || []).length;

describe('FIRST_STEPS', () => {

  it('are five steps and a last one from what the host offers', () => {
    expect(FIRST_STEPS).toHaveLength(5);
    FIRST_STEPS.concat(CHECK_STEP, SAVE_STEP, EXPORT_STEP).forEach((step) => expect(step).toMatch(/^[A-Z{*].*\.$/));
  });

  it('mark the same number of words in German', () => {
    FIRST_STEPS.concat(CHECK_STEP, SAVE_STEP, EXPORT_STEP).forEach((step) => {
      expect(de[step], step).toBeTruthy();
      expect(marks(de[step]), step).toBe(marks(step));
      expect(marks(step) % 2, step).toBe(0);
    });
  });

  it('name the key to save by a placeholder', () => {
    expect(SAVE_STEP).toContain('{key}+S');
    expect(de[SAVE_STEP]).toContain('{key}+S');
  });
});

describe('lastStep', () => {

  it('names the model check and saving where the host offers them', () => {
    expect(lastStep({ check: true, save: true })).toEqual([CHECK_STEP, SAVE_STEP]);
  });

  it('names only the export where the host saves and checks itself (the plugin)', () => {
    expect(lastStep({ check: false, save: false })).toEqual([EXPORT_STEP]);
    expect(EXPORT_STEP).not.toMatch(/model check|\{key\}/);
  });

  it('leaves out what is missing one by one', () => {
    expect(lastStep({ check: true, save: false })).toEqual([CHECK_STEP, EXPORT_STEP]);
    expect(lastStep({ check: false, save: true })).toEqual([SAVE_STEP]);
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
