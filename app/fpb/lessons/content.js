import { markText } from '../i18n/markText';
import { NAMES } from './names';

/**
 * The seven lessons on VDI 3682 (037, texts and checks as in
 * FPB.JS_Docs/Geplante-Features/037-Lektionen.md). Each step checks the
 * model, not the clicks: `done(view, state)` gets a view of the model
 * (lessons/view.js) and the state of the lesson ({ checkOpened }).
 * `show` names the tool a step needs when it has a fixed place.
 * `start` describes the start model (lessons/buildModel.js); lesson 1 starts
 * with an empty model.
 */

const PRODUCT = 'fpb:Product';
const ENERGY = 'fpb:Energy';
const INFORMATION = 'fpb:Information';
const OPERATOR = 'fpb:ProcessOperator';
const RESOURCE = 'fpb:TechnicalResource';
const PARALLEL = 'fpb:ParallelFlow';
const ALTERNATIVE = 'fpb:AlternativeFlow';

const palette = (action) => `.djs-palette .entry[data-action="fpb-${action}"]`;
const noIssue = (view, rule) => !view.issues().some((issue) => issue.rule === rule);

// the system limit of every start model; the tall one has room for branchings
const LIMIT = { x: 440, y: 100, width: 420, height: 520 };
const TALL = { x: 440, y: 100, width: 420, height: 620 };
const PROCESS_NAME = markText('Making a part');

/** The model at the end of lesson 1: raw part, drilling, part */
const INPUT_OUTPUT = [
  { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 625, y: 75 },
  { key: 'drill', type: 'operator', name: NAMES.DRILLING, x: 575, y: 240 },
  { key: 'part', type: 'product', name: NAMES.PART, x: 625, y: 595 }
];
const INPUT_OUTPUT_FLOWS = [{ from: 'raw', to: 'drill' }, { from: 'drill', to: 'part' }];

const IO = {
  id: 'io',
  title: markText('Input and output'),
  intro: markText('A process operator converts products, energy and information into new ones. What it takes in and gives off lies on the system limit. In FPB.js the process runs from top to bottom.'),
  outro: markText('This is the smallest process description after VDI 3682: one input, one process operator, one output, framed by the system limit.'),
  order: 'sequence',
  start: null,
  steps: [
    {
      text: markText('Add a system limit'),
      hint: markText('The dashed line separates the process from its surroundings.'),
      show: palette('systemlimit'),
      // a new system limit is about as high as a laptop screen: once it
      // stands, the view takes it in, so that both borders can be seen
      fit: true,
      done: (view) => Boolean(view.limitOf())
    },
    {
      text: markText('Add the process operator “Drilling” in the system limit'),
      hint: markText('A double click on the element opens the name field.'),
      show: palette('processoperator'),
      done: (view) => view.place(view.find(OPERATOR, NAMES.DRILLING)) === 'inside'
    },
    {
      text: markText('Put the product “Raw part” on the upper border'),
      hint: markText('Inputs lie at the top.'),
      show: palette('product'),
      done: (view) => view.place(view.find(PRODUCT, NAMES.RAW_PART)) === 'upper'
    },
    {
      text: markText('Put the product “Part” on the lower border'),
      hint: markText('Outputs lie at the bottom.'),
      show: palette('product'),
      done: (view) => view.place(view.find(PRODUCT, NAMES.PART)) === 'bottom'
    },
    {
      text: markText('Connect Raw part with Drilling and Drilling with Part'),
      hint: markText('Click the element, choose the arrow in the menu beside it, then click the target. Yellow marks of the model check show what is still missing.'),
      show: null,
      done: (view) => {
        const drill = view.find(OPERATOR, NAMES.DRILLING);
        return view.flow(view.find(PRODUCT, NAMES.RAW_PART), drill) && view.flow(drill, view.find(PRODUCT, NAMES.PART));
      }
    }
  ]
};

