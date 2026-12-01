// Type definitions for fpbjs
// VDI/VDE 3682 Process Description Library

// ---------------------------------------------------------------------------
// Element Types
// ---------------------------------------------------------------------------

/** All FPB element type identifiers */
export type FpbElementType =
  | 'fpb:Product'
  | 'fpb:Energy'
  | 'fpb:Information'
  | 'fpb:ProcessOperator'
  | 'fpb:TechnicalResource'
  | 'fpb:SystemLimit'
  | 'fpb:Process'
  | 'fpb:Project'
  | 'fpb:Flow'
  | 'fpb:AlternativeFlow'
  | 'fpb:ParallelFlow'
  | 'fpb:Usage';

/** State types (elements on/in SystemLimit) */
export type FpbStateType = 'fpb:Product' | 'fpb:Energy' | 'fpb:Information';

/** Connection types */
export type FpbConnectionType = 'fpb:Flow' | 'fpb:AlternativeFlow' | 'fpb:ParallelFlow' | 'fpb:Usage';

/** State status (ante = input, post = output) */
export type StateStatus = 'ante' | 'post';

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Business Objects (Moddle)
// ---------------------------------------------------------------------------

export interface Identification {
  uniqueIdent: string;
  longName?: string;
  shortName?: string;
  versionNumber?: string;
  revisionNumber?: string;
}

export interface FpbBusinessObject {
  $type: FpbElementType;
  id: string;
  name?: string;
  identification?: Identification;
  characteristics?: any[];
  /** Only on States */
  stateStatus?: StateStatus;
  /** Only on States - whether the state sits on a SystemLimit border */
  onSystemBorder?: boolean;
  /** Only on ProcessOperator - reference to child process Shape */
  decomposedView?: Shape;
  /** Only on child process - reference back to parent ProcessOperator BO */
  isDecomposedProcessOperator?: FpbBusinessObject;
  /** Only on child process - reference to parent process Shape */
  parent?: Shape;
  /** Connection references */
  incoming?: FpbBusinessObject[];
  outgoing?: FpbBusinessObject[];
  sourceRef?: FpbBusinessObject;
  targetRef?: FpbBusinessObject;
}

// ---------------------------------------------------------------------------
// diagram-js Core Types
// ---------------------------------------------------------------------------

/** Visual shape element on the canvas */
export interface Shape {
  id: string;
  type: FpbElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  parent?: Shape;
  children?: (Shape | Connection)[];
  businessObject: FpbBusinessObject;
}

/** Visual connection between shapes */
export interface Connection {
  id: string;
  type: FpbConnectionType;
  source: Shape;
  target: Shape;
  waypoints?: Point[];
  parent?: Shape;
  businessObject: FpbBusinessObject;
}

/** Any visual element (shape or connection) */
export type Element = Shape | Connection;

// ---------------------------------------------------------------------------
// Event Types
// ---------------------------------------------------------------------------

/** Events supported by the facade's on()/off() methods */
export interface FpbEventMap {
  /**
   * The command stack changed, also for a layer switch.
   * @deprecated since 2.1: use 'model.changed', which fires for edits only
   */
  'changed': Record<string, never>;
  /** An edit changed the model; not for layer switches, imports or New model (2.1) */
  'model.changed': Record<string, never>;
  /** The model got or lost changes that are in no file (2.1) */
  'model.dirtyChanged': { dirty: boolean };
  /** A shape or connection was added */
  'element.added': { element: Element };
  /** A shape or connection was removed */
  'element.removed': { element: Element };
  /** Element properties changed */
  'element.changed': { element: Element };
  /** Selection changed */
  'selection.changed': { newSelection: Element[]; oldSelection: Element[] };
  /** Process layer was switched */
  'process.switched': { selectedProcess: Shape };
  /** An import went through with warnings (skipped elements, automatic layout); `run` names the import (2.1) */
  'import.report': { warnings: ImportWarning[]; run?: number };
  /** An import is complete and the model is on the canvas; an import a newer one replaced first sends none (2.1) */
  'import.done': { run?: number };
  /** An import failed; the previous model stays */
  'import.error': { message: string; details?: string; errorType?: string; run?: number };
  /** The read-only mode was turned on or off */
  'readOnly.changed': { readOnly: boolean };
  /** The AML file kept for the AML export changed (import, export, New model) */
  'aml.sourceChanged': { source: AmlSource | null };
  /** A sheet opened or closed, or sheets began or ended (option sheets) */
  'sheets.changed': { active: boolean; current: string | null; body: HTMLElement | null };
  /** The message stack changed */
  'notifications.changed': { notes: Array<NotificationOptions & { id: string }> };
  /** The floating list of the model check opened or closed; its sheet says so with sheets.changed */
  'fpbValidation.panelChanged': { open: boolean };
  /** The model check ran: all findings and their counts */
  'fpbValidation.changed': { issues: ValidationIssue[]; counts: ValidationCounts };
  /** Light or dark changed; `mode` says who decides (setTheme, the user, the system) */
  'theme.changed': { theme: 'light' | 'dark'; mode: string };
  /** The language changed (setLanguage or the language button) */
  'i18n.changed': { language: 'en' | 'de' };
  /** New model: the canvas is empty */
  'model.new': Record<string, never>;
  /** The model was saved with this content (Save, an export of the whole model, markSaved) */
  'model.downloaded': { format: string | null; fileName?: string | null; baseline?: string };
}

