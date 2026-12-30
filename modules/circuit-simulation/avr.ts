import {
  avrInstruction, AVRIOPort, AVRTimer, CPU, PinState, portBConfig, portCConfig, portDConfig,
  timer0Config, timer1Config, timer2Config,
} from 'avr8js';
import { uno } from '../embedded-ide/boards';
import { parseIntelHex } from '../embedded-ide/intel-hex';
import { logic } from './digital';
import { defaultFirmwareProbes, maximumProbes, requireRange, validateSamples, type FirmwareRequest, type Session } from './session';

export function createFirmwareSession(request: FirmwareRequest): Session {
  if (request.boardId !== uno.id) throw new Error('This emulator supports only the Arduino Uno R3.');
  const count = validateSamples(request.samples);
  const duration = requireRange(request.duration, 0.001, 2, 'Firmware duration');
  const program = parseIntelHex(request.hex, uno.flashBytes);
  const cpu = new CPU(program);
  const ports = { B: new AVRIOPort(cpu, portBConfig), C: new AVRIOPort(cpu, portCConfig), D: new AVRIOPort(cpu, portDConfig) };
  new AVRTimer(cpu, timer0Config);
  new AVRTimer(cpu, timer1Config);
  new AVRTimer(cpu, timer2Config);
  const selected = [...new Set(request.pinIds ?? defaultFirmwareProbes)];
  const pins = uno.pins.filter(([pin]) => selected.includes(pin));
  if (!pins.length || pins.length > maximumProbes || pins.length !== selected.length) {
    throw new Error('Select one to six valid Uno GPIO pins.');
  }
  let index = 0;
  return {
    axis: 'seconds', engine: 'AVR8js 0.21.1 · ATmega328P',
    signals: pins.map(([pin]) => ({ id: pin, name: pin === 'D13' ? 'D13 · built-in LED' : pin, unit: 'logic' })),
    notes: ['CPU, GPIO and timers are emulated in the browser. Unconfigured GPIO appears as Z.',
      'Standalone firmware trace. Serial, external circuitry, analog inputs and hardware upload are unavailable in this runner.'],
    total: count,
    next() {
      const target = Math.floor(uno.clockHz * duration * index++ / (count - 1));
      while (cpu.cycles < target) {
        if (cpu.pc >= program.length || program[cpu.pc] === 0xffff) {
          throw new Error('Execution reached unprogrammed flash. Verify that the image targets the Uno R3.');
        }
        avrInstruction(cpu);
        cpu.tick();
      }
      return {
        x: cpu.cycles / uno.clockHz,
        values: pins.map(([, port, bit]) => {
          const state = ports[port].pinState(bit);
          return state === PinState.High ? logic.high : state === PinState.Low ? logic.low : logic.highImpedance;
        }),
      };
    },
  };
}
