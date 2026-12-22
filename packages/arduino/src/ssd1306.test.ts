import { describe, expect, it } from 'vitest';
import { Ssd1306 } from './ssd1306.js';

/** Pantalla con órdenes y datos enviados como los manda un programa: una transacción cada vez. */
function panel(powered = () => true) {
  const oled = new Ssd1306(0x3c, powered);
  const send = (...bytes: number[]) => {
    oled.begin();
    for (const b of bytes) oled.write(b);
    oled.end();
  };
  const command = (...bytes: number[]) => send(0x00, ...bytes);
  const data = (...bytes: number[]) => send(0x40, ...bytes);
  const lit = (): string[] => {
    const { bits, width, height } = oled.view().screen;
    const out: string[] = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if ((bits[(y * width + x) >> 3]! >> (7 - (x & 7))) & 1) out.push(`${x},${y}`);
    return out;
  };
  return { oled, send, command, data, lit };
}

const START = [0x8d, 0x14, 0xa1, 0xc8, 0xaf];

describe('SSD1306', () => {
  it('modo de páginas: cada byte son 8 puntos en vertical, con el bit 0 arriba', () => {
    const p = panel();
    p.command(...START, 0xb1, 0x05, 0x12); // Página 1, columna 0x25.
    p.data(0x81, 0x01);
    expect(p.lit()).toEqual(['37,8', '38,8', '37,15']);
  });

  it('modos horizontal y vertical dentro de una ventana', () => {
    const p = panel();
    p.command(...START, 0x20, 0x00, 0x21, 10, 11, 0x22, 2, 3);
    p.data(1, 1, 1);
    expect(p.lit()).toEqual(['10,16', '11,16', '10,24']);
    const v = panel();
    v.command(...START, 0x20, 0x01, 0x21, 10, 11, 0x22, 2, 3);
    v.data(1, 1, 1);
    expect(v.lit()).toEqual(['10,16', '11,16', '10,24']);
  });

  it('una orden y su argumento pueden llegar en transacciones distintas o con el bit Co', () => {
    const p = panel();
    p.command(0x8d);
    p.command(0x14);
    p.send(0x80, 0xa1, 0x80, 0xc8, 0x80, 0xaf, 0x40, 0x01);
    expect(p.lit()).toEqual(['0,0']);
  });

  it('sin girar (A0 y C0) la imagen sale del revés', () => {
    const p = panel();
    p.command(0x8d, 0x14, 0xa0, 0xc0, 0xaf);
    p.data(1);
    expect(p.lit()).toEqual(['127,63']);
  });

  it('inversión, línea de inicio y filas en uso', () => {
    const p = panel();
    p.command(...START, 0x48); // Empieza por la línea 8.
    p.data(1);
    expect(p.lit()).toEqual(['0,56']);
    p.command(0x40, 0xa8, 31, 0xa7);
    expect(p.lit()).toHaveLength(128 * 32 - 1);
  });

  it('solo se ve encendida, con la bomba de carga y con alimentación', () => {
    let power = true;
    const p = panel(() => power);
    p.command(0xa5, 0xaf);
    expect(p.lit()).toEqual([]);
    p.command(0x8d, 0x14);
    expect(p.lit()).toHaveLength(128 * 64);
    p.command(0xae);
    expect(p.lit()).toEqual([]);
    p.command(0xaf);
    power = false;
    expect(p.lit()).toEqual([]);
  });
});
