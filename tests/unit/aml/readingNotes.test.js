// tests/unit/aml/readingNotes.test.js
import { describe, it, expect } from 'vitest';

import { readingNotes } from '../../../app/fpb/aml/readingNotes.js';

/**
 * The mapper says in English what it changed while reading an AML file; the
 * import report shows it (B26). The two cases of B26 get a sentence of their
 * own, every other note a general one with the mapper's words as details.
 */
const translate = (text, values = {}) => text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));

describe('readingNotes', () => {

  it('says that a layer with two system limits keeps the first', () => {
    const warning = "Process 'Mischen' has 2 system limits; FPB.js keeps the first ('Mischen') and leaves out the others.";
    expect(readingNotes([warning], translate)).toEqual([{
      message: 'The layer "Mischen" has 2 system limits. FPB.js keeps the first.',
      details: warning,
      hint: 'Exporting as AML writes only the first back into the file.'
    }]);
  });

  it('says that a layer without system limit got one', () => {
    const warning = "Process 'Wirkstoff dosieren' has no system limit; FPB.js adds one around its states and operators.";
    expect(readingNotes([warning], translate)).toEqual([{
      message: 'The layer "Wirkstoff dosieren" has no system limit. FPB.js put one around its states and operators.',
      details: warning,
      hint: 'Exporting as AML writes it into the file.'
    }]);
  });

  it('passes any other note on with the words of the mapper', () => {
    const warning = "InternalLink 'L_Quer' skipped: interface '{x}' not found.";
    expect(readingNotes([warning], translate)).toEqual([{
      message: 'Note from reading the AML file',
      details: warning,
      hint: null
    }]);
  });

  it('has nothing to say without warnings', () => {
    expect(readingNotes([], translate)).toEqual([]);
    expect(readingNotes(undefined, translate)).toEqual([]);
  });
});
