import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, parseIntelHex, type CosimOptions } from './index.js';
import { circuitOf, serialText, UNO, type Part, type Wire } from './test-kit.js';

/** Módulos de Arduino con sketches reales y las bibliotecas habituales de cada uno (Keypad, OneWire, RTClib, MFRC522…). */

function uno(sketch: string, parts: readonly Part[], wires: readonly Wire[], options?: CosimOptions): ArduinoSimulation {
  const hex = readFileSync(new URL(`../examples/${sketch}/${sketch}.hex`, import.meta.url), 'utf8');
  return new ArduinoSimulation(circuitOf([['u', 'board.arduino-uno'], ...parts], wires), new Map([['u', parseIntelHex(hex, UNO.flashBytes)]]), options);
}

const power = (id: string, vcc = '5V'): Wire[] => [
  ['u', vcc, id, 'VCC'],
  ['u', 'GND', id, 'GND'],
];
const lines = (sim: ArduinoSimulation): string[] => serialText(sim).split('\r\n').filter((l) => l !== '');

describe('módulos de Arduino', { timeout: 30_000 }, () => {
  it('L298N: el motor gira en los dos sentidos, más deprisa con más PWM, y frena', () => {
    const parts: Part[] = [['l', 'actuator.motor-driver-l298n'], ['m', 'actuator.dc-motor'], ['b', 'power.dc-voltage', { voltage: 12 }]];
    const wires: Wire[] = [['u', 'D9', 'l', 'ENA'], ['u', 'D8', 'l', 'IN1'], ['u', 'D7', 'l', 'IN2'], ['u', 'GND', 'l', 'GND'], ['b', '+', 'l', 'VS'], ['b', '-', 'l', 'GND'], ['l', 'OUT1', 'm', '+'], ['l', 'OUT2', 'm', '-']];
    const sim = uno('motor-l298n', parts, wires);
    const rpm = (seconds: number): number => {
      sim.run(seconds);
      return sim.snapshot().indicators['m'] ?? 0;
    };
    const slow = rpm(0.14);
    rpm(1.1);
    const fast = rpm(0.1);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow * 1.5);
    // Frenar disipa la energía en el bobinado: en medio segundo pierde la mayor parte de la velocidad.
    expect(sim.snapshot().devices['l']?.bridges).toEqual(['forward', 'brake']);
    rpm(0.4);
    expect(sim.snapshot().devices['l']?.bridges?.[0]).toBe('brake');
    expect(rpm(0.05)).toBeLessThan(fast * 0.3);
    rpm(1.25);
    expect(rpm(0.1)).toBeLessThan(-slow);
    expect(lines(sim)).toEqual(['Adelante', 'Freno', 'Atras']);
  });

  it('encoder: cuenta los pasos en cada sentido y el eje pone la cuenta a cero', () => {
    const sim = uno('encoder-rotativo', [['e', 'sensor.rotary-encoder']], [...power('e'), ['u', 'D2', 'e', 'CLK'], ['u', 'D3', 'e', 'DT'], ['u', 'D4', 'e', 'SW']]);
    sim.run(0.05);
    expect(lines(sim)).toEqual(['Posicion: 0']);
    sim.setSensor('e:turn', 5);
    sim.run(0.1);
    expect(lines(sim).at(-1)).toBe('Posicion: 5');
    sim.setSensor('e:turn', -2);
    sim.run(0.15);
    expect(lines(sim).at(-1)).toBe('Posicion: -2');
    expect(sim.snapshot().devices['e']?.turns).toBe(-2);
    sim.setClosed('e:sw', true);
    sim.run(0.05);
    expect(lines(sim)).toEqual(['Posicion: 0']);
  });

  const hc595: Wire[] = [...power('r'), ['u', 'D11', 'r', 'SER'], ['u', 'D13', 'r', 'SRCLK'], ['u', 'D10', 'r', 'RCLK'], ['u', '5V', 'r', 'SRCLR']];

  it('74HC595: shiftOut enciende las salidas de una en una', () => {
    const led: Wire[] = [['r', 'QC', 'x', '1'], ['x', '2', 'd', 'A'], ['d', 'K', 'u', 'GND']];
    const sim = uno('registro-74hc595', [['r', 'digital.shift-register-74hc595'], ['x', 'passive.resistor', { resistance: 330 }], ['d', 'semiconductor.led']], [...hc595, ['r', 'OE', 'u', 'GND'], ...led]);
    const lit = (): string => (sim.snapshot().devices['r']?.outputs ?? []).map(Number).join('');
    sim.run(0.05);
    expect(lit()).toBe('10000000');
    sim.run(0.2);
    expect(lit()).toBe('00100000');
    sim.run(0.02);
    expect(sim.snapshot().diodeCurrents['d']).toBeGreaterThan(0.005);
    sim.run(0.1);
    expect(sim.snapshot().diodeCurrents['d']).toBeLessThan(0.006);
    expect(lit()).toBe('00010000');
  });

  it('74HC595: en cadena, lo que sale por QH\' entra en el siguiente con el mismo reloj', () => {
    const second: Wire[] = [...power('s'), ['r', 'QHS', 's', 'SER'], ['u', 'D13', 's', 'SRCLK'], ['u', 'D10', 's', 'RCLK']];
    const sim = uno('registro-74hc595', [['r', 'digital.shift-register-74hc595'], ['s', 'digital.shift-register-74hc595']], [...hc595, ...second]);
    sim.run(0.25);
    // El segundo registro lleva el byte anterior completo.
    expect(sim.snapshot().devices['r']?.outputs?.indexOf(true)).toBe(2);
    expect(sim.snapshot().devices['s']?.outputs?.map(Number)).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
  });

  const KEYPAD: Wire[] = [['u', 'D9', 'k', 'F1'], ['u', 'D8', 'k', 'F2'], ['u', 'D7', 'k', 'F3'], ['u', 'D6', 'k', 'F4'], ['u', 'D5', 'k', 'C1'], ['u', 'D4', 'k', 'C2'], ['u', 'D3', 'k', 'C3'], ['u', 'D2', 'k', 'C4']];

  it('teclado 4×4: la biblioteca Keypad lee cada tecla y la clave abre', () => {
    const sim = uno('teclado-4x4', [['k', 'electromechanical.keypad-4x4']], KEYPAD);
    sim.run(0.1);
    expect(lines(sim)).toEqual(['Escribe la clave y pulsa #']);
    const press = (key: string): void => {
      sim.setClosed(`k:${key}`, true);
      sim.run(0.05);
      sim.setClosed(`k:${key}`, false);
      sim.run(0.05);
    };
    for (const key of ['1-1', '1-2', '1-3', '2-1', '4-3']) press(key);
    expect(lines(sim)).toEqual(['Tecla: 1', 'Tecla: 2', 'Tecla: 3', 'Tecla: 4', 'Tecla: #', 'Abierto']);
    for (const key of ['3-4', '4-2', '4-3']) press(key);
    expect(lines(sim)).toEqual(['Tecla: C', 'Tecla: 0', 'Tecla: #', 'Clave incorrecta']);
  });

  it('MPU6050: la biblioteca de Adafruit mide la inclinación y el giro', () => {
    const wires: Wire[] = [...power('i'), ['u', 'A4', 'i', 'SDA'], ['u', 'A5', 'i', 'SCL']];
    const sim = uno('inclinacion-mpu6050', [['i', 'sensor.mpu6050', { roll: 30, pitch: -20 }]], wires);
    sim.run(0.6);
    expect(lines(sim)[0]).toBe('X: 30.0  Y: -20.0  Giro X: 0');
    sim.setSensor('i:roll', -90);
    sim.run(0.3);
    expect(lines(sim).at(-1)).toMatch(/Giro X: -(179|180)$/);
    sim.run(1);
    expect(lines(sim).at(-1)).toMatch(/^X: -90\.0 .* Giro X: -?0$/);
    // Con AD0 a 5 V cambia de dirección y el programa no lo encuentra.
    const other = uno('inclinacion-mpu6050', [['i', 'sensor.mpu6050']], [...wires, ['u', '5V', 'i', 'AD0']]);
    other.run(0.4);
    expect(lines(other)).toEqual(['No se encuentra el MPU6050']);
  });

  const DS: Wire[] = [...power('a'), ['u', 'D2', 'a', 'DATA']];
  const PULLUP: Wire[] = [['r', '1', 'u', '5V'], ['r', '2', 'u', 'D2']];

  it('DS18B20: dos sensores en el mismo pin, buscados por su dirección', () => {
    const sim = uno('temperatura-ds18b20', [['a', 'sensor.ds18b20', { temperature: 21.5 }], ['b', 'sensor.ds18b20', { temperature: -7.25 }], ['r', 'passive.resistor', { resistance: 4700 }]], [...DS, ...power('b'), ['u', 'D2', 'b', 'DATA'], ...PULLUP]);
    sim.run(1.2);
    const read = lines(sim);
    expect(read[0]).toBe('Sensores encontrados: 2');
    expect(read.slice(1).map((l) => l.replace(/^Sensor \d: /, '')).sort()).toEqual(['-7.25 C', '21.50 C']);
    sim.setSensor('a:t', 100);
    sim.run(2);
    expect(lines(sim).some((l) => l.endsWith('100.00 C'))).toBe(true);
  });

  it('DS18B20: sin la resistencia de pull-up no aparece ningún sensor', () => {
    const sim = uno('temperatura-ds18b20', [['a', 'sensor.ds18b20']], DS);
    sim.run(0.5);
    expect(lines(sim)).toEqual(['Sensores encontrados: 0']);
    expect(sim.snapshot().devices['a']?.fault).toBe('no-pullup');
  });

  const RTC: Wire[] = [...power('c'), ['u', 'A4', 'c', 'SDA'], ['u', 'A5', 'c', 'SCL']];

  it('DS3231: RTClib lee la fecha, la hora y la temperatura, y el reloj avanza', () => {
    const sim = uno('reloj-ds3231', [['c', 'sensor.rtc-ds3231', { temperature: 23.25 }]], RTC, { date: new Date(2028, 1, 28, 23, 59, 58) });
    sim.run(2.6);
    expect(lines(sim)).toEqual(['28/02/2028 23:59:58  23.25 C', '28/02/2028 23:59:59  23.25 C', '29/02/2028 00:00:00  23.25 C']);
    expect(sim.snapshot().devices['c']?.clock).toBe('2028-02-29 00:00:00');
  });

  it('DS3231: sin poner en hora, el programa lo detecta y lo ajusta', () => {
    const sim = uno('reloj-ds3231', [['c', 'sensor.rtc-ds3231', { start: 'sin poner en hora' }]], RTC);
    expect(sim.snapshot().devices['c']?.clock).toBeNull();
    sim.run(1.5);
    expect(lines(sim)).toEqual(['Reloj sin hora: se pone en hora', '01/01/2026 12:00:00  25.00 C', '01/01/2026 12:00:01  25.00 C']);
  });

  const RFID: Wire[] = [['u', 'GND', 'n', 'GND'], ['u', 'D10', 'n', 'SDA'], ['u', 'D13', 'n', 'SCK'], ['u', 'D11', 'n', 'MOSI'], ['u', 'D12', 'n', 'MISO'], ['u', 'D9', 'n', 'RST']];

  it('RC522: lee el UID, autentica, y escribe en la tarjeta', () => {
    const sim = uno('rfid-rc522', [['n', 'sensor.rfid-rc522']], [...RFID, ['u', '3V3', 'n', 'VCC']]);
    sim.run(0.4);
    expect(lines(sim)).toEqual(['Acerca una tarjeta']);
    const show = (card: number): string[] => {
      sim.setSensor('n:card', card);
      sim.run(0.4);
      return lines(sim);
    };
    expect(show(1)).toEqual(['UID: DE AD BE EF  Permitido', 'Visitas: 1']);
    // Parada con HaltA, no se vuelve a leer mientras siga delante.
    expect(show(1)).toEqual([]);
    expect(show(0)).toEqual([]);
    expect(show(2)).toEqual(['UID: A3 5F 21 9C  Denegado', 'Visitas: 1']);
    show(0);
    expect(show(1)).toEqual(['UID: DE AD BE EF  Permitido', 'Visitas: 2']);
  });

  it('RC522: a 5 V no funciona y dice por qué', () => {
    const sim = uno('rfid-rc522', [['n', 'sensor.rfid-rc522', { present: 'tarjeta' }]], [...RFID, ['u', '5V', 'n', 'VCC']]);
    sim.run(0.4);
    expect(lines(sim)).toEqual(['Acerca una tarjeta']);
    expect(sim.snapshot().devices['n']?.fault).toBe('overvoltage');
  });
});