const ENERGY_INFORMATION = {
  id: 'energy-information',
  title: markText('Energy and information'),
  intro: markText('Besides products, a process operator also takes in or gives off energy (diamond) and information (hexagon). Product, energy and information together describe the state before and after the process.'),
  outro: markText('Drilling now takes in Raw part, Electricity and Drilling program. All three enter the process across the system limit. Their flows run together on the last stretch: Drilling needs all three at once. More on this in lesson 5.'),
  order: 'sequence',
  start: {
    name: markText('Energy and information'), limitName: PROCESS_NAME, limit: LIMIT,
    nodes: INPUT_OUTPUT, flows: INPUT_OUTPUT_FLOWS
  },
  steps: [
    {
      text: markText('Put the energy “Electricity” on the upper border'),
      hint: markText('Drilling needs electrical energy.'),
      show: palette('energy'),
      done: (view) => view.place(view.find(ENERGY, NAMES.ELECTRICITY)) === 'upper'
    },
    {
      text: markText('Put the information “Drilling program” on the upper border'),
      hint: markText('The program tells the machine where and how deep to drill.'),
      show: palette('information'),
      done: (view) => view.place(view.find(INFORMATION, NAMES.DRILLING_PROGRAM)) === 'upper'
    },
    {
      text: markText('Connect Electricity and Drilling program with Drilling'),
      hint: markText('As in lesson 1: click, arrow, target.'),
      show: null,
      done: (view) => {
        const drill = view.find(OPERATOR, NAMES.DRILLING);
        return view.flow(view.find(ENERGY, NAMES.ELECTRICITY), drill)
          && view.flow(view.find(INFORMATION, NAMES.DRILLING_PROGRAM), drill);
      }
    }
  ]
};

const TECHNICAL_RESOURCE = {
  id: 'resource',
  title: markText('Technical resource'),
  intro: markText('A process operator carries out its conversion with technical resources, such as a machine. Resources lie outside the system limit. The usage (double arrow) connects them with the operator.'),
  outro: markText('The model now shows what is converted and with what. One resource can also carry out several process operators.'),
  order: 'sequence',
  start: {
    name: markText('Technical resource'), limitName: PROCESS_NAME, limit: LIMIT,
    nodes: INPUT_OUTPUT, flows: INPUT_OUTPUT_FLOWS
  },
  steps: [
    {
      text: markText('Add the technical resource “Drilling machine” outside the system limit'),
      hint: markText('There is room to the right of the system limit.'),
      show: palette('technicalresource'),
      done: (view) => view.place(view.find(RESOURCE, NAMES.DRILLING_MACHINE)) === 'outside'
    },
    {
      text: markText('Connect Drilling machine with Drilling'),
      hint: markText('Click Drilling and choose the usage in the menu beside it.'),
      show: null,
      done: (view) => view.usage(view.find(RESOURCE, NAMES.DRILLING_MACHINE), view.find(OPERATOR, NAMES.DRILLING))
    }
  ]
};

const SEVERAL_STEPS = {
  id: 'steps',
  title: markText('Several steps'),
  intro: markText('The guideline describes a process as a net: states are the nodes, process operators connect them. So between two process operators there is always a state. It lies inside the system limit because it does not leave the process.'),
  outro: markText('Drilling and Deburring are two steps of one process. The drilled part shows what passes between them.'),
  order: 'sequence',
  start: {
    name: markText('Several steps'), limitName: PROCESS_NAME, limit: LIMIT,
    nodes: [
      { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 625, y: 75 },
      { key: 'drill', type: 'operator', name: NAMES.DRILLING, x: 575, y: 170 },
      { key: 'part', type: 'product', name: NAMES.PART, x: 625, y: 595 }
    ],
    flows: [{ from: 'raw', to: 'drill' }]
  },
  steps: [
    {
      text: markText('Add the product “Drilled part” below Drilling in the system limit'),
      hint: markText('Inside, not on the border.'),
      show: palette('product'),
      done: (view) => view.place(view.find(PRODUCT, NAMES.DRILLED_PART)) === 'inside'
    },
    {
      text: markText('Add the process operator “Deburring” below it'),
      hint: markText('Deburring removes the sharp edges of the hole.'),
      show: palette('processoperator'),
      done: (view) => view.place(view.find(OPERATOR, NAMES.DEBURRING)) === 'inside'
    },
    {
      text: markText('Connect Drilling, Drilled part, Deburring and Part in order'),
      hint: markText('FPB.js does not let you connect two process operators directly.'),
      show: null,
      done: (view) => {
        const drilled = view.find(PRODUCT, NAMES.DRILLED_PART);
        const deburr = view.find(OPERATOR, NAMES.DEBURRING);
        return view.flow(view.find(OPERATOR, NAMES.DRILLING), drilled) && view.flow(drilled, deburr)
          && view.flow(deburr, view.find(PRODUCT, NAMES.PART));
      }
    }
  ]
};