/** Edits and unsaved changes (service fpbChanges, 2.1) */
export interface FpbChanges {
  /** True if the model has changes that are in no file */
  isDirty(): boolean;
  /**
   * The host saved the model; fires 'model.downloaded' with the content.
   * `saved`: the data of toJSON() that was saved, so edits made meanwhile stay unsaved.
   */
  markSaved(saved?: (ProjectData | ProcessData)[]): void;
}

/** The AML file kept since importAML, written back by toAML */
export interface AmlSource {
  text: string;
  fileName: string;
  /** The FPD InstanceHierarchy the model came from (its key, see AmlHierarchy.id); null for a file without FPD content */
  hierarchyId: string | null;
  hierarchyName: string | null;
}

/** An FPD process view (InstanceHierarchy) of an AML file */
export interface AmlHierarchy {
  /** The key of the view: its CAEX ID, or for a view without an ID its place among the FPD views, as '#1' */
  id: string;
  name: string;
}

/** One warning of an import report */
export interface ImportWarning {
  /** What happened, naming the affected element or process */
  message: string;
  /** Technical details, if any */
  details: string | null;
  /** What the user can do about it, if anything */
  hint: string | null;
}

/** What importJSON and importXML resolve with (2.1) */
export interface ImportResult {
  /** The import report; empty for a clean file */
  warnings: ImportWarning[];
  /** The model check right after the import, as getFindings() */
  findings: PlainFinding[];
}

/** What importAML resolves with */
export interface AmlImportResult {
  hierarchies: AmlHierarchy[];
  hierarchy: AmlHierarchy | null;
  /** Warnings of the AML mapper */
  warnings?: string[];
  /** The model check right after the import (2.1) */
  findings: PlainFinding[];
  /** The import report of FPB.js (2.1) */
  report: ImportWarning[];
}

/**
 * The error an import promise rejects with (2.1). `code`: INVALID_DATA_STRUCTURE,
 * MISSING_PROJECT_DEFINITION, MISSING_VISUAL_INFORMATION,
 * DEPENDENCY_RESOLUTION_FAILED, UNEXPECTED_ERROR; SUPERSEDED when a newer import
 * replaced the model first; NOT_STARTED when no importer took the import.
 */
export interface FpbImportError extends Error {
  name: 'FpbImportError';
  code: string;
  details: unknown;
}

/** All known facade event names */
export type FpbEventName = keyof FpbEventMap;

// ---------------------------------------------------------------------------
// Data Structures (Import/Export)
// ---------------------------------------------------------------------------

/** Visual information for a single element */
export interface ElementVisualInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible?: boolean;
  collapsed?: boolean;
  waypoints?: Point[];
}

/** Data information for a single element */
export interface ElementDataInfo {
  id: string;
  type: string;
  name?: string;
  stateStatus?: StateStatus;
  onSystemBorder?: boolean;
  identification?: Identification;
  [key: string]: any;
}

/** A single process entry in the project */
export interface ProcessEntry {
  process: Shape;
  elementDataInformation: ElementDataInfo[];
  elementVisualInformation: ElementVisualInfo[];
}

/** Project definition (fpb:Project business object, first entry in getProcesses()) */
export interface ProjectDefinition {
  $type: 'fpb:Project';
  name: string;
  targetNamespace: string;
  entryPoint: Shape;
  [key: string]: any;
}

/** Data importJSON reads: the array of a JSON file, as toJSON() returns it */
export interface FpbProjectData {
  [key: string]: any;
}

/** The project entry of a JSON file: references are ids */
export interface ProjectData {
  $type: 'fpb:Project';
  name: string;
  targetNamespace: string;
  /** Id of the process opened first */
  entryPoint: string;
  [key: string]: any;
}

/** A process entry of a JSON file: references are ids */
export interface ProcessData {
  process: { $type: 'fpb:Process'; id: string; [key: string]: any };
  elementDataInformation: ElementDataInfo[];
  elementVisualInformation?: ElementVisualInfo[];
}

// ---------------------------------------------------------------------------
// Export Options
// ---------------------------------------------------------------------------

/** Options for PNG export */
export interface PngExportOptions {
  /** Scale factor (default: 2 for retina quality) */
  scale?: number;
  /** Background fill color (default: '#ffffff') */
  backgroundColor?: string;
  /** Room around the drawing in pixels before scaling (default: 20) */
  margin?: number;
}

/** Options for PDF export */
export interface PdfExportOptions extends PngExportOptions {
  /** Page orientation (default: 'landscape') */
  orientation?: 'landscape' | 'portrait';
  /** Page format (default: 'a4') */
  format?: 'a4' | 'a3' | 'letter';
  /** Document/page title (default: 'FPB Diagram') */
  title?: string;
  /** If true, exports all process layers as separate pages (default: false) */
  allLayers?: boolean;
}

// ---------------------------------------------------------------------------
// diagram-js Services (for get() method)
// ---------------------------------------------------------------------------

export interface EventBus {
  on(event: string, priority: number, callback: Function, target?: any): void;
  on(event: string, callback: Function, target?: any): void;
  off(event: string, callback: Function): void;
  fire(event: string, data?: any): any;
}

