/** @jsx h */
import { markText } from '../i18n/markText';
import { h } from '@bpmn-io/properties-panel/preact';
import { useEffect, useRef, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { faCircleInfo } from '@fortawesome/free-solid-svg-icons/faCircleInfo';
import { faKeyboard } from '@fortawesome/free-solid-svg-icons/faKeyboard';
import { faCircleQuestion } from '@fortawesome/free-solid-svg-icons/faCircleQuestion';
import { faShapes } from '@fortawesome/free-solid-svg-icons/faShapes';

import DialogFrame from '../dialogs/DialogFrame';
import Icon from '../ui/Icon';
import { keyboardShortcuts, keyLabel, getCtrlKey } from './keyboardShortcuts';
import { NOTATION, NOTATION_FLOWS } from './notation';
import { FIRST_STEPS, lastStep, emphasis } from './firstSteps';
import { VERSION } from './version';

const TABS = [
  { id: 'about', label: markText('About'), icon: faCircleInfo },
  { id: 'notation', label: markText('Notation'), icon: faShapes },
  { id: 'shortcuts', label: markText('Keyboard Shortcuts'), icon: faKeyboard },
  { id: 'help', label: markText('Help'), icon: faCircleQuestion }
];

const REPOSITORY = 'https://github.com/HamiedNabizada/FPB.JS';

/** A link that opens in a new tab of the browser */
function OutLink(props) {
  return <a href={props.href} target="_blank" rel="noopener noreferrer">{props.children}</a>;
}

/** Version, origin, licence and how to cite (033); names and the title of the paper stay as they are */
function About(props) {
  const { translate } = props;
  return [
    <h3 key="h">{`FPB.js ${VERSION}`}</h3>,
    <p key="p" class="fpb-info-muted">{translate('A tool for formalized process descriptions according to VDI/VDE 3682.')}</p>,
    <p key="a">Hamied Nabizada, Helmut-Schmidt-Universität Hamburg</p>,
    <p key="l" class="fpb-info-links">
      <OutLink href={`${REPOSITORY}/blob/master/LICENSE`}>{translate('MIT licence')}</OutLink>
      <span aria-hidden="true"> · </span>
      <OutLink href={REPOSITORY}>{translate('Source code on GitHub')}</OutLink>
    </p>,
    <h4 key="c">{translate('How to cite')}</h4>,
    <p key="q" class="fpb-info-citation">
      {'Nabizada, H.; Köcher, A.; Hildebrandt, C.; Fay, A. (2020). '}
      {'Offenes, webbasiertes Werkzeug zur Informationsmodellierung mit formalisierter Prozessbeschreibung. '}
      {'In Automation 2020 ('}
      <span class="fpb-info-nowrap">{translate('pp. 443-454')}</span>
      {'). VDI Verlag.'}
    </p>
  ];
}

/** The symbol of an element: the icon of the palette, or a line for the connections */
function NotationSymbol(props) {
  const { symbol } = props;
  if (symbol === 'arrow' || symbol === 'double-arrow') {
    const both = symbol === 'double-arrow';
    return (
      <span class="fpb-notation-symbol fpb-notation-line" aria-hidden="true">
        <svg viewBox="0 0 46 46" width="32" height="32">
          <line
            x1={both ? 11 : 4}
            y1="23"
            x2="35"
            y2="23"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-dasharray={both ? '4 3' : undefined}
          />
          <path d="M34 17 L43 23 L34 29 Z" fill="currentColor" />
          {both && <path d="M12 17 L3 23 L12 29 Z" fill="currentColor" />}
        </svg>
      </span>
    );
  }
  return <span class={'fpb-notation-symbol ' + symbol} aria-hidden="true" />;
}

/** The notation of VDI 3682 Blatt 1 (016e V14) */
function Notation(props) {
  const { translate } = props;
  return [
    <h3 key="h">{translate('Symbols of VDI 3682')}</h3>,
    <dl key="l" class="fpb-notation">
      {NOTATION.map((entry) => (
        <div key={entry.id} class="fpb-notation-entry" data-id={entry.id}>
          <dt>
            <NotationSymbol symbol={entry.symbol} />
            <span class="fpb-notation-name">{translate(entry.name)}</span>
          </dt>
          <dd>{translate(entry.text)}</dd>
        </div>
      ))}
    </dl>,
    <p key="f" class="fpb-notation-flows">{translate(NOTATION_FLOWS)}</p>,
    <p key="s" class="fpb-info-muted fpb-notation-source">{translate('Source: VDI/VDE 3682 Part 1 (2015), section 4.')}</p>
  ];
}

/**
 * The heads of the columns: drawn above the first group only, the other
 * groups keep them for screen readers (033)
 */
function ShortcutHead(props) {
  const { translate, drawn } = props;
  const head = (text) => (drawn
    ? <th scope="col">{text}</th>
    : <th scope="col" class="fpb-info-quiet"><span class="fpb-info-visually-hidden">{text}</span></th>);
  return (
    <thead>
      <tr>
        {head(translate('Key Combination'))}
        {head(translate('Description'))}
      </tr>
    </thead>
  );
}

function Shortcuts(props) {
  const { translate, idPrefix } = props;
  return [
    <h3 key="h">{translate('Available Keyboard Shortcuts')}</h3>,
    ...keyboardShortcuts.map((section, index) => (
      <section key={section.category} class="fpb-info-section">
        <h4 id={`${idPrefix}-group-${index}`}>{translate(section.category)}</h4>
        <table class="fpb-info-shortcuts" aria-labelledby={`${idPrefix}-group-${index}`}>
          <ShortcutHead translate={translate} drawn={index === 0} />
          <tbody>
            {section.items.map((item, index) => (
              <tr key={index}>
                <td>{item.keys.map((key) => <kbd key={key}>{keyLabel(key, translate)}</kbd>)}</td>
                <td>{translate(item.description)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    ))
  ];
}

/** The first steps from an empty canvas to a model (033), then the notation and where to report an issue */
function Help(props) {
  const { translate, select, offers, lessons, close } = props;
  const key = keyLabel(getCtrlKey(), translate);
  const steps = FIRST_STEPS.map((step) => translate(step, { key }))
    .concat(lastStep(offers).map((part) => translate(part, { key })).join(' '));
  return [
    <h3 key="h">{translate('First steps')}</h3>,
    <ol key="s" class="fpb-info-steps">
      {steps.map((step, number) => (
        <li key={number}>
          {emphasis(step).map((part, at) => (
            typeof part === 'string' ? part : <strong key={at}>{part.strong}</strong>
          ))}
        </li>
      ))}
    </ol>,
    lessons && <Lessons key="lessons" translate={translate} lessons={lessons} close={close} />,
    <p key="l" class="fpb-info-links">
      <button type="button" class="fpb-info-link-button" onClick={() => select('notation', true)}>
        {translate('Symbols of VDI 3682')}
      </button>
      <span aria-hidden="true"> · </span>
      <OutLink href={`${REPOSITORY}/issues`}>{translate('Report an issue')}</OutLink>
    </p>
  ];
}

/**
 * The lessons on VDI 3682 (037) under the first steps: a click closes the
 * dialog and starts one; a lesson with its card closed can be continued.
 */
function Lessons(props) {
  const { translate, lessons, close } = props;
  const go = (action) => {
    close();
    action();
  };
  return (
    <section class="fpb-info-lessons-section">
      <h3>{translate('Lessons')}</h3>
      <ol class="fpb-info-lessons">
        {lessons.list.map((lesson) => (
          <li key={lesson.id}>
            <button type="button" class="fpb-info-lesson" onClick={() => go(() => lessons.onStart(lesson.index))}>
              <span class="fpb-info-lesson-mark" aria-hidden="true">{lesson.done ? '✓' : String(lesson.index + 1)}</span>
              <span class="fpb-info-lesson-title">{translate(lesson.key)}</span>
              {lesson.done && <span class="fpb-info-hidden">{', ' + translate('done')}</span>}
            </button>
            {lessons.active === lesson.index && !lessons.open && (
              <button type="button" class="fpb-info-link-button fpb-info-lesson-resume" onClick={() => go(lessons.onResume)}>
                {translate('Continue')}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const PANELS = { about: About, notation: Notation, shortcuts: Shortcuts, help: Help };

// below this width the tabs stand side by side (Info.css)
const NARROW = '(max-width: 640px)';

/** Is the screen narrow, so the tabs stand side by side? */
function useNarrow() {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW) : null;
  const [narrow, setNarrow] = useState(!!(query && query.matches));
  useEffect(() => {
    if (!query || !query.addEventListener) {
      return undefined;
    }
    const changed = () => setNarrow(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);
  return narrow;
}

/**
 * About, notation, keyboard shortcuts and help (016e V6, V14): tabs on the left after the
 * WAI-ARIA tabs pattern, the arrow keys move between them and select.
 */
export default function InfoDialog(props) {
  const { close, titleId, translate, initialTab, onTab, offers = { check: true, save: true }, lessons = null } = props;
  const [tab, setTab] = useState(initialTab);
  const narrow = useNarrow();
  const tabRefs = useRef({});
  const id = (kind, tabId) => `${titleId}-${kind}-${tabId}`;

  const select = (tabId, focus) => {
    setTab(tabId);
    onTab(tabId);
    if (focus && tabRefs.current[tabId]) {
      tabRefs.current[tabId].focus();
    }
  };

  // the tabs stand side by side on a narrow screen (Info.css): all four
  // arrows move, and the list says how it lies (016g D5)
  const onKeyDown = (event) => {
    const index = TABS.findIndex((t) => t.id === tab);
    const next = {
      ArrowDown: (index + 1) % TABS.length,
      ArrowRight: (index + 1) % TABS.length,
      ArrowUp: (index - 1 + TABS.length) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1
    }[event.key];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    select(TABS[next].id, true);
  };

  return (
    <DialogFrame title={translate('FPB.js Information')} titleId={titleId} onClose={() => close()} closeLabel={translate('Close information')}>
      <div class="fpb-info">
        <div class="fpb-info-tabs" role="tablist" aria-orientation={narrow ? 'horizontal' : 'vertical'} onKeyDown={onKeyDown}>
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(node) => {
                tabRefs.current[t.id] = node;
              }}
              type="button"
              role="tab"
              id={id('tab', t.id)}
              class={t.id === tab ? 'fpb-info-tab is-selected' : 'fpb-info-tab'}
              aria-selected={t.id === tab ? 'true' : 'false'}
              aria-controls={id('panel', t.id)}
              tabIndex={t.id === tab ? 0 : -1}
              onClick={() => select(t.id, false)}
            >
              <Icon icon={t.icon} />
              {translate(t.label)}
            </button>
          ))}
        </div>
        {TABS.map((t) => {
          const Panel = PANELS[t.id];
          return (
            <div
              key={t.id}
              role="tabpanel"
              id={id('panel', t.id)}
              class="fpb-info-panel"
              aria-labelledby={id('tab', t.id)}
              tabIndex={0}
              hidden={t.id !== tab}
            >
              {t.id === tab && <Panel translate={translate} idPrefix={id('panel', t.id)} select={select} offers={offers} lessons={lessons} close={close} />}
            </div>
          );
        })}
      </div>
    </DialogFrame>
  );
}