const BRANCHING = {
  id: 'branching',
  title: markText('Parallel or alternative'),
  intro: markText('Drilling yields part and chips at the same time: that is parallel. Inspecting yields a good part or scrap, never both: that is alternative. Parallel flows share part of their way, alternative flows run apart.'),
  outro: markText('The guideline needs no symbols of its own for branchings. What counts is how the flows run.'),
  order: 'sequence',
  start: {
    name: markText('Parallel or alternative'), limitName: PROCESS_NAME, limit: TALL,
    nodes: [
      // drilling stands right of inspecting, so that the flow to the chips
      // passes clear of it (it looked as if the chips came out of inspecting)
      { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 665, y: 75 },
      { key: 'drill', type: 'operator', name: NAMES.DRILLING, x: 615, y: 170 },
      { key: 'part', type: 'product', name: NAMES.PART, x: 505, y: 320 },
      { key: 'inspect', type: 'operator', name: NAMES.INSPECTING, x: 455, y: 440 },
      { key: 'good', type: 'product', name: NAMES.GOOD_PART, x: 520, y: 695 },
      { key: 'scrap', type: 'product', name: NAMES.SCRAP, x: 650, y: 695 },
      { key: 'chips', type: 'product', name: NAMES.CHIPS, x: 780, y: 695 }
    ],
    flows: [{ from: 'raw', to: 'drill' }, { from: 'part', to: 'inspect' }]
  },
  steps: [
    {
      text: markText('Connect Drilling in parallel with Part and Chips'),
      hint: markText('Click Drilling and choose the parallel flow in the menu. “Change type” on the flow switches later.'),
      show: null,
      done: (view) => {
        const drill = view.find(OPERATOR, NAMES.DRILLING);
        return view.flow(drill, view.find(PRODUCT, NAMES.PART), PARALLEL) && view.flow(drill, view.find(PRODUCT, NAMES.CHIPS), PARALLEL);
      }
    },
    {
      text: markText('Connect Inspecting as alternatives with Good part and Scrap'),
      hint: markText('This time choose the alternative flow.'),
      show: null,
      done: (view) => {
        const inspect = view.find(OPERATOR, NAMES.INSPECTING);
        return view.flow(inspect, view.find(PRODUCT, NAMES.GOOD_PART), ALTERNATIVE)
          && view.flow(inspect, view.find(PRODUCT, NAMES.SCRAP), ALTERNATIVE);
      }
    }
  ]
};

const childOfMaking = (view) => view.childOf(view.find(OPERATOR, NAMES.MANUFACTURING));

const DECOMPOSITION = {
  id: 'decomposition',
  title: markText('Decomposition'),
  intro: markText('A process is refined by decomposing its process operators, not its products. The decomposition lies on a layer of its own. The inputs and outputs of the operator stand there on the system limit.'),
  outro: markText('From outside, Manufacturing looks as before. What happens in it is one layer down.'),
  order: 'sequence',
  start: {
    name: markText('Decomposition'), limitName: PROCESS_NAME, limit: LIMIT,
    nodes: [
      { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 625, y: 75 },
      { key: 'making', type: 'operator', name: NAMES.MANUFACTURING, x: 575, y: 300 },
      { key: 'part', type: 'product', name: NAMES.PART, x: 625, y: 595 }
    ],
    flows: [{ from: 'raw', to: 'making' }, { from: 'making', to: 'part' }]
  },
  steps: [
    {
      text: markText('Decompose Manufacturing'),
      hint: markText('Click Manufacturing and choose “Decompose” in the menu beside it. FPB.js switches to the new layer.'),
      show: null,
      done: (view) => Boolean(childOfMaking(view))
    },
    {
      text: markText('On the new layer, add Drilling and Deburring one below the other'),
      hint: markText('Raw part and Part already stand on the system limit.'),
      show: palette('processoperator'),
      done: (view) => {
        const child = childOfMaking(view);
        return Boolean(child && view.find(OPERATOR, NAMES.DRILLING, child) && view.find(OPERATOR, NAMES.DEBURRING, child));
      }
    },
    {
      text: markText('Put Drilled part between them and connect everything in order'),
      hint: markText('As in lesson 4.'),
      show: null,
      done: (view) => {
        const child = childOfMaking(view);
        const find = (type, name) => view.find(type, name, child);
        const drill = find(OPERATOR, NAMES.DRILLING);
        const drilled = find(PRODUCT, NAMES.DRILLED_PART);
        const deburr = find(OPERATOR, NAMES.DEBURRING);
        return Boolean(child) && view.flow(find(PRODUCT, NAMES.RAW_PART), drill) && view.flow(drill, drilled)
          && view.flow(drilled, deburr) && view.flow(deburr, find(PRODUCT, NAMES.PART));
      }
    },
    {
      text: markText('Switch back to the upper layer'),
      hint: markText('The bar at the top left shows the way through the layers.'),
      show: '.fpb-breadcrumbs',
      done: (view) => Boolean(view.top) && view.current === view.top
    }
  ]
};

