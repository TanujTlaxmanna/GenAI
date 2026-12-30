export const uno = {
  id: 'arduino-uno-r3',
  revision: '1.0.0',
  label: 'Arduino Uno R3',
  fqbn: 'arduino:avr:uno',
  mcu: 'ATmega328P',
  clockHz: 16000000,
  flashBytes: 32768,
  package: 'arduino:avr',
  coreVersion: '1.8.6',
  cliVersion: '1.3.1',
  datasheet: 'https://docs.arduino.cc/hardware/uno-rev3/',
  format: 'intel-hex',
  pins: [
    ['D0', 'D', 0], ['D1', 'D', 1], ['D2', 'D', 2], ['D3', 'D', 3],
    ['D4', 'D', 4], ['D5', 'D', 5], ['D6', 'D', 6], ['D7', 'D', 7],
    ['D8', 'B', 0], ['D9', 'B', 1], ['D10', 'B', 2], ['D11', 'B', 3],
    ['D12', 'B', 4], ['D13', 'B', 5],
    ['A0', 'C', 0], ['A1', 'C', 1], ['A2', 'C', 2], ['A3', 'C', 3], ['A4', 'C', 4], ['A5', 'C', 5],
  ],
} as const;

export const boardProfiles = [uno] as const;
export const unoExamples = {
  blink: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(25);
  digitalWrite(LED_BUILTIN, LOW);
  delay(25);
}
`,
};
