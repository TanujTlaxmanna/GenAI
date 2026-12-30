export const lessons = [
  { id: 'cad-basics', subject: '3D CAD', title: 'Model a spacer', projectType: '3d',
    steps: ['Open a 3D design and add a cylinder.', 'Set its diameter to 20 mm and height to 8 mm.',
      'Change the view to inspect the top and side. Save and reopen the design to check the dimensions.'] },
  { id: 'circuit-basics', subject: 'Circuits', title: 'Wire an LED with a resistor', projectType: 'circuit',
    steps: ['Add a battery, resistor and LED in a Circuit design.',
      'Connect the battery positive terminal to the resistor, then the resistor to the LED anode.',
      'Connect the cathode back to battery negative. Inspect connectivity before powering any physical circuit.'] },
] as const;
