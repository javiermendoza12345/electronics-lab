import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, BOARDS, parseIntelHex, type PixelScreen, STEPPER_HALF_STEPS } from './index.js';

/**
 * Periféricos de Arduino con sketches reales (examples/*.ino, compilados con
 * engines-build/arduino-examples/build.sh): el protocolo de cada uno se decodifica con la
 * temporización exacta de la CPU.
 */

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
const UNO = BOARDS['uno']!;
const flash = (name: string): Uint8Array => parseIntelHex(readFileSync(new URL(`../examples/${name}/${name}.hex`, import.meta.url), 'utf8'), UNO.flashBytes);

type Part = [string, string, Record<string, number | string | boolean>?];
type Wire = [string, string, string, string];

function simulate(parts: Part[], wires: Wire[], sketch: string): ArduinoSimulation {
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
  const circuit: Circuit = { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
  const lowered: { circuit: AnalogCircuit; diagnostics: readonly unknown[] } = lowerToAnalog(buildNetlist(circuit, { resolve }), resolve, { realtime: true });
  expect(lowered.diagnostics).toEqual([]);
  return new ArduinoSimulation(lowered.circuit, new Map([['u', flash(sketch)]]));
}

const power = (id: string): Wire[] => [
  ['u', '5V', id, 'VCC'],
  ['u', 'GND', id, 'GND'],
];
const lines = (sim: ArduinoSimulation): string[] => new TextDecoder().decode(sim.takeSerial().get('u') ?? new Uint8Array()).split('\r\n').filter((l) => l !== '');

describe('periféricos de Arduino', { timeout: 20_000 }, () => {
  it('servo: el ángulo sigue al ancho del pulso de SIG', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['m', 'actuator.servo']], [...power('m'), ['u', 'D9', 'm', 'SIG']], 'servo-barrido');
    sim.run(0.3);
    expect(sim.snapshot().devices['m']?.angle).toBeLessThan(2);
    sim.run(1);
    expect(sim.snapshot().devices['m']?.angle).toBeGreaterThan(55);
    expect(sim.snapshot().devices['m']?.angle).toBeLessThan(65);
  });

  it('servo: sin conectar SIG se queda donde estaba', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['m', 'actuator.servo']], power('m'), 'servo-barrido');
    sim.run(1.3);
    expect(sim.snapshot().devices['m']?.angle).toBe(90);
  });

  it('paso a paso: medio paso cada 2 ms hace girar el eje y enciende las bobinas por turnos', () => {
    const wires: Wire[] = [...power('m'), ['u', 'D8', 'm', 'IN1'], ['u', 'D9', 'm', 'IN2'], ['u', 'D10', 'm', 'IN3'], ['u', 'D11', 'm', 'IN4']];
    const sim = simulate([['u', 'board.arduino-uno'], ['m', 'actuator.stepper']], wires, 'paso-a-paso');
    sim.run(1);
    const d = sim.snapshot().devices['m'];
    // ≈ 490 medios pasos en 1 s (2 ms más el tiempo de cada digitalWrite).
    const expected = (490 * 360) / STEPPER_HALF_STEPS;
    expect(d?.angle).toBeGreaterThan(expected * 0.85);
    expect(d?.angle).toBeLessThan(expected * 1.05);
    expect(d?.coils?.filter(Boolean).length).toBeGreaterThanOrEqual(1);
    // Con las entradas en orden inverso (IN4…IN1) gira al revés.
    const reversed: Wire[] = [...power('m'), ['u', 'D8', 'm', 'IN4'], ['u', 'D9', 'm', 'IN3'], ['u', 'D10', 'm', 'IN2'], ['u', 'D11', 'm', 'IN1']];
    const back = simulate([['u', 'board.arduino-uno'], ['m', 'actuator.stepper']], reversed, 'paso-a-paso');
    back.run(1);
    expect(back.snapshot().devices['m']?.angle).toBeCloseTo(-(d?.angle ?? 0), 0);
  });

  it('HC-SR04: pulseIn mide el eco y sigue los cambios de distancia', () => {
    const wires: Wire[] = [...power('s'), ['u', 'D9', 's', 'TRIG'], ['u', 'D10', 's', 'ECHO']];
    const sim = simulate([['u', 'board.arduino-uno'], ['s', 'sensor.ultrasonic', { distance: 50 }]], wires, 'distancia-ultrasonidos');
    sim.run(0.15);
    expect(lines(sim)).toEqual(['Distancia: 50 cm']);
    sim.setSensor('s', 123);
    sim.run(0.4);
    expect(lines(sim).at(-1)).toBe('Distancia: 123 cm');
  });

  it('HC-SR04: sin ECHO conectado no llega eco', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['s', 'sensor.ultrasonic']], [...power('s'), ['u', 'D9', 's', 'TRIG']], 'distancia-ultrasonidos');
    sim.run(0.15);
    expect(lines(sim)).toEqual(['Sin eco']);
  });

  it('DHT11: la trama de 40 bits llega con su suma de control y sigue los mandos', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['d', 'sensor.dht11', { temperature: 23, humidity: 61 }]], [...power('d'), ['u', 'D2', 'd', 'DATA']], 'dht11-serie');
    sim.run(0.3);
    expect(lines(sim)).toEqual(['Humedad: 61 %  Temperatura: 23 C']);
    sim.setSensor('d:t', 31);
    sim.setSensor('d:h', 40);
    sim.run(1);
    expect(lines(sim)).toEqual(['Humedad: 40 %  Temperatura: 31 C']);
  });

  it('DHT11: sin el sensor en el pin, la lectura falla', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['d', 'sensor.dht11']], [...power('d'), ['u', 'D3', 'd', 'DATA']], 'dht11-serie');
    sim.run(0.3);
    expect(lines(sim)).toEqual(['Error de lectura']);
  });

  it('DHT22: décimas y temperaturas bajo cero, leídas con la biblioteca DHT', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['d', 'sensor.dht22', { temperature: 23.4, humidity: 61.7 }]], [...power('d'), ['u', 'D2', 'd', 'DATA']], 'dht22-serie');
    sim.run(1);
    expect(lines(sim)).toEqual(['Humedad: 61.7 %  Temperatura: 23.4 C']);
    sim.setSensor('d:t', -12.5);
    sim.setSensor('d:h', 100);
    sim.run(2);
    expect(lines(sim)).toEqual(['Humedad: 100.0 %  Temperatura: -12.5 C']);
  });

  const nemaParts = (volts: number): Part[] => [['u', 'board.arduino-uno'], ['m', 'actuator.stepper-a4988'], ['v', 'power.dc-voltage', { voltage: volts }]];
  const nemaWires: Wire[] = [...power('m'), ['u', 'D3', 'm', 'STEP'], ['u', 'D4', 'm', 'DIR'], ['u', 'D5', 'm', 'EN'], ['v', '+', 'm', 'VMOT'], ['v', '-', 'u', 'GND']];

  it('NEMA 17 con A4988: una vuelta exacta de 200 pasos y otra de regreso', () => {
    const sim = simulate(nemaParts(12), nemaWires, 'nema17-a4988');
    sim.run(0.8);
    expect(sim.snapshot().devices['m']).toMatchObject({ angle: expect.closeTo(360, 6), microsteps: 1 });
    sim.run(1.1);
    expect(sim.snapshot().devices['m']?.angle).toBeCloseTo(0, 6);
  });

  it('NEMA 17 con A4988: MS1–MS3 a 5 V dan 1/16 de paso', () => {
    const sim = simulate(nemaParts(12), [...nemaWires, ...['MS1', 'MS2', 'MS3'].map((p): Wire => ['u', '5V', 'm', p])], 'nema17-a4988');
    sim.run(0.8);
    expect(sim.snapshot().devices['m']).toMatchObject({ angle: expect.closeTo(360 / 16, 6), microsteps: 16 });
  });

  it('NEMA 17 con A4988: sin tensión suficiente o con EN en alto no se mueve', () => {
    const low = simulate(nemaParts(5), nemaWires, 'nema17-a4988');
    low.run(0.8);
    expect(low.snapshot().devices['m']).toMatchObject({ angle: 0, idle: 'vmot' });
    const off = simulate(nemaParts(12), [...nemaWires.filter((w) => w[3] !== 'EN'), ['u', '5V', 'm', 'EN']], 'nema17-a4988');
    off.run(0.8);
    expect(off.snapshot().devices['m']).toMatchObject({ angle: 0, idle: 'disabled' });
  });

  it('OLED SSD1306: las bibliotecas de Adafruit dibujan derecho y en su sitio', () => {
    const wires: Wire[] = [...power('o'), ['u', 'A4', 'o', 'SDA'], ['u', 'A5', 'o', 'SCL']];
    const sim = simulate([['u', 'board.arduino-uno'], ['o', 'display.oled-ssd1306']], wires, 'oled-ssd1306');
    sim.run(1.3);
    const screen = sim.snapshot().devices['o']?.screen as PixelScreen;
    const lit = (x: number, y: number): boolean => ((screen.bits[(y * 128 + x) >> 3] ?? 0) & (0x80 >> (x & 7))) !== 0;
    // Marco redondeado: lados encendidos y esquinas apagadas.
    expect([lit(64, 0), lit(64, 63), lit(0, 32), lit(127, 32)]).toEqual([true, true, true, true]);
    expect([lit(0, 0), lit(127, 63), lit(64, 48)]).toEqual([false, false, false]);
    // La barra avanza de izquierda a derecha, abajo: 108 puntos en 10 s.
    const bar = Array.from({ length: 108 }, (_, i) => lit(10 + i, 54));
    const filled = bar.lastIndexOf(true) + 1;
    expect(filled).toBeGreaterThanOrEqual(11);
    expect(filled).toBeLessThanOrEqual(14);
    expect(bar.slice(0, filled).every(Boolean)).toBe(true);
    // La «E» de «Electronics Lab» (x 10, y 8) tiene el palo a la izquierda.
    expect(['#####', '#    ', '#    ', '#### ', '#    ', '#    ', '#####']).toEqual(Array.from({ length: 7 }, (_, y) => Array.from({ length: 5 }, (_, x) => (lit(10 + x, 8 + y) ? '#' : ' ')).join('')));
    // Con otra dirección no recibe nada: queda en negro.
    const other = simulate([['u', 'board.arduino-uno'], ['o', 'display.oled-ssd1306', { address: '0x3D' }]], wires, 'oled-ssd1306');
    other.run(0.5);
    expect(other.snapshot().devices['o']?.screen?.bits.some((b) => b !== 0)).toBe(false);
  });

  it('LCD 16×2 I2C: muestra el texto enviado por el PCF8574 en modo de 4 bits', () => {
    const wires: Wire[] = [['u', '5V', 'l', 'VCC'], ['u', 'GND', 'l', 'GND'], ['u', 'A4', 'l', 'SDA'], ['u', 'A5', 'l', 'SCL']];
    const sim = simulate([['u', 'board.arduino-uno'], ['l', 'display.lcd-i2c']], wires, 'lcd-i2c');
    sim.run(1.3);
    const d = sim.snapshot().devices['l'];
    expect(d?.backlight).toBe(true);
    expect(d?.lines).toEqual(['Hola, mundo!    ', 'Segundos: 1     ']);
    // Con otra dirección la pantalla no recibe nada.
    const other = simulate([['u', 'board.arduino-uno'], ['l', 'display.lcd-i2c', { address: '0x3F' }]], wires, 'lcd-i2c');
    other.run(0.5);
    expect(other.snapshot().devices['l']?.lines?.join('').trim()).toBe('');
  });

  it('WS2812: decodifica los 24 bits de cada LED en orden verde, rojo, azul', () => {
    const sim = simulate([['u', 'board.arduino-uno'], ['t', 'display.ws2812-strip', { count: 8 }]], [['u', '5V', 't', 'VCC'], ['u', 'GND', 't', 'GND'], ['u', 'D6', 't', 'DIN']], 'tira-ws2812');
    sim.run(0.1);
    expect(sim.snapshot().devices['t']?.pixels).toEqual(['#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#8000ff', '#ff0080']);
    sim.run(0.5);
    expect(sim.snapshot().devices['t']?.pixels?.[0]).toBe('#ff8000');
  });
});
