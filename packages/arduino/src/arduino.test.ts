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
});