const ERRORS = {
  id: 'errors',
  title: markText('Finding errors'),
  intro: markText('This model holds three errors. The model check marks them and explains in its list what is wrong. Notes in the list are not among the three errors. The steps tick off in any order.'),
  outro: markText('The model check knows more rules and checks along with every change. All lessons are done.'),
  order: 'any',
  // three errors the editor does not let one draw: electricity above the
  // limit (B1), the machine in it (B3), a flow from state to state (C2).
  // The machine stands left of drilling: on the right, the open list of the
  // model check covers the room it must go to.
  start: {
    name: markText('Finding errors'), limitName: PROCESS_NAME,
    limit: { x: 440, y: 160, width: 420, height: 560 },
    nodes: [
      // high enough that the bend of its flow stays clear of the border:
      // a drop there would land on the flow and be refused
      { key: 'power', type: 'energy', name: NAMES.ELECTRICITY, x: 600, y: 0 },
      { key: 'raw', type: 'product', name: NAMES.RAW_PART, x: 705, y: 135 },
      { key: 'drill', type: 'operator', name: NAMES.DRILLING, x: 655, y: 240 },
      { key: 'machine', type: 'resource', name: NAMES.DRILLING_MACHINE, x: 455, y: 240 },
      { key: 'drilled', type: 'product', name: NAMES.DRILLED_PART, x: 705, y: 380 },
      { key: 'part', type: 'product', name: NAMES.PART, x: 705, y: 695 }
    ],
    flows: [
      // electricity enters the left of drilling, clear of the raw part
      { from: 'power', to: 'drill', toX: 680 }, { from: 'raw', to: 'drill' },
      { from: 'drill', to: 'drilled' }, { from: 'drilled', to: 'part' }
    ],
    usages: [{ operator: 'drill', resource: 'machine' }]
  },
  steps: [
    {
      text: markText('Open the model check'),
      hint: markText('The list explains every error. A click on it shows the element.'),
      show: '#openValidationButton',
      done: (view, state) => Boolean(state && state.checkOpened)
    },
    {
      text: markText('Drag the state outside onto the system limit'),
      hint: markText('The list of the model check names it. A state outside does not belong to the process.'),
      show: null,
      done: (view) => noIssue(view, 'B1')
        && view.flow(view.find(ENERGY, NAMES.ELECTRICITY), view.find(OPERATOR, NAMES.DRILLING))
    },
    {
      text: markText('Drag the technical resource out of the system limit'),
      hint: markText('There is room to the left, the usage stays. The resource carries out the process, it is not converted.'),
      show: null,
      done: (view) => {
        const machine = view.find(RESOURCE, NAMES.DRILLING_MACHINE);
        return noIssue(view, 'B3') && view.place(machine) === 'outside' && view.usage(machine, view.find(OPERATOR, NAMES.DRILLING));
      }
    },
    {
      text: markText('Put a process operator between the two states'),
      hint: markText('Delete the flow, put the process operator “Deburring” between them, connect again.'),
      show: null,
      done: (view) => {
        const deburr = view.find(OPERATOR, NAMES.DEBURRING);
        return noIssue(view, 'C2') && view.flow(view.find(PRODUCT, NAMES.DRILLED_PART), deburr)
          && view.flow(deburr, view.find(PRODUCT, NAMES.PART));
      }
    }
  ]
};

export const LESSONS = [IO, ENERGY_INFORMATION, TECHNICAL_RESOURCE, SEVERAL_STEPS, BRANCHING, DECOMPOSITION, ERRORS];