export interface Canvas {
  addShape(shape: any, parent?: any): Shape;
  addConnection(connection: any, parent?: any): Connection;
  removeShape(shape: any): void;
  removeConnection(connection: any): void;
  getRootElement(): Shape;
  setRootElement(rootElement: any, override?: boolean): Shape;
  /** Without argument: the current zoom level */
  zoom(level?: number | 'fit-viewport'): number;
  scroll(delta: Point): void;
  viewbox(box?: any): any;
  getGraphics(element: Element, secondary?: boolean): SVGElement;
  resized(): void;
}

export interface Modeling {
  createShape(shape: any, position: Point, parent: Shape, hints?: any): Shape;
  removeShape(shape: Shape): void;
  moveShape(shape: Shape, delta: Point, newParent?: Shape, hints?: any): void;
  resizeShape(shape: Shape, newBounds: Bounds, minBounds?: Bounds, hints?: any): void;
  createConnection(source: Shape, target: Shape, attrs: any, parent?: Shape, hints?: any): Connection;
  removeConnection(connection: Connection): void;
  layoutConnection(connection: Connection, hints?: any): Connection;
  updateProperties(element: Element, properties: Record<string, any>): void;
  updateLabel(element: Element, newLabel: string, newBounds?: Bounds, hints?: any): void;
  connect(source: Shape, target: Shape, attrs?: any, hints?: any): Connection;
  /**
   * Expects the process root shape, not the ProcessEntry from getProcesses().
   * `hints.fpbTransient` marks a switch that only passes through a layer (as
   * the PDF export does) and therefore keeps the undo history.
   */
  switchProcess(process: Shape, hints?: { fpbTransient?: boolean;[key: string]: any }): void;
  decomposeProcessOperator(element: Shape): void;
  composeProcess(element: Shape): void;
}

export interface Selection {
  select(element?: Element | Element[], add?: boolean): void;
  deselect(element?: Element): void;
  get(): Element[];
  isSelected(element: Element): boolean;
}

export interface ElementRegistry {
  get(id: string): Element | undefined;
  getAll(): Element[];
  forEach(callback: (element: Element) => void): void;
  filter(callback: (element: Element) => boolean): Element[];
  find(callback: (element: Element) => boolean): Element | undefined;
}

export interface CommandStack {
  execute(command: string, context: any): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  clear(): void;
}

export interface ElementFactory {
  createShape(attrs: any): Shape;
  createConnection(attrs: any): Connection;
}

/** A finding of the model check, see the VDI 3682 rule catalog */
export interface ValidationIssue {
  /** Rule id of the catalog, e.g. 'B2' */
  rule: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  elementId?: string;
  /** Process (layer) the finding belongs to */
  process?: Shape;
}

/** A finding as plain data for hosts (getFindings, 016f E3) */
/**
 * An InternalLink of the host's AML file that deleting the element on the
 * layer removes (016f E4). The delete question names it as
 * "link (owner) to name".
 */
export interface AmlLink {
  /** Id of the layer (process) the element lies on; a process element has its own id */
  processId: string;
  elementId: string;
  /** Name of the element in the AML file */
  name: string;
  /** Name of the InternalLink */
  link: string;
  /** Name of the InternalElement that holds the link */
  owner: string;
}

export interface PlainFinding {
  /** Rule id of the catalog, e.g. 'B2' */
  rule: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  elementId: string | null;
  /** Id of the process (layer) the finding belongs to */
  processId: string | null;
}

export interface ValidationCounts {
  error: number;
  warning: number;
  info: number;
}

/** Model check against the VDI 3682 rule catalog */
export interface FpbValidation {
  run(): ValidationIssue[];
  getIssues(): ValidationIssue[];
  getCounts(): ValidationCounts;
  setShowMarkers(show: boolean): void;
  /** False with the option validation: { list: false } */
  hasList(): boolean;
  isPanelOpen(): boolean;
  openPanel(): void;
  closePanel(): void;
  togglePanel(): void;
}

/** Search across all layers (Ctrl+F) */
export interface FpbSearch {
  isOpen(): boolean;
  open(): void;
  close(): void;
}

/** A button in a message */
export interface NotificationAction {
  label: string;
  run(): void;
  ariaLabel?: string;
  primary?: boolean;
  /** Close the message after running */
  dismiss?: boolean;
}

/** One entry in the list of a message, such as a warning of an import */
export interface NotificationItem {
  message: string;
  hint?: string;
  details?: string;
  actions?: NotificationAction[];
}

export interface NotificationOptions {
  /** The same key replaces a message instead of stacking it */
  key?: string;
  type: 'error' | 'warning' | 'info' | 'success';
  title?: string;
  message?: string;
  items?: NotificationItem[];
  /** Shown under "Technical details" */
  details?: string;
  actions?: NotificationAction[];
  /** Milliseconds until it goes, 0 = stays; default 8000 for info and success without buttons, else 0 */
  timeout?: number;
  /** Runs when the user closes the message with its cross */
  onDismiss?(): void;
}

