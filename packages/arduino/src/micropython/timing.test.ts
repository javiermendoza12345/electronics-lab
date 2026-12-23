import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { python, serialText } from '../test-kit.js';
import { BOARD_TIMINGS, costTable } from './costs.js';

/**
 * Lo que tardan estos programas en la placa real, en µs. Ordenar la lista y la función recursiva del
 * ESP32 son medidas publicadas; el resto, del firmware oficial emulado (engines-build/micropython/calibration).
 * Se admite el error máximo que declara la documentación: un 50 % por arriba o por abajo.
 */
const PROGRAMS: readonly { readonly name: string; readonly source: string; readonly pico: number; readonly esp32: number }[] = [
  {
    name: 'conmutar un pin en un bucle',
    source: 'n = 0\nt = T()\nwhile n < 500:\n    led.toggle() if PICO else led.value(1)\n    n += 1\nprint(D(T(), t) / 500)',
    pico: 12.7,
    esp32: 8,
  },
  {
    name: 'ordenar una lista (cada comparación)',
    source:
      'def f():\n    a = [(i * 7919) % 1009 for i in range(120)]\n    t = T()\n    for i in range(120):\n        for j in range(0, 119 - i):\n            if a[j] > a[j + 1]:\n                a[j], a[j + 1] = a[j + 1], a[j]\n    return D(T(), t) / 7140\nprint(f())',
    pico: 13.9,
    esp32: 9.5,
  },
  { name: 'función recursiva (cada llamada)', source: 'def g(n):\n    return n if n <= 1 else g(n - 1) + g(n - 2)\nt = T()\ng(12)\nprint(D(T(), t) / 465)', pico: 11.7, esp32: 11.5 },
  { name: 'escribir un decimal con formato', source: 'def f():\n    t = T()\n    for _ in range(50):\n        s = "%.2f" % 3.14159\n    return D(T(), t) / 50\nprint(f())', pico: 147, esp32: 43 },
  { name: 'esperar 10 µs', source: 'def f():\n    t = T()\n    for _ in range(100):\n        time.sleep_us(10)\n    return D(T(), t) / 100\nprint(f())', pico: 19.5, esp32: 11.8 },
];

describe('tiempos de MicroPython frente a la placa real', () => {
  it('la tabla de costes tiene los mismos huecos que la del intérprete', () => {
    const header = readFileSync(new URL('../../../../engines-build/micropython/port/mpconfigport.h', import.meta.url), 'utf8');
    const events = header.slice(header.indexOf('ELAB_NATIVE_CALL ='), header.indexOf('ELAB_LIBRARY_CALL,')).match(/^\s*ELAB_\w+,|^ELAB_NATIVE_CALL/gm) ?? [];
    for (const timing of Object.values(BOARD_TIMINGS)) {
      expect(timing.engine).toHaveLength(256 + events.length);
      expect(costTable(timing)).toHaveLength(256 + events.length + 1 + 64 + 2);
    }
  });

  for (const board of ['pico', 'esp32'] as const) {
    it.each(PROGRAMS)(`${board}: $name`, async (program) => {
      const head = `import time\nfrom machine import Pin\nT = time.ticks_us\nD = time.ticks_diff\nPICO = ${board === 'pico' ? 'True' : 'False'}\nled = Pin(2, Pin.OUT)\n`;
      const sim = await python(board, `${head}${program.source}\n`);
      sim.run(0.4);
      const measured = Number(serialText(sim).split('\r\n')[0]);
      expect(measured / program[board]).toBeGreaterThan(1 / 1.5);
      expect(measured / program[board]).toBeLessThan(1.5);
    });
  }

  it('recoger la memoria detiene el programa unos milisegundos', async () => {
    const sim = await python('pico', 'import gc, time\nl = [[i] for i in range(800)]\nt = time.ticks_us()\ngc.collect()\nprint(time.ticks_diff(time.ticks_us(), t))\n');
    sim.run(0.2);
    const us = Number(serialText(sim).split('\r\n')[0]);
    expect(us).toBeGreaterThan(4000);
    expect(us).toBeLessThan(20000);
  });

  it('una interrupción tarda en atenderse lo que en la Pico real (unos 34 µs)', async () => {
    const source = `from machine import Pin
import time
o = Pin(2, Pin.OUT, value=0)
def h(p):
    global t1
    t1 = time.ticks_us()
Pin(3, Pin.IN).irq(h, Pin.IRQ_RISING)
total = 0
for _ in range(40):
    o(0)
    time.sleep_us(100)
    t0 = time.ticks_us()
    o(1)
    time.sleep_us(200)
    total += time.ticks_diff(t1, t0)
print(total / 40)
`;
    const sim = await python('pico', source, [], [['u', 'GP2', 'u', 'GP3']]);
    sim.run(0.2);
    const us = Number(serialText(sim).split('\r\n')[0]);
    expect(us).toBeGreaterThan(18);
    expect(us).toBeLessThan(50);
  });

  it('la consola del ESP32 frena un bucle de print() y la de la Pico no', async () => {
    const lines = async (board: 'pico' | 'esp32'): Promise<number> => {
      const sim = await python(board, 'while True:\n    print("temperatura 23.5")\n');
      sim.run(0.5);
      return serialText(sim).split('\r\n').length;
    };
    // 18 caracteres a 115200 baudios: 1,56 ms por línea.
    const esp32 = await lines('esp32');
    expect(esp32).toBeGreaterThan(310);
    expect(esp32).toBeLessThan(345);
    expect(await lines('pico')).toBeGreaterThan(2000);
  });
});
