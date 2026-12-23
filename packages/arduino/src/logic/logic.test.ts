import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, parseIntelHex } from '../index.js';
import { UNO, circuitOf, python, type Part, type Wire } from '../test-kit.js';
import { decodeI2c, decodeSpi, decodeUart, guessBaud, type Annotation } from './decoders.js';
import { logicCsv, logicVcd } from './export.js';
import { LogicTrace, emptyChannel, type Channel } from './trace.js';

const uno = (name: string, parts: readonly Part[] = [], wires: readonly Wire[] = []): ArduinoSimulation => {
  const hex = readFileSync(new URL(`../../examples/${name}/${name}.hex`, import.meta.url), 'utf8');
  return new ArduinoSimulation(circuitOf([['u', 'board.arduino-uno'], ...parts], wires), new Map([['u', parseIntelHex(hex, UNO.flashBytes)]]));
};

function capture(sim: ArduinoSimulation, seconds: number): LogicTrace {
  const trace = new LogicTrace();
  sim.captureLogic('u');
  for (let t = 0; t < seconds - 1e-9; t += 0.01) {
    sim.run(0.01);
    trace.append(sim.takeLogic()!, sim.time);
  }
  return trace;
}

const channel = (trace: LogicTrace, pin: string): Channel => trace.channels.get(pin) ?? emptyChannel();
const text = (list: readonly Annotation[]): string => String.fromCodePoint(...list.map((a) => a.value ?? 0));

describe('analizador lógico', () => {
  it('UART de un Arduino: velocidad y texto', () => {
    const sim = uno('eco-serie');
    const trace = new LogicTrace();
    sim.captureLogic('u');
    sim.run(0.05);
    sim.serialWrite('u', new TextEncoder().encode('hola\n'));
    sim.run(0.1);
    trace.append(sim.takeLogic()!, sim.time);
    const rx = channel(trace, 'D0');
    const tx = channel(trace, 'D1');
    expect(guessBaud(tx)).toBe(9600);
    expect(text(decodeUart(rx, 9600))).toBe('hola\n');
    expect(text(decodeUart(tx, 9600))).toContain('HOLA');
    // A otra velocidad, los bits de parada no cuadran.
    expect(decodeUart(tx, 19_200).some((a) => a.kind === 'error')).toBe(true);
  });

  it('I2C de un Arduino con un LM75: dirección, reconocimientos y datos', () => {
    const wires: Wire[] = [
      ['u', 'A4', 't', 'SDA'],
      ['u', 'A5', 't', 'SCL'],
      ['u', '5V', 't', 'VCC'],
      ['u', 'GND', 't', 'GND'],
    ];
    const trace = capture(uno('i2c-lm75', [['t', 'sensor.lm75', { temperature: 24.5 }]], wires), 0.1);
    const found = decodeI2c(channel(trace, 'A4'), channel(trace, 'A5'));
    const read = found.findIndex((a) => a.kind === 'address' && a.read === true);
    expect(found[read]).toMatchObject({ value: 0x48, ack: true });
    expect(found.slice(read + 1, read + 4)).toMatchObject([
      { kind: 'data', value: 0x18, ack: true },
      { kind: 'data', value: 0x80, ack: false },
      { kind: 'stop' },
    ]);
    // 100 kHz: un byte con su reconocimiento dura 90 µs.
    const { start = 0, end = 0 } = found[read] ?? {};
    expect((end - start) * 1e6).toBeCloseTo(90, 0);

    const alone = decodeI2c(...(['A4', 'A5'].map((p) => channel(capture(uno('i2c-lm75'), 0.1), p)) as [Channel, Channel]));
    expect(alone.find((a) => a.kind === 'address')).toMatchObject({ value: 0x48, ack: false });
  });

  it('SPI de un Arduino con un RC522: cada byte se ve una vez, también con un periférico que escucha el reloj', () => {
    const wires: Wire[] = [['u', 'D10', 'n', 'SDA'], ['u', 'D13', 'n', 'SCK'], ['u', 'D11', 'n', 'MOSI'], ['u', 'D12', 'n', 'MISO'], ['u', 'D9', 'n', 'RST'], ['u', '3V3', 'n', 'VCC'], ['u', 'GND', 'n', 'GND']];
    const trace = capture(uno('rfid-rc522', [['n', 'sensor.rfid-rc522', { present: 'tarjeta' }]], wires), 0.06);
    const [sck, mosi, miso, cs] = ['D13', 'D11', 'D12', 'D10'].map((p) => channel(trace, p)) as [Channel, Channel, Channel, Channel];
    const bytes = decodeSpi({ sck, mosi, miso, cs }, { mode: 0, lsbFirst: false });
    // El UID (y su comprobación, el XOR de los cuatro) sale de la cola FIFO del lector (dirección 0x92).
    const [out, input] = [0, 1].map((row) => bytes.filter((a) => a.row === row).map((a) => a.value));
    expect(out).toContain(0x92);
    expect(input!.join()).toContain([0xde, 0xad, 0xbe, 0xef, 0x22].join());
  });

  it('SPI de una Pico en los cuatro modos', async () => {
    for (const mode of [0, 1, 2, 3] as const) {
      const source = `from machine import SPI, Pin
cs = Pin(17, Pin.OUT, value=1)
s = SPI(0, 1000000, polarity=${mode >> 1}, phase=${mode & 1}, sck=Pin(18), mosi=Pin(19), miso=Pin(16))
cs.off()
s.write(b"SPI")
cs.on()
`;
      const trace = capture(await python('pico', source, [], [['u', 'GP19', 'u', 'GP16']]), 0.02);
      const [sck, mosi, miso, cs] = ['GP18', 'GP19', 'GP16', 'GP17'].map((p) => channel(trace, p)) as [Channel, Channel, Channel, Channel];
      const bytes = decodeSpi({ sck, mosi, miso, cs }, { mode, lsbFirst: false });
      expect(text(bytes.filter((a) => a.row === 0)), `modo ${mode}`).toBe('SPI');
      expect(text(bytes.filter((a) => a.row === 1)), `modo ${mode}`).toBe('SPI');
    }
  });

  it('PWM promediada: el circuito ve la media, pero el analizador ve los pulsos', async () => {
    const trace = capture(await python('esp32', 'from machine import PWM, Pin\nPWM(Pin(5), freq=10000, duty_u16=16384)\n'), 0.03);
    const { times, levels } = channel(trace, 'IO5');
    const i = levels.lastIndexOf(0) - 1;
    expect((times[i + 1]! - times[i]!) * 1e6).toBeCloseTo(25, 0);
    expect((times[i]! - times[i - 2]!) * 1e6).toBeCloseTo(100, 0);
  });

  it('se exporta a CSV y a VCD', () => {
    const c: Channel = { times: [0, 0.001, 0.002], levels: [0, 1, 0] };
    expect(logicCsv([['D3', c]])).toBe('tiempo_s,D3\n0.000000000,0\n0.001000000,1\n0.002000000,0\n');
    expect(logicVcd([['D3', c]])).toMatch(/\$var wire 1 ! D3 \$end[\s\S]*0!\n\$end\n#1000000\n1!\n#2000000\n0!\n$/);
  });
});