/** The message stack on the canvas (016e); texts are shown as text, never as HTML */
export interface FpbNotifications {
  /** Returns the id: the key if given */
  show(options: NotificationOptions): string;
  dismiss(id: string): void;
  /**
   * As the cross does: onDismiss of the message, then dismiss; with
   * `restoreFocus` the focus goes to the message now in its place, else to
   * the canvas (the cross used with the keyboard)
   */
  close(id: string, options?: { restoreFocus?: boolean }): void;
  clear(): void;
  list(): Array<NotificationOptions & { id: string }>;
}

export interface ConfirmOptions {
  title?: string;
  message?: string;
  details?: string;
  /** Text of the answer that goes ahead, named after the action (default 'Confirm') */
  confirmLabel?: string;
  /** The action destroys something: the answer is red */
  danger?: boolean;
  /** The action is not possible: only "OK", the result is false */
  blocked?: boolean;
}

/** Native dialogs of the modeler (016e) */
export interface FpbDialogs {
  /** Asks one question after the other; true for the named answer; the signal withdraws the question (false) */
  confirm(options: ConfirmOptions, control?: { signal?: AbortSignal }): Promise<boolean>;
  /**
   * Renders a component with the Preact inside FPB.js; `closed` resolves with
   * the value passed to close(). A host with its own Preact or another
   * framework uses mount(): hooks only work with the render of their copy.
   */
  open(component: any, props?: Record<string, any>, options?: { className?: string }): { close(result?: any): void; closed: Promise<any> };
  /** The caller draws into the dialog element and returns a function that clears it */
  mount(mount: (element: HTMLDialogElement, api: { close(result?: any): void; titleId: string; descriptionId: string }) => (() => void) | void, options?: { className?: string; role?: string; described?: boolean }): { close(result?: any): void; closed: Promise<any> };
}

/** The dialog "FPB.js Information" (016e) */
export interface FpbInfo {
  /** Without a tab the one chosen last */
  open(tab?: 'about' | 'notation' | 'shortcuts' | 'help'): { close(): void; closed: Promise<void> };
}

/** The overview of the kept AML file (only with the AML module, fpbjs/aml) */
export interface FpbAmlOverview {
  open(): { close(result?: unknown): void; closed: Promise<unknown> };
}

/** Open, save and export the model (016e D2) */
export interface FpbFiles {
  /** Shows the dialog "Open"; null in read-only mode */
  open(): { close(result?: any): void; closed: Promise<any> } | null;
  /**
   * Opens a file without the dialog, as one dropped on the canvas; errors go
   * to the message stack. With a handle, save() writes into that file;
   * not for XML and for pictures that carry the model (.png, .svg, .pdf,
   * since 2.2): save() then asks for a new JSON file. A model with unsaved
   * changes asks first, unless `options.ask` is false.
   */
  openFile(file: File, handle?: any, options?: { ask?: boolean }): Promise<boolean>;
  /** Shows the dialog "Export", also in read-only mode */
  export(): { close(result?: any): void; closed: Promise<any> };
  /**
   * Saves the whole model with layout: in Chrome and Edge into its file
   * (asks for the place the first time), else as a download. True when written.
   */
  save(): Promise<boolean>;
  /** Like save(), always asking for a new place */
  saveAs(): Promise<boolean>;
  /** Ctrl/Cmd+S on a container of the host as well; returns a function that removes it */
  bindKeys(element: HTMLElement): () => void;
}

/** The card on an empty canvas (016e D3) */
export interface FpbStart {
  /** Is the card on the canvas? */
  isShown(): boolean;
  /** The examples offered: from the option examples, AML ones only with the AML module */
  examples(): Array<{ title: string; description?: string; url: string }>;
  /** Loads an example and opens it as a file; a failed load goes to the message stack */
  openExample(example: { title: string; url: string }): Promise<boolean>;
}

/**
 * One sheet from the bottom on narrow touch screens (016f E2): properties,
 * layers and the model check. Only with the option `sheets`.
 */
export interface FpbSheets {
  /** A container is given and the media query matches */
  isActive(): boolean;
  /** 'properties' | 'layers' | 'check' or another name, null when none is open */
  current(): string | null;
  /** Opens a sheet; an open other one closes first. Does nothing while not active */
  open(name: string, options?: { title?: string }): void;
  close(): void;
  toggle(name: string, options?: { title?: string }): void;
  /** The body of the open sheet, where its part shows itself */
  body(): HTMLElement | null;
}

/** Append an element to an existing one, connected and placed */
export interface FpbAppend {
  getOptions(element: Element): Array<{ type: string; label: string }>;
  canAppend(element: Element): boolean;
  append(source: Shape, type: string): Shape;
}

/** Modeling without a mouse (039) */
export interface KeyboardModeling {
  /** Places an element of `type` at a free place in sight, selects it and opens its name; null when there is none */
  place(type: string): Shape | null;
  /** Selects the next (1) or previous (-1) element of the layer from the top left */
  selectNext(direction: 1 | -1): Shape | null;
  /** Opens the append menu of the selected element; false when nothing is selected or can be appended */
  openAppend(): boolean;
  /** Opens the list of elements the selected one may be connected with; false when nothing is selected */
  openConnect(): boolean;
  /** Opens the name of the selected element */
  rename(): boolean;
}

/** Copy and paste within and across layers */
export interface FpbCopyPaste {
  isEmpty(): boolean;
  copy(elements: Element[]): void;
  paste(): Element[];
}

