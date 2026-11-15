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
import { keyboardShortcuts, keyLabel } from './keyboardShortcuts';
import { NOTATION, NOTATION_FLOWS } from './notation';

const TABS = [
  { id: 'about', label: markText('About'), icon: faCircleInfo },
  { id: 'notation', label: markText('Notation'), icon: faShapes },
  { id: 'shortcuts', label: markText('Keyboard Shortcuts'), icon: faKeyboard },
  { id: 'help', label: markText('Help'), icon: faCircleQuestion }
];

function About(props) {
  const { translate } = props;
  return [
    <h3 key="h">FPB.js</h3>,
    <p key="p" class="fpb-info-muted">
      {translate('A JavaScript library for creating formalized process descriptions according to VDI/VDE 3682 standard.')}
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

function Help(props) {
  const { translate } = props;
  return [
    <h3 key="h">{translate('Report Issues')}</h3>,
    <p key="p">{translate('Found a bug or have a feature request? Please report it on our GitHub repository:')}</p>,
    <p key="a">
      <a href="https://github.com/hamiedNabizada/fpb.js/issues" target="_blank" rel="noopener noreferrer">
        {translate('GitHub Issues')}
      </a>
    </p>
  ];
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
  const { close, titleId, translate, initialTab, onTab } = props;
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
              {t.id === tab && <Panel translate={translate} idPrefix={id('panel', t.id)} />}
            </div>
          );
        })}
      </div>
    </DialogFrame>
  );
}
