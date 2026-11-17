/** @jsx h */
import { h } from '@bpmn-io/properties-panel/preact';

/**
 * The card of a lesson (037): head with the lesson and the step, the
 * explanation and the steps; collapsed only the head and the current step.
 * `announcement` ({ key, args } or null) is the word for screen readers.
 */
export default function LessonCard(props) {
  const { translate, lesson, index, count, progress, collapsed, announcement, onToggle, onClose, onShow, onNext } = props;
  const number = String(index + 1);
  const kicker = progress.finished
    ? translate('Lesson {number} of {count} · done', { number, count: String(count) })
    : translate('Lesson {number} of {count} · Step {step} of {steps}', {
      number, count: String(count), step: String(progress.current + 1), steps: String(lesson.steps.length)
    });
  const current = lesson.steps[progress.current];
  const toggleLabel = collapsed ? translate('Show all steps') : translate('Show only the current step');
  const next = progress.finished && index + 1 < count && (
    <button type="button" class="fpb-button fpb-button--primary fpb-lesson-next" onClick={onNext}>
      {translate('Next lesson')}
    </button>
  );

  return (
    <div class={collapsed ? 'fpb-lesson-card is-collapsed' : 'fpb-lesson-card'}>
      <header class="fpb-lesson-head">
        <span class="fpb-lesson-kicker">{kicker}</span>
        <button type="button" class="fpb-lesson-toggle" aria-expanded={collapsed ? 'false' : 'true'}
          aria-label={toggleLabel} title={toggleLabel} onClick={onToggle}>
          <span aria-hidden="true">{collapsed ? '▴' : '▾'}</span>
        </button>
        <button type="button" class="fpb-lesson-close" aria-label={translate('Close the lesson')}
          title={translate('Close the lesson')} onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </header>
      {collapsed ? (
        <div class="fpb-lesson-brief">
          <p class="fpb-lesson-current">{current ? translate(current.text) : translate(lesson.title)}</p>
          {next}
        </div>
      ) : (
        <div class="fpb-lesson-body">
          <h2 class="fpb-lesson-title">{translate(lesson.title)}</h2>
          <p class="fpb-lesson-intro">{translate(lesson.intro)}</p>
          <ol class="fpb-lesson-steps">
            {lesson.steps.map((step, at) => {
              const done = progress.done[at];
              const now = at === progress.current;
              return (
                <li key={at} class={done ? 'is-done' : (now ? 'is-current' : 'is-later')}>
                  <span class="fpb-lesson-mark" aria-hidden="true">{done ? '✓' : String(at + 1)}</span>
                  <span class="fpb-lesson-text">
                    {translate(step.text)}
                    {now && <span class="fpb-lesson-hint">{translate(step.hint)}</span>}
                    {now && step.show && (
                      <button type="button" class="fpb-lesson-show" onClick={() => onShow(step.show)}>
                        {translate('Show the tool')}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          {progress.finished && <p class="fpb-lesson-outro">{translate(lesson.outro)}</p>}
          {next}
        </div>
      )}
      <p class="fpb-lesson-live" aria-live="polite">{announcement ? translate(announcement.key, announcement.args) : ''}</p>
    </div>
  );
}