/** Where the undo history ends, see switchProcess hints */
export interface LayerUndoBoundary {
  /** Runs `work` and leaves the undo history as it was before */
  keepHistory<T>(work: () => Promise<T> | T): Promise<T>;
}

/** Colour scheme of the elements: the colours of VDI 3682 or a scheme for colour vision deficiency */
export interface ColorSchemeService {
  get(): 'standard' | 'accessible';
  getSchemes(): string[];
  /** Switches, redraws and remembers the choice in this browser */
  set(name: 'standard' | 'accessible', options?: { silent?: boolean }): string;
}

/** Read-only mode (setReadOnly and isReadOnly of the facade use it) */
export interface ReadOnlyService {
  set(readOnly: boolean): void;
  isEnabled(): boolean;
}

/** A model as a link (035, since 2.2) */
export interface FpbShare {
  /** Does the dialog "Export" offer the link (option shareLink)? */
  isEnabled(): boolean;
  /** The address a link starts with: this page without query and hash */
  base(): string;
  /** The link of the whole model; rejects for a model without a process */
  link(options?: { layout?: boolean }): Promise<string>;
  /**
   * Opens the model an address carries: "#m=" or "?open=<address of a file>"
   * (http and https only, no credentials, at most 50 MB). Without an
   * argument it reads and then clears the page's own address and opens a
   * link pasted into the open page; a location the host passes stays as it
   * is. Resolves false when there is nothing to open or it failed (a
   * message says why).
   */
  openFromLocation(location?: { hash: string; search: string; pathname: string; href?: string }): Promise<boolean>;
}

/**
 * Lessons on VDI 3682 (037): a card at the bottom left of the canvas whose
 * steps tick off when the model meets them. With the option `lessons: true`,
 * not in read-only mode. Fires `lessons.changed` ({ active, open }).
 */
export interface FpbLessons {
  /** Option lessons on and not read-only */
  isEnabled(): boolean;
  /** The seven lessons: title in the language of the interface, key of the catalog, done in this browser */
  list(): Array<{ index: number; id: string; key: string; title: string; done: boolean }>;
  /** The first lesson not done yet (0 when all are) */
  firstOpen(): number;
  /**
   * Opens the start model of lesson `index` (0 for lesson 1) and shows its
   * card; asks first when an own model has unsaved changes. Resolves true
   * when the lesson started.
   */
  start(index: number): Promise<boolean>;
  /** The lesson whose model is open, or null; another model ends it */
  active(): number | null;
  /** Whether the card is shown */
  isOpen(): boolean;
  /** Shows the card of the active lesson again, without loading its model */
  resume(): void;
  /** Hides the card; the lesson stays active */
  close(): void;
  /** Starts the lesson after the active one */
  next(): Promise<boolean>;
}

/** Readiness of the user interface components, used by the import */
export interface UiReadiness {
  isReady(): boolean;
  whenReady(callback: () => void, timeout: number): void;
}

/** Map of known DI service names to their types */
export interface FpbServiceMap {
  eventBus: EventBus;
  fpbChanges: FpbChanges;
  canvas: Canvas;
  modeling: Modeling;
  selection: Selection;
  elementRegistry: ElementRegistry;
  commandStack: CommandStack;
  elementFactory: ElementFactory;
  fpbValidation: FpbValidation;
  fpbNotifications: FpbNotifications;
  fpbDialogs: FpbDialogs;
  fpbInfo: FpbInfo;
  fpbFiles: FpbFiles;
  fpbShare: FpbShare;
  fpbLessons: FpbLessons;
  fpbStart: FpbStart;
  fpbSheets: FpbSheets;
  amlOverview: FpbAmlOverview;
  fpbSearch: FpbSearch;
  fpbAppend: FpbAppend;
  keyboardModeling: KeyboardModeling;
  fpbCopyPaste: FpbCopyPaste;
  layerUndoBoundary: LayerUndoBoundary;
  uiReadiness: UiReadiness;
  colorSchemeService: ColorSchemeService;
  readOnly: ReadOnlyService;
}

// ---------------------------------------------------------------------------
// Factory Options
// ---------------------------------------------------------------------------

