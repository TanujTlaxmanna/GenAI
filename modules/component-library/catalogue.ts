export const categories = [
  'Microcontrollers and development boards', 'Sensors', 'Outputs and actuators',
  'Passive components', 'Active components', 'Integrated circuits',
  'Communication modules', 'Power and energy', 'Prototyping and connectivity',
  'Measurement equipment', 'Historical and legacy electronics', 'Industrial and advanced electronics',
] as const;

export type Pin = {
  id: string;
  name: string;
  pad: string | null;
  role: 'passive' | 'positive' | 'negative' | 'anode' | 'cathode' | 'ground' | 'logic-in' | 'logic-out';
  required: boolean;
};

export type LogicModel = 'low' | 'high' | 'clock' | 'not' | 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'mux' | 'dff';
export type SimulationModel = 'resistor' | 'capacitor' | 'voltage' | 'ground' | 'signal-diode' | 'red-led' | LogicModel;

export type Part = {
  id: string;
  revision: string;
  name: string;
  category: typeof categories[number];
  manufacturer: string | null;
  partNumber: string | null;
  datasheet: string | null;
  description: string;
  package: string | null;
  prefix: string;
  symbol: 'resistor' | 'capacitor' | 'led' | 'diode' | 'source' | 'ground' | 'logic';
  pins: readonly Pin[];
  parameters: Readonly<Record<string, { label: string; unit: string; defaultValue: number }>>;
  electricalSpecifications: readonly { quantity: string; value: number; unit: string; conditions: string; source: string }[];
  compatibleBoards: readonly string[];
  requiredLibraries: readonly string[];
  verification: 'datasheet-reviewed' | 'ideal-model';
  simulation: { status: 'planned'; model: null; limitation: string } |
    { status: 'available'; model: SimulationModel; limitation: string };
};

const passivePins: readonly Pin[] = [
  { id: '1', name: 'Terminal 1', pad: '1', role: 'passive', required: true },
  { id: '2', name: 'Terminal 2', pad: '2', role: 'passive', required: true },
];
const diodePins: readonly Pin[] = [
  { id: 'a', name: 'Anode', pad: 'anode', role: 'anode', required: true },
  { id: 'k', name: 'Cathode', pad: 'cathode', role: 'cathode', required: true },
];

const resistorDatasheet = 'https://yageogroup.com/content/datasheet/asset/file/YAGEO-CFR_DATASHEET';
const ledDatasheet = 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf';
const diodeDatasheet = 'https://assets.nexperia.com/documents/data-sheet/1N4148_1N4448.pdf';

const revision = '1.0.0';
const noBoardRequirements = { compatibleBoards: [], requiredLibraries: [] } as const;

function model(model: SimulationModel, limitation: string): Part['simulation'] {
  return { status: 'available', model, limitation };
}

function logic(modelName: LogicModel, name: string, inputs: readonly string[], description: string): Part {
  return {
    id: 'ideal-logic-' + modelName, revision, name,
    category: modelName === 'low' || modelName === 'high' || modelName === 'clock' ? 'Power and energy' : 'Integrated circuits',
    manufacturer: null, partNumber: null, datasheet: null, description, package: null,
    prefix: 'U', symbol: 'logic', pins: [
      ...inputs.map(name => ({ id: name.toLowerCase(), name, role: 'logic-in' as const, pad: null, required: true })),
      { id: 'q', name: 'Q', pad: null, role: 'logic-out', required: false },
    ],
    parameters: modelName === 'clock' ? { frequency: { label: 'Frequency', unit: 'Hz', defaultValue: 100 } } : {},
    electricalSpecifications: [], verification: 'ideal-model', ...noBoardRequirements,
    simulation: model(modelName, 'Four-state logic with ideal timing. No voltage, propagation delay or physical package model.'),
  };
}

