/**
 * Notes for the import report from what the mapper changed while reading an
 * AML file (its `warnings`, in English, the same words as the C# mapper).
 * A layer with two system limits keeps the first, a layer without one gets
 * one around its states and operators (B26): FPB.js cannot hold either, the
 * editor never lets them come about. Every other warning is passed on with
 * the mapper's words as details.
 *
 * @param {string[]} warnings
 * @param {Function} translate
 * @return {Array<{ message: string, details: string|null, hint: string|null }>}
 */
export function readingNotes(warnings, translate) {
  return (warnings || []).map((warning) => {
    let match = /^Process '(.*)' has (\d+) system limits; /.exec(warning);
    if (match) {
      return {
        message: translate('The layer "{process}" has {count} system limits. FPB.js keeps the first.', { process: match[1], count: match[2] }),
        details: warning,
        hint: translate('Exporting as AML writes only the first back into the file.')
      };
    }
    match = /^Process '(.*)' has no system limit; /.exec(warning);
    if (match) {
      return {
        message: translate('The layer "{process}" has no system limit. FPB.js put one around its states and operators.', { process: match[1] }),
        details: warning,
        hint: translate('Exporting as AML writes it into the file.')
      };
    }
    return { message: translate('Note from reading the AML file'), details: warning, hint: null };
  });
}