export interface CreateFpbModelerOptions {
  /** DOM element for the diagram canvas (required) */
  container: HTMLElement;
  /** DOM element for the properties panel (optional) */
  propertiesContainer?: HTMLElement;
  /**
   * DOM element for the toolbar (optional): file, layers, model check,
   * search, light and dark, colours, information. The name stays from 1.x;
   * since 2.0 the toolbar is Preact and needs neither React nor Bootstrap
   * (016f E1).
   */
  layerContainer?: HTMLElement;
  /** Custom config object (defaults to built-in config.json) */
  config?: Record<string, any>;
  /**
   * Show the "New model" button in the toolbar also without the browser
   * backup (autosave). Default false. New in 2.0.
   */
  showNewModel?: boolean;
  /**
   * @deprecated Gone in 2.0: the properties panel takes no configuration,
   * and the option is only answered with a console warning. For the button
   * "New model" use `showNewModel`.
   */
  propertiesConfig?: unknown;
  /**
   * Backup of the model in the browser (localStorage) and a warning before
   * leaving the page with changes that are in no file. Off by default; the
   * web app turns it on. `true` uses the defaults.
   */
  autosave?: boolean | AutosaveOptions;
  /** Start in read-only mode, see setReadOnly(). Default false */
  readOnly?: boolean;
  /**
   * Light or dark. 'light' or 'dark': set by the host, the toggle is hidden.
   * 'system': the user's choice, else the system setting. Without it: the
   * user's choice, else light. The attribute goes on the containers of the
   * modeler; the host page keeps its own look. A `data-theme` the host page
   * sets on <html> before the start is followed as well. See setTheme().
   */
  theme?: 'light' | 'dark' | 'system';
  /**
   * The language of the interface (016h). 'en' or 'de' (also 'de-DE' and the
   * like): set by the host, no language button. 'user': the user chooses
   * with the button in the toolbar, the choice is kept in the browser
   * (fpbjs.language), without one English. Without the option: English, no
   * button. Anything else gives English and a warning. See setLanguage().
   * Another language: pass a `translate` service of your own in
   * additionalModules, as in diagram-js.
   */
  language?: 'en' | 'de' | 'user' | string;
  /**
   * false: the modeler asks no questions itself (016e); the host answers
   * confirmation.required with confirmation.confirmed or .cancelled and the
   * same action. Default true.
   */
  confirmations?: boolean;
  /**
   * The dialog "Export" can send the model to the host as an event instead
   * of a download (016e D2): true for the event "fpbjs", or its name. The
   * event carries { data, format }: JSON parsed, XML and AML as text.
   */
  exportEvent?: boolean | string;
  /**
   * false: no Ctrl+O, Ctrl+S and Ctrl+Shift+S, no opening of a file
   * dropped on the canvas and no Open and Save in the toolbar, for hosts
   * that store the model themselves (016e D2, 016f E1). Default true.
   */
  files?: boolean;
  /**
   * false: no card on an empty canvas that says how to begin (016e D3).
   * Default true.
   */
  startCard?: boolean;
  /**
   * Example models on the start card (016e D3): files of the host, opened
   * like a dropped file. Entries with .aml only with the AML module.
   */
  examples?: Array<{ title: string; description?: string; url: string }>;
  /**
   * The dialog "Export" offers the whole model as a link (035, since 2.2):
   * packed into the address after #m=, nothing goes to a server. Opening
   * from the address is the host's call: get('fpbShare').openFromLocation()
   * opens a link (#m=) or a file online (?open=<address>) and listens for a
   * link pasted into the open page. Default false; the web app sets true.
   */
  shareLink?: boolean;
  /**
   * Lessons on VDI 3682 (037, since 2.2): the start card offers "Learn",
   * the help lists the seven lessons, get('fpbLessons') starts them.
   * Default false; the web app sets true.
   */
  lessons?: boolean;
  /**
   * Sheets on narrow touch screens (016f E2): properties, layers and the
   * model check open as one sheet from the bottom in `container`, an element
   * of the host below the canvas whose height the sheet takes (give it a
   * row of its own). Default: '(max-width: 900px) and (pointer: coarse)'
   * and an upright screen (a phone held sideways keeps the side panel); a
   * host's own `media` query alone decides. Event 'sheets.changed'.
   */
  sheets?: { container: HTMLElement; media?: string };
  /**
   * The model check (016f E3). `list: false`: no button "Model check" in
   * the toolbar and no list of findings, for a host that lists the findings
   * itself (getFindings); the check and its markers stay. Default true.
   */
  validation?: { list?: boolean };
  /** Additional options passed to FpbModeler constructor */
  [key: string]: any;
}

/** Options for the browser backup */
export interface AutosaveOptions {
  /** Default true when an object is given */
  enabled?: boolean;
  /** localStorage key (default: 'fpbjs.autosave'); use your own per app */
  storageKey?: string;
  /** Milliseconds after the last change before the backup is written (default: 1000) */
  delay?: number;
}

// ---------------------------------------------------------------------------
// FPB Instance (returned by createFpbModeler)
// ---------------------------------------------------------------------------

export interface FpbInstance {
  // --- Components ---

  /** The underlying FpbModeler instance (for advanced usage) */
  readonly modeler: any;
  /** Properties panel instance (null if no propertiesContainer provided) */
  readonly propertiesPanel: any | null;
  /** The toolbar in layerContainer (null without one); the name stays from 1.x */
  readonly layerOverview: LayerOverview | null;

  // --- Event API ---

  /**
   * Register an event listener.
   * Supports mapped event names ('changed', 'element.added', etc.)
   * and any custom or internal diagram-js event name.
   * Listeners only observe: a returned value is ignored, so it cannot stop
   * the event for the modeler's own listeners.
   */
  on<K extends FpbEventName>(event: K, callback: (payload: FpbEventMap[K]) => void): () => void;
  on(event: string, callback: (payload: any) => void): () => void;

  /**
   * Remove an event listener.
   */
  off<K extends FpbEventName>(event: K, callback: (payload: FpbEventMap[K]) => void): void;
  off(event: string, callback: (payload: any) => void): void;

  /**
   * Fire an event. Useful for event-based export integration.
   * @example
   * fpb.on('myExport', (e) => sendToBackend(e.data));
   * fpb.fire('myExport', { data: fpb.toJSON(), format: 'json' });
   */
  fire(event: string, data?: any): any;