export const catalogue: readonly Part[] = [
  {
    id: 'yageo-cfr25-1k', revision, name: '1 kΩ resistor', category: 'Passive components',
    manufacturer: 'YAGEO', partNumber: 'CFR-25JB-52-1K', datasheet: resistorDatasheet,
    description: 'Axial carbon film resistor. A different resistance entered in the editor is an authored substitution.',
    package: 'Axial through-hole', prefix: 'R', symbol: 'resistor', pins: passivePins,
    parameters: { resistance: { label: 'Resistance', unit: 'Ω', defaultValue: 1000 } },
    electricalSpecifications: [{ quantity: 'Nominal resistance', value: 1000, unit: 'Ω', conditions: '1K ordering code', source: resistorDatasheet }],
    verification: 'datasheet-reviewed', simulation: model('resistor', 'Ideal resistance. No temperature or tolerance model.'), ...noBoardRequirements,
  },
  {
    id: 'kingbright-wp7113id', revision, name: 'Red LED', category: 'Outputs and actuators',
    manufacturer: 'Kingbright', partNumber: 'WP7113ID', datasheet: ledDatasheet,
    description: 'Red diffused through-hole indicator. The package drawing identifies anode and cathode.',
    package: 'T-1¾ (5 mm)', prefix: 'D', symbol: 'led', pins: diodePins,
    parameters: {}, electricalSpecifications: [],
    verification: 'datasheet-reviewed', simulation: model('red-led', 'Simplified generic red LED, not a WP7113ID device fit.'), ...noBoardRequirements,
  },
  {
    id: 'nexperia-1n4148', revision, name: 'Signal diode', category: 'Active components',
    manufacturer: 'Nexperia', partNumber: '1N4148', datasheet: diodeDatasheet,
    description: 'Axial high-speed switching diode with a marked cathode.',
    package: 'SOD27 (DO-35)', prefix: 'D', symbol: 'diode', pins: diodePins,
    parameters: {}, electricalSpecifications: [],
    verification: 'datasheet-reviewed', simulation: model('signal-diode', 'Simplified generic signal diode, not a 1N4148 device fit.'), ...noBoardRequirements,
  },
  {
    id: 'ideal-dc-source', revision, name: 'DC voltage source', category: 'Power and energy',
    manufacturer: null, partNumber: null, datasheet: null,
    description: 'Ideal schematic primitive with an authored voltage and a positive and negative terminal.',
    package: null, prefix: 'V', symbol: 'source',
    pins: [
      { id: 'plus', name: 'Positive', pad: null, role: 'positive', required: true },
      { id: 'minus', name: 'Negative', pad: null, role: 'negative', required: true },
    ],
    parameters: { voltage: { label: 'DC voltage', unit: 'V', defaultValue: 5 } },
    electricalSpecifications: [],
    verification: 'ideal-model', simulation: model('voltage', 'Ideal source. No current limit or internal resistance.'), ...noBoardRequirements,
  },
  {
    id: 'reference-ground', revision, name: 'Ground', category: 'Power and energy',
    manufacturer: null, partNumber: null, datasheet: null,
    description: 'Reference symbol. Every ground symbol in the circuit denotes the same electrical net.',
    package: null, prefix: 'GND', symbol: 'ground',
    pins: [{ id: 'gnd', name: 'Ground', pad: null, role: 'ground', required: true }],
    parameters: {}, electricalSpecifications: [],
    verification: 'ideal-model', simulation: model('ground', 'Common absolute voltage reference.'), ...noBoardRequirements,
  },
  {
    id: 'ideal-capacitor', revision, name: 'Capacitor', category: 'Passive components',
    manufacturer: null, partNumber: null, datasheet: null, description: 'Ideal nonpolarized capacitor.',
    package: null, prefix: 'C', symbol: 'capacitor', pins: passivePins,
    parameters: { capacitance: { label: 'Capacitance', unit: 'µF', defaultValue: 1 } },
    electricalSpecifications: [], verification: 'ideal-model', ...noBoardRequirements,
    simulation: model('capacitor', 'Ideal capacitance. Transient analysis starts discharged.'),
  },
  logic('low', 'Logic low', [], 'Constant logic 0.'),
  logic('high', 'Logic high', [], 'Constant logic 1.'),
  logic('clock', 'Logic clock', [], 'Periodic square-wave switching source.'),
  logic('not', 'NOT gate', ['A'], 'Inverts one input.'),
  logic('and', 'AND gate', ['A', 'B'], 'High only when both inputs are high.'),
  logic('or', 'OR gate', ['A', 'B'], 'High when either input is high.'),
  logic('xor', 'XOR gate', ['A', 'B'], 'High when known inputs differ.'),
  logic('nand', 'NAND gate', ['A', 'B'], 'Inverts the AND result.'),
  logic('nor', 'NOR gate', ['A', 'B'], 'Inverts the OR result.'),
  logic('mux', '2:1 multiplexer', ['A', 'B', 'S'], 'Selects A or B via the select pin.'),
  logic('dff', 'D flip-flop', ['D', 'CLK'], 'Samples the data input on a rising clock edge.'),
];

export function getPart(id: string, revision: string): Part | undefined {
  return catalogue.find(part => part.id === id && part.revision === revision);
}

export function searchCatalogue(query: string, category?: Part['category']): readonly Part[] {
  const keywords = query.trim().toLowerCase().split(/\s+/);
  return catalogue.filter(part => {
    const text = [part.name, part.category, part.manufacturer, part.partNumber].join(' ').toLowerCase();
    return (!category || part.category === category) && keywords.every(keyword => text.includes(keyword));
  });
}
