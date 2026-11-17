/**
 * How far a lesson is (037). In a lesson in `sequence` a step counts when it
 * and every step before it hold in the model; in a lesson in `any` order each
 * step counts for itself. A check that throws counts as not done.
 *
 * @return {{ done: boolean[], current: number, finished: boolean }}
 *   `current` is the first step not done (the number of steps when all are)
 */
export function progressOf(lesson, view, state) {
  const results = lesson.steps.map((step) => {
    try {
      return Boolean(step.done(view, state || {}));
    } catch (error) {
      return false;
    }
  });
  const done = lesson.order === 'any'
    ? results
    : results.map((result, index) => results.slice(0, index + 1).every(Boolean));
  const open = done.indexOf(false);
  const current = open === -1 ? done.length : open;
  return { done, current, finished: current === done.length };
}