  // --- Import/Export ---

  /**
   * Import a diagram from a JSON object (FPB.JS internal format). Resolves
   * once the model is on the canvas; rejects with an FpbImportError when the
   * content is refused or a newer import replaced the model first (2.1).
   * Ignoring the promise is fine: nothing is logged for its rejection.
   */
  importJSON(json: FpbProjectData): Promise<ImportResult>;

  /** Start over with an empty model; also clears the browser backup if autosave is on */
  newModel(): void;

  /**
   * True if the model has changes that are in no file (2.1): false after an
   * import, New model and markSaved, true after an edit or a restored backup.
   * 'model.dirtyChanged' says when it flips.
   */
  isDirty(): boolean;

  /**
   * The host saved the model: it counts as saved, for the browser backup too
   * (2.1). Pass the data of toJSON() that was saved, so edits made while it
   * was written stay unsaved; without it the model as it is now counts.
   */
  markSaved(saved?: (ProjectData | ProcessData)[]): void;

  /** Import a diagram from a VDI 3682 XML string; settles like importJSON */
  importXML(xmlString: string): Promise<ImportResult>;

  /**
   * Export the current diagram as plain data (ProjectDefinition + ProcessEntries),
   * the same as the JSON download: references are ids, so it can go straight
   * to JSON.stringify, postMessage or importJSON.
   */
  toJSON(): (ProjectData | ProcessData)[];

  /** Export the current diagram as a VDI 3682 XML string */
  toXML(): Promise<string>;

  /** Export the current diagram as an SVG string */
  toSVG(): Promise<string>;

  /**
   * Export the current view as a PNG data URL.
   * @param options.scale - Scale factor (default: 2 for retina quality)
   * @param options.backgroundColor - Background fill color (default: '#ffffff')
   * @returns PNG as data URL string (data:image/png;base64,...)
   */
  toPNG(options?: PngExportOptions): Promise<string>;

  /**
   * Export as PDF blob.
   * @param options.allLayers - If true, exports all process layers (one page per layer)
   * @param options.orientation - Page orientation (default: 'landscape')
   * @param options.format - Page format (default: 'a4')
   * @param options.title - Document title (default: 'FPB Diagram')
   * @returns PDF as Blob
   */
  toPDF(options?: PdfExportOptions): Promise<Blob>;

  // --- Viewport ---

  /** Set zoom level (number or 'fit-viewport') */
  zoom(level: number | 'fit-viewport'): void;

  /** Get current zoom level */
  getZoom(): number;

  // --- Model check (016f E3) ---

  /** The findings of the model check as plain data */
  getFindings(): PlainFinding[];

  /** The ids of the catalog rules the model check of FPB.js checks */
  getCheckedRules(): string[];

  /** Show or hide the markers of the model check on the elements */
  setValidationMarkers(show: boolean): void;

  // --- Selection ---

  /**
   * Select an element by its ID; with `scroll: true` the view moves to it.
   * `process` names the layer and switches there first; without it the shown
   * layer is kept when the element is on it, else the first layer with the
   * element is shown (016f E3). The keyboard focus stays where it is.
   * Returns false if there is no such element (layer and selection stay).
   */
  select(elementId: string, options?: { process?: string; scroll?: boolean }): boolean;

  /** Get currently selected elements */
  getSelected(): Element[];

  /** The id of the layer (process) on the canvas, null without a model (016f E3) */
  getCurrentProcess(): string | null;

  /**
   * The links of the host's AML file deleting an element removes, per layer;
   * the delete question names them and that applying removes them. An import
   * keeps the list; null clears it (016f E4).
   */
  setAmlLinks(links: AmlLink[] | null): void;

  // --- Process Management ---

  /** Get all processes in the project (first entry is ProjectDefinition) */
  getProcesses(): (ProjectDefinition | ProcessEntry)[];

  /** Switch to a different process layer by ID */
  switchProcess(id: string): void;

  // --- AutomationML ---

  /** The FPD process views of an AML text; empty when the file has none */
  getAMLHierarchies(text: string): Promise<AmlHierarchy[]>;

  /**
   * Import an AML text. The rest of the file (other hierarchies, libraries,
   * attributes and links) is kept and written back by toAML(). A file without
   * FPD content opens an empty model; toAML() then adds the process to it.
   * `instanceHierarchy` picks the view by its key (AmlHierarchy.id).
   */
  importAML(text: string, options?: { instanceHierarchy?: string; fileName?: string }): Promise<AmlImportResult>;

  /**
   * The model as AML text: written into the imported file when there is one
   * (everything else stays), else a new file with the FPD libraries.
   */
  toAML(): Promise<string>;

  // --- Read-only mode ---

  /**
   * Turn the read-only mode on or off. The user can then zoom, pan, switch
   * layers, search, check and export, but not change the model: no moving,
   * creating, connecting, deleting, renaming, undo or paste, the context pad
   * stays closed, the panel fields take no input, New and Import are off.
   * The API stays writable (importJSON, switchProcess, modeling).
   * Fires 'readOnly.changed'.
   */
  setReadOnly(readOnly: boolean): void;

  /** Is the read-only mode on? */
  isReadOnly(): boolean;

