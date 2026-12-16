import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, BOARDS, CosimError, HexError, parseIntelHex } from './index.js';

/**
 * Criterio de salida de la Fase 4: «LED + pulsador, serie y ADC pasan pruebas de
 * integración». Los programas son ejemplos Arduino reales (examples/*.ino) compilados con
 * avr-gcc 7.3.0 y el núcleo oficial ArduinoCore-avr 1.8.6 (engines-build/arduino-examples).
 */

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
const UNO = BOARDS['uno']!;

const hex = (name: string): string => readFileSync(new URL(`../examples/${name}/${name}.hex`, import.meta.url), 'utf8');
const flash = (name: string): Uint8Array => parseIntelHex(hex(name), UNO.flashBytes);

function schematic(parts: [string, string, Record<string, number | string | boolean>?][], wires: [string, string, string, string][]): Circuit {
  const components: ComponentInstance[] = parts.map(([id, typeId, props], i) => ({
    id,
    typeId,
    typeVersion: 1,
    ref: `${resolve(typeId)!.refPrefix}${i + 1}`,
    position: { x: 0, y: 0 },
    rotation: 0,
    flipped: false,
    props: props ?? {},
  }));
  const end = (c: string, p: string): WireEnd => ({ componentId: c, pinId: p });
  return { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
}

function lower(c: Circuit): AnalogCircuit {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(c, { resolve }), resolve, { realtime: true });
  expect(diagnostics).toEqual([]);
  return circuit;
}

const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes ?? new Uint8Array());

describe('Intel HEX', () => {
  it('lee los ejemplos compilados y detecta archivos dañados', () => {
    const image = flash('parpadeo');
    // Primer vector de reset: jmp (0x940C) en little endian.
    expect([image[0], image[1]]).toEqual([0x0c, 0x94]);
    const broken = hex('parpadeo').replace(':100000000C945C000C946E000C946E000C946E00CA', ':100000000C945C000C946E000C946E000C946E00CB');
    expect(() => parseIntelHex(broken, UNO.flashBytes)).toThrow(HexError);
    expect(() => parseIntelHex(hex('parpadeo').replace(':00000001FF', ''), UNO.flashBytes)).toThrow(/incompleto/);
    expect(() => parseIntelHex(':10000000', UNO.flashBytes)).toThrow(/Línea 1/);
  });
});

