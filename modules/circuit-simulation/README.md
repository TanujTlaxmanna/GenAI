# Checkpoint 2 circuit simulation

The electronics preview exposes the simulation and firmware tabs. From the repository root, install with `pnpm install --frozen-lockfile --ignore-scripts`, then run `pnpm --filter @engineering-platform/electronics dev`. A platform host enables circuit calculations with the existing `canSimulate` capability.

## Simulation

1. Build the circuit in Breadboard or Schematic. Both views use the same connectivity graph. For an analog circuit, connect a ground and at least one DC voltage source. For a digital circuit, use the ideal logic devices or ground.
2. Open **Simulation** and choose DC, transient, AC or digital. Choose up to six probes. By default the runner shows the first three nets. For AC, select the DC source that should drive the 1 V small signal.
3. Start the run. Pause and resume pause computation between worker chunks. Stop keeps already received samples, and Reset clears the run. Playback speed controls worker pacing. It leaves the solver timestep, source values and result timestamps intact.
4. Download CSV for the calculated voltage, phase or logic samples. An incomplete run exports its partial data with the run state in the filename. The CSV uses linear magnitudes in volts, phases in degrees, seconds or hertz for the independent axis, and four-state logic values.

| Analysis | Implemented model |
| --- | --- |
| DC operating point | Modified nodal analysis for ideal voltages and resistors, open capacitors, and piecewise-linear diodes. |
| Transient | Ideal voltage step from 0 V, zero initial capacitor voltage, fixed-step backward Euler. |
| AC | Log-spaced sweep and complex solution. The selected source has a 1 V amplitude. Other ideal sources are AC shorts. Diodes use the slope from the DC operating point. |
| Digital | Ideal four-state logic levels, periodic clock events, NOT/AND/NAND/OR/NOR/XOR, 2:1 mux and rising-edge D flip-flop. Contradictory drivers resolve to X. Undriven nets resolve to Z. |

Applied part symbols are interactive. The LED and diode models are generic simplified models with no matching guarantee to the corresponding manufacturer’s device. Angular phase is undefined for a zero-magnitude response and should be ignored there. Analog runs reject unsupported devices, missing reference nodes, ill-conditioned systems and nonconvergence. Digital runs have no propagation delay, setup/hold timing, voltage thresholds or mixed-signal bridge. A sampled waveform can miss very narrow transitions.

The dedicated browser worker identifies runs by source revision and run ID, sequences responses and transfers typed sample buffers. Analog runs are limited to 48 unknowns. Digital runs limit component count to 96, net count to 128 and clock events to 8192. Both limit output to 601 samples. Runtime state and generated samples stay out of stored project sections.

## Trusted local firmware and host integration

The Firmware tab uses Monaco on desktop and a text editor for touch devices. It opens and exports versioned Uno R3 sketch bundles with a main file and up to 15 C/C++ or header files. Syntax highlighting and basic editor suggestions are available on desktop. Arduino semantic diagnostics come from the real compiler. The preview keeps edits in memory until a bundle is downloaded.

Install [Arduino CLI 1.3.1](https://github.com/arduino/arduino-cli/releases/tag/v1.3.1), then use the approved Uno profile.

```powershell
arduino-cli core update-index
arduino-cli core install arduino:avr@1.8.6
node modules/firmware-compiler/build.mjs --trusted-local-source uno-sketch.json firmware.hex
```

Run the command for source you trust. Use `ARDUINO_CLI` to select an already installed executable. The command uses the pinned Uno R3 FQBN, stages only validated flat source files, limits build time and output, prints real diagnostics and writes a checksum-validated Intel HEX file. Open that HEX in the Firmware tab, choose GPIO probes and run the isolated AVR8js emulator. Logic levels are sampled from the Uno’s emulated CPU and port model. GPIO and delay timing have reference fixtures. Serial, ADC, board-to-circuit co-simulation and hardware upload are outside this runner.

For hosted builds, [the proposed platform compile routes](../../docs/api/api-contracts.md#35-firmware-compilation-sandbox-contract-person-2--person-3-cp-2) remain the contract. Person 2 exports `createCompileAdapter` and the workspace accepts it as `compileAdapter`. The host supplies its authenticated API transport and authorized HEX retrieval. Shared routes, sandbox provisioning, access checks, job persistence and a firmware section save adapter require Person 3’s Gate 2 integration. Never expose the trusted local command as an HTTP compiler for user-supplied requests.

## Verification

- Run `pnpm --filter @engineering-platform/electronics test` and `pnpm --filter @engineering-platform/electronics test:e2e`.
- Set `ARDUINO_CLI` to enable the basic compile, compiler-error and emulated Blink fixture. The CLI must have Uno AVR core 1.8.6 installed.
- For an independent linear analog reference, install `lcapy==1.26` and `sympy==1.14.0` in a separate Python environment and set `LCAPY_PYTHON` to its interpreter when running tests. The reference is development-only.