  /**
   * Light or dark for the containers of this modeler: from then on the host
   * decides and the toggle is hidden. 'system' hands it back: the user's
   * choice, else the system setting, followed from then on. Fires
   * 'theme.changed' with
   * { theme: 'light' | 'dark', mode: 'host' | 'system' | 'default' }.
   */
  setTheme(theme: 'light' | 'dark' | 'system'): void;

  /** The language of the interface in effect */
  getLanguage(): 'en' | 'de';

  /**
   * English or German ('en', 'de', also 'de-DE' and the like; anything else
   * gives English and a warning). From then on the host decides and the
   * language button is hidden. The interface switches at once, the model,
   * the layer and undo stay. Fires 'i18n.changed' with { language }.
   * Returns the language in effect.
   */
  setLanguage(language: string): 'en' | 'de';

  // --- DI Service Access ---

  /**
   * Access an internal diagram-js service by name.
   * For advanced usage when the facade API is not sufficient.
   * @example
   * const eventBus = fpb.get('eventBus');
   * const modeling = fpb.get('modeling');
   */
  get<K extends keyof FpbServiceMap>(serviceName: K): FpbServiceMap[K];
  get(serviceName: string): any;
  /** With `strict` false: null instead of an error when the service is not there (e.g. amlSupport without the AML module) */
  get(serviceName: string, strict: false): any | null;

  // --- Lifecycle ---

  /** Destroy the modeler and all its components */
  destroy(): void;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/**
 * Create a new FPB.JS modeler instance.
 * This is the main entry point for using FPB.JS as a library.
 *
 * @example
 * ```typescript
 * import { createFpbModeler } from 'fpbjs';
 *
 * const fpb = await createFpbModeler({
 *   container: document.getElementById('modeler'),
 *   propertiesContainer: document.getElementById('properties'),
 *   layerContainer: document.getElementById('layers')
 * });
 *
 * fpb.on('changed', () => console.log('Diagram changed'));
 * const json = fpb.toJSON();
 * ```
 */
export function createFpbModeler(options: CreateFpbModelerOptions): Promise<FpbInstance>;

/**
 * Get the real FPB.JS classes (only works in browser).
 * Returns stub classes in Node.js.
 */
export function getClasses(): Promise<{
  FpbModeler: any;
  PropertiesPanel: any;
  LayerOverview: LayerOverviewConstructor;
  defaultConfig: Record<string, any>;
}>;

/**
 * The toolbar (Preact since 2.0, 016f E1). createFpbModeler builds it in
 * `layerContainer`; getClasses().LayerOverview builds it by hand.
 */
export interface LayerOverview {
  /** Unmounts the toolbar and removes its tooltips from the page */
  destroy(): void;
}

export interface LayerOverviewConstructor {
  new (options: { container: HTMLElement; modeler: any; showNewModel?: boolean }): LayerOverview;
}

/**
 * Placeholder that throws on instantiation, in Node and in the browser.
 * @deprecated since 2.1, removed in 3.0: use createFpbModeler() or getClasses().FpbModeler
 */
export const FpbModeler: any;
/**
 * Placeholder that throws on instantiation. In the browser,
 * getClasses().PropertiesPanel is the properties panel (Preact); its
 * constructor takes { container, modeler }.
 * @deprecated since 2.1, removed in 3.0: use createFpbModeler() or getClasses().PropertiesPanel
 */
export const PropertiesPanel: any;
/**
 * Placeholder that throws on instantiation. In the browser,
 * getClasses().LayerOverview is the toolbar.
 * @deprecated since 2.1, removed in 3.0: use createFpbModeler() or getClasses().LayerOverview
 */
export const LayerOverview: any;

/** Options for layoutImportData */
export interface LayoutOptions {
  /**
   * 'missing' (default) keeps existing visual information and only adds what is
   * absent; 'all' arranges every process from scratch; 'tidy' keeps the
   * arrangement of the drawing (rows, left to right order, sides of the
   * resources) and removes overlaps and diagonal lines (since 2.2). A process
   * without complete positions is arranged as with 'all'.
   */
  mode?: 'missing' | 'all' | 'tidy';
  /** Only these processes (ids); the others stay as they are (since 2.2) */
  processes?: string[];
}

/** Result of layoutImportData */
export interface LayoutResult {
  /** Copy of the input with elementVisualInformation completed */
  data: any[];
  /** True if any process received new visual information */
  changed: boolean;
  /** Per process: how it was arranged and how many elements were placed */
  report: { process: string; mode: 'unchanged' | 'connections' | 'incremental' | 'full' | 'tidy'; placed: number }[];
}

/**
 * Arranges FPB.JS JSON data without (complete) visual information, following
 * the VDI 3682 drawing conventions. Does not modify the input. The importer
 * applies it automatically to files with missing layout.
 *
 * @example
 * fpb.importJSON(layoutImportData(json, { mode: 'all' }).data);
 */
export function layoutImportData(data: any[], options?: LayoutOptions): LayoutResult;

/** True if some shape or connection in the data has no visual information */
export function needsLayout(data: any[]): boolean;

/**
 * An empty object, kept from 1.x.
 * @deprecated since 2.1, removed in 3.0: getClasses().defaultConfig is the built-in config
 */
export const defaultConfig: Record<string, any>;

export default createFpbModeler;