describe('co-simulación Arduino + circuito', () => {
  it('parpadeo: D13 cambia cada 500 ms (temporizador 0 y delay())', () => {
    const sim = new ArduinoSimulation(lower(schematic([['u', 'board.arduino-uno']], [])), new Map([['u', flash('parpadeo')]]));
    const states: string[] = [];
    for (const t of [0.25, 0.75, 1.25, 1.75]) {
      sim.run(t - sim.time);
      states.push(sim.snapshot().pins['u:D13'] ?? '?');
    }
    expect(states).toEqual(['high', 'low', 'high', 'low']);
  });

  it('LED + pulsador: el LED externo se enciende solo con el pulsador y se avisa por serie', () => {
    // D2 —pulsador— GND (pull-up interna); D13 — 220 Ω — LED rojo — GND.
    const circuit = lower(
      schematic(
        [['u', 'board.arduino-uno'], ['sw', 'electromechanical.pushbutton'], ['r', 'passive.resistor', { resistance: 220 }], ['led', 'semiconductor.led', { color: 'rojo' }]],
        [['u', 'D2', 'sw', '1'], ['sw', '2', 'u', 'GND'], ['u', 'D13', 'r', '1'], ['r', '2', 'led', 'A'], ['led', 'K', 'u', 'GND']],
      ),
    );
    const sim = new ArduinoSimulation(circuit, new Map([['u', flash('pulsador')]]));
    sim.run(0.1);
    sim.snapshot();
    sim.run(0.05);
    let s = sim.snapshot();
    expect(s.pins['u:D2']).toBe('pullup');
    expect(s.pins['u:D13']).toBe('low');
    expect(s.diodeCurrents['led']!).toBeLessThan(1e-9);

    sim.setClosed('sw', true);
    sim.run(0.05);
    sim.snapshot(); // descarta la transición
    sim.run(0.05);
    s = sim.snapshot();
    expect(s.pins['u:D13']).toBe('high');
    // (5 V − Vf ≈ 1,8 V) / (220 Ω + 25 Ω del pin) ≈ 13 mA
    expect(s.diodeCurrents['led']!).toBeGreaterThan(11e-3);
    expect(s.diodeCurrents['led']!).toBeLessThan(14e-3);

    sim.setClosed('sw', false);
    sim.run(0.05);
    expect(sim.snapshot().pins['u:D13']).toBe('low');
    expect(text(sim.takeSerial().get('u'))).toBe('pulsado\r\nsuelto\r\n');
  });

  it('puerto serie: el eco devuelve en mayúsculas lo recibido a 9600 baudios', () => {
    const sim = new ArduinoSimulation(lower(schematic([['u', 'board.arduino-uno']], [])), new Map([['u', flash('eco-serie')]]));
    sim.run(0.05);
    expect(text(sim.takeSerial().get('u'))).toBe('Listo\r\n');
    sim.serialWrite('u', new TextEncoder().encode('hola, Arduino'));
    // 13 caracteres a 9600 baudios (10 bits cada uno) tardan unos 14 ms en llegar.
    sim.run(0.05);
    expect(text(sim.takeSerial().get('u'))).toBe('HOLA, ARDUINO');
  });

  it('conversor analógico: el potenciómetro en A0 da la lectura esperada y regula el PWM de D9', () => {
    // 5 V — potenciómetro 10 kΩ — GND, cursor a A0. D9 — 220 Ω — LED — GND.
    const circuit = lower(
      schematic(
        [['u', 'board.arduino-uno'], ['pot', 'passive.potentiometer', { resistance: 10_000, position: 25 }], ['r', 'passive.resistor', { resistance: 220 }], ['led', 'semiconductor.led', { color: 'rojo' }]],
        [['u', '5V', 'pot', '2'], ['pot', '1', 'u', 'GND'], ['pot', 'W', 'u', 'A0'], ['u', 'D9', 'r', '1'], ['r', '2', 'led', 'A'], ['led', 'K', 'u', 'GND2']],
      ),
    );
    const sim = new ArduinoSimulation(circuit, new Map([['u', flash('lectura-analogica')]]));
    const readings = (): number[] =>
      text(sim.takeSerial().get('u'))
        .split('\r\n')
        .filter((l) => l !== '')
        .map(Number);

    sim.run(0.35);
    // Cursor al 25 % desde el pin 1 (GND): 1,25 V -> 1023·0,25 = 255.
    expect(readings().every((v) => Math.abs(v - 255) <= 1)).toBe(true);

    sim.setPosition('pot', 1);
    sim.run(0.25);
    expect(readings().at(-1)).toBe(1023);
    sim.snapshot();
    sim.run(0.1);
    const full = sim.snapshot().diodeCurrents['led']!;

    sim.setPosition('pot', 0.5);
    sim.run(0.25);
    expect(Math.abs((readings().at(-1) ?? 0) - 511)).toBeLessThanOrEqual(1);
    sim.snapshot();
    sim.run(0.1);
    const half = sim.snapshot().diodeCurrents['led']!;
    // analogWrite(127): ciclo de trabajo 127/255; la corriente media del LED es proporcional.
    expect(half / full).toBeGreaterThan(0.45);
    expect(half / full).toBeLessThan(0.55);
  });

  it('una placa sin programa o desconocida se rechaza con un mensaje claro', () => {
    const circuit = lower(schematic([['u', 'board.arduino-uno']], []));
    expect(() => new ArduinoSimulation(circuit, new Map())).toThrow(CosimError);
    expect(() => new ArduinoSimulation(circuit, new Map())).toThrow(/no tiene programa/);
  });

  const lines = (sim: ArduinoSimulation): string[] => text(sim.takeSerial().get('u')).split('\r\n').filter((l) => l !== '');

  it('I2C: el programa lee el LM75 por Wire y sigue los cambios de temperatura en pasos de 0,5 °C', () => {
    const parts: [string, string, Record<string, number | string | boolean>?][] = [['u', 'board.arduino-uno'], ['t', 'sensor.lm75', { temperature: 24.3 }]];
    const wires: [string, string, string, string][] = [['u', '5V', 't', 'VCC'], ['t', 'GND', 'u', 'GND'], ['u', 'A4', 't', 'SDA'], ['u', 'A5', 't', 'SCL']];
    const sim = new ArduinoSimulation(lower(schematic(parts, wires)), new Map([['u', flash('i2c-lm75')]]));
    sim.run(0.3);
    expect(lines(sim)).toEqual(['Temperatura: 24.5 C']);
    sim.setSensor('t', -7.2);
    sim.run(0.5);
    expect(lines(sim)).toEqual(['Temperatura: -7.0 C']);
  });

  it('I2C: sin alimentación, con SDA y SCL cambiados o con otra dirección, el sensor no responde', () => {
    const cases: [string, string, string, string][][] = [
      [['t', 'GND', 'u', 'GND'], ['u', 'A4', 't', 'SDA'], ['u', 'A5', 't', 'SCL']],
      [['u', '5V', 't', 'VCC'], ['t', 'GND', 'u', 'GND'], ['u', 'A5', 't', 'SDA'], ['u', 'A4', 't', 'SCL']],
    ];
    for (const wires of cases) {
      const sim = new ArduinoSimulation(lower(schematic([['u', 'board.arduino-uno'], ['t', 'sensor.lm75']], wires)), new Map([['u', flash('i2c-lm75')]]));
      sim.run(0.3);
      expect(lines(sim)).toEqual(['Sin respuesta del sensor']);
    }
    const wires: [string, string, string, string][] = [['u', '5V', 't', 'VCC'], ['t', 'GND', 'u', 'GND'], ['u', 'A4', 't', 'SDA'], ['u', 'A5', 't', 'SCL']];
    const sim = new ArduinoSimulation(lower(schematic([['u', 'board.arduino-uno'], ['t', 'sensor.lm75', { address: '0x49' }]], wires)), new Map([['u', flash('i2c-lm75')]]));
    sim.run(0.3);
    expect(lines(sim)).toEqual(['Sin respuesta del sensor']);
  });

  it('sensor de luz: la LDR en un divisor hacia A0 cambia la lectura con la iluminación', () => {
    // 5 V — 10 kΩ — A0 — LDR — GND: más luz, menos resistencia, menos tensión en A0.
    const circuit = lower(
      schematic(
        [['u', 'board.arduino-uno'], ['r', 'passive.resistor', { resistance: 10_000 }], ['ldr', 'sensor.ldr', { lux: 10 }]],
        [['u', '5V', 'r', '1'], ['r', '2', 'u', 'A0'], ['u', 'A0', 'ldr', '1'], ['ldr', '2', 'u', 'GND']],
      ),
    );
    const sim = new ArduinoSimulation(circuit, new Map([['u', flash('lectura-analogica')]]));
    sim.run(0.15);
    // A 10 lx la LDR vale 20 kΩ: 5·20/30 = 3,33 V -> 682.
    expect(Math.abs(Number(lines(sim).at(-1)) - 682)).toBeLessThanOrEqual(1);
    sim.setSensor('ldr', 1000);
    sim.run(0.25);
    // A 1000 lx: 20 kΩ·100^(−0,7) = 0,796 kΩ -> 5·0,796/10,796 = 0,369 V -> 75.
    expect(Math.abs(Number(lines(sim).at(-1)) - 75)).toBeLessThanOrEqual(1);
  });

  it('motor por PWM con un NPN: la velocidad media sube con el ciclo de trabajo', () => {
    // D9 — 1 kΩ — base; 5 V — motor — colector; emisor a GND; diodo de libre circulación.
    const circuit = lower(
      schematic(
        [['u', 'board.arduino-uno'], ['rb', 'passive.resistor', { resistance: 1000 }], ['q', 'semiconductor.npn'], ['m', 'actuator.dc-motor'], ['d', 'semiconductor.diode', { model: '1N4007' }]],
        [['u', 'D9', 'rb', '1'], ['rb', '2', 'q', 'B'], ['q', 'E', 'u', 'GND'], ['u', '5V', 'm', '+'], ['m', '-', 'q', 'C'], ['d', 'A', 'q', 'C'], ['d', 'K', 'u', '5V']],
      ),
    );
    const sim = new ArduinoSimulation(circuit, new Map([['u', flash('pwm-niveles')]]));
    const rpm: number[] = [];
    // Cada nivel dura 0,5 s; se mide la media de los últimos 0,1 s de cada uno.
    for (let level = 0; level < 5; level++) {
      sim.run(level * 0.5 + 0.4 - sim.time);
      sim.snapshot();
      sim.run(0.1);
      rpm.push(sim.snapshot().indicators['m']!);
    }
    expect(rpm[0]).toBeLessThan(10);
    for (let i = 1; i < 5; i++) expect(rpm[i]!).toBeGreaterThan(rpm[i - 1]! + 500);
    // A tope, el motor recibe 5 V menos la Vce de saturación: algo menos de las 7960 rpm sin carga.
    expect(rpm[4]!).toBeGreaterThan(6500);
    expect(rpm[4]!).toBeLessThan(7960);
  }, 60_000);
});
