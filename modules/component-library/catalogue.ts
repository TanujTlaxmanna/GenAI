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
  role: 'passive' | 'positive' | 'negative' | 'anode' | 'cathode' | 'ground';
  required: boolean;
};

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
  symbol: 'resistor' | 'led' | 'diode' | 'source' | 'ground';
  pins: readonly Pin[];
  parameters: Readonly<Record<string, { label: string; unit: string; defaultValue: number }>>;
  electricalSpecifications: readonly { quantity: string; value: number; unit: string; conditions: string; source: string }[];
  compatibleBoards: readonly string[];
  requiredLibraries: readonly string[];
  verification: 'datasheet-reviewed' | 'ideal-model';
  simulation: { status: 'planned'; model: null; limitation: string };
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
const noSimulation = {
  status: 'planned', model: null, limitation: 'Catalogue placement and static connectivity only.',
} as const;
const noBoardRequirements = { compatibleBoards: [], requiredLibraries: [] } as const;

export const catalogue: readonly Part[] = [
  {
    id: 'yageo-cfr25-1k', revision, name: '1 kΩ resistor', category: 'Passive components',
    manufacturer: 'YAGEO', partNumber: 'CFR-25JB-52-1K', datasheet: resistorDatasheet,
    description: 'Axial carbon film resistor. A different resistance entered in the editor is an authored substitution.',
    package: 'Axial through-hole', prefix: 'R', symbol: 'resistor', pins: passivePins,
    parameters: { resistance: { label: 'Resistance', unit: 'Ω', defaultValue: 1000 } },
    electricalSpecifications: [{ quantity: 'Nominal resistance', value: 1000, unit: 'Ω', conditions: '1K ordering code', source: resistorDatasheet }],
    verification: 'datasheet-reviewed', simulation: noSimulation, ...noBoardRequirements,
  },
  {
    id: 'kingbright-wp7113id', revision, name: 'Red LED', category: 'Outputs and actuators',
    manufacturer: 'Kingbright', partNumber: 'WP7113ID', datasheet: ledDatasheet,
    description: 'Red diffused through-hole indicator. The package drawing identifies anode and cathode.',
    package: 'T-1¾ (5 mm)', prefix: 'D', symbol: 'led', pins: diodePins,
    parameters: {}, electricalSpecifications: [],
    verification: 'datasheet-reviewed', simulation: noSimulation, ...noBoardRequirements,
  },
  {
    id: 'nexperia-1n4148', revision, name: 'Signal diode', category: 'Active components',
    manufacturer: 'Nexperia', partNumber: '1N4148', datasheet: diodeDatasheet,
    description: 'Axial high-speed switching diode with a marked cathode.',
    package: 'SOD27 (DO-35)', prefix: 'D', symbol: 'diode', pins: diodePins,
    parameters: {}, electricalSpecifications: [],
    verification: 'datasheet-reviewed', simulation: noSimulation, ...noBoardRequirements,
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
    verification: 'ideal-model', simulation: noSimulation, ...noBoardRequirements,
  },
  {
    id: 'reference-ground', revision, name: 'Ground', category: 'Power and energy',
    manufacturer: null, partNumber: null, datasheet: null,
    description: 'Reference symbol. Every ground symbol in the circuit denotes the same electrical net.',
    package: null, prefix: 'GND', symbol: 'ground',
    pins: [{ id: 'gnd', name: 'Ground', pad: null, role: 'ground', required: true }],
    parameters: {}, electricalSpecifications: [],
    verification: 'ideal-model', simulation: noSimulation, ...noBoardRequirements,
  },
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
