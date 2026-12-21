import { describe, expect, it } from 'vitest';
import { ATMEGA328P, SerialTimeout, UploadError, flashImage, uploadStk500, type SerialLink, type UploadProgress } from './stk500';

/** Arduino simulado con optiboot: responde al STK500 solo a su velocidad y tras un reset. */
class FakeOptiboot implements SerialLink {
  readonly flash = new Uint8Array(ATMEGA328P.flashBytes).fill(0xff);
  private input: number[] = [];
  private output: number[] = [];
  private baud = 0;
  private booted = false;
  private address = 0;
  pages = 0;
  constructor(
    private readonly speed = 115200,
    private readonly signature = [0x1e, 0x95, 0x0f],
    private readonly corruptAt = -1,
  ) {}
  async open(baudRate: number) {
    this.baud = baudRate;
    this.booted = false;
  }
  async close() {}
  async discard() {
    this.output = [];
  }
  async setResetLines(active: boolean) {
    if (active) {
      this.booted = true;
      this.input = [];
    }
  }
  async write(data: Uint8Array) {
    if (!this.booted || this.baud !== this.speed) {
      this.output.push(0x00); // basura a otra velocidad
      return;
    }
    this.input.push(...data);
    this.process();
  }
  async read(n: number) {
    if (this.output.length < n) throw new SerialTimeout('sin datos');
    return Uint8Array.from(this.output.splice(0, n));
  }
  private reply(...body: number[]) {
    this.output.push(0x14, ...body, 0x10);
  }
  private process() {
    for (;;) {
      const cmd = this.input[0];
      if (cmd === undefined) return;
      const need = cmd === 0x55 ? 4 : cmd === 0x64 ? 4 + (((this.input[1] ?? 0) << 8) | (this.input[2] ?? 0)) + 1 : cmd === 0x74 ? 5 : 2;
      if (this.input.length < need) return;
      const c = this.input.splice(0, need);
      if (c.at(-1) !== 0x20) throw new Error('falta EOP');
      if (cmd === 0x30 || cmd === 0x50 || cmd === 0x51) this.reply();
      else if (cmd === 0x75) this.reply(...this.signature);
      else if (cmd === 0x55) {
        this.address = ((c[1] ?? 0) | ((c[2] ?? 0) << 8)) * 2;
        this.reply();
      } else if (cmd === 0x64) {
        const data = c.slice(4, -1);
        this.flash.set(data, this.address);
        if (this.corruptAt >= this.address && this.corruptAt < this.address + data.length) this.flash[this.corruptAt] = (this.flash[this.corruptAt] ?? 0) ^ 0xff;
        this.pages++;
        this.reply();
      } else if (cmd === 0x74) {
        const size = ((c[1] ?? 0) << 8) | (c[2] ?? 0);
        this.reply(...this.flash.subarray(this.address, this.address + size));
      } else throw new Error(`orden desconocida ${cmd}`);
    }
  }
}

const noSleep = async () => {};
/** Programa de 300 bytes en dos registros, como los que genera avr-gcc. */
function sampleHex(): string {
  const rec = (addr: number, data: number[]) => {
    const bytes = [data.length, addr >> 8, addr & 0xff, 0, ...data];
    const sum = (0x100 - (bytes.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
    return ':' + [...bytes, sum].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  };
  const lines: string[] = [];
  for (let a = 0; a < 300; a += 16) lines.push(rec(a, Array.from({ length: Math.min(16, 300 - a) }, (_, i) => (a + i) & 0xff)));
  return [...lines, ':00000001FF'].join('\n');
}

describe('subida STK500 a un Arduino real', () => {
  it('la imagen va del byte 0 al último usado, en páginas completas', () => {
    const img = flashImage(sampleHex());
    expect(img).toHaveLength(384);
    expect(img[299]).toBe(299 & 0xff);
    expect(img[300]).toBe(0xff);
  });

  it('escribe y verifica el programa en un Uno (optiboot a 115200)', async () => {
    const board = new FakeOptiboot();
    const progress: UploadProgress[] = [];
    const img = flashImage(sampleHex());
    await uploadStk500(board, img, { sleep: noSleep, onProgress: (p) => progress.push(p) });
    expect([...board.flash.subarray(0, 300)]).toEqual([...img.subarray(0, 300)]);
    expect(board.pages).toBe(3);
    expect(progress.at(-1)).toEqual({ stage: 'done', done: 384, total: 384, baudRate: 115200 });
  });

  it('prueba 57600 si no responde a 115200 (Nano con el cargador antiguo)', async () => {
    const board = new FakeOptiboot(57600);
    const stages: UploadProgress[] = [];
    await uploadStk500(board, flashImage(sampleHex()), { sleep: noSleep, onProgress: (p) => stages.push(p) });
    expect(stages.at(-1)?.baudRate).toBe(57600);
  });

  it('se niega con otro microcontrolador y avisa si la verificación falla', async () => {
    await expect(uploadStk500(new FakeOptiboot(115200, [0x1e, 0x98, 0x01]), flashImage(sampleHex()), { sleep: noSleep })).rejects.toThrow(/otro microcontrolador/);
    await expect(uploadStk500(new FakeOptiboot(115200, undefined, 200), flashImage(sampleHex()), { sleep: noSleep })).rejects.toThrow(/0xc8/);
  });

  it('explica qué revisar si la placa no contesta a ninguna velocidad', async () => {
    const err = await uploadStk500(new FakeOptiboot(9600), flashImage(sampleHex()), { sleep: noSleep }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadError);
    expect(String(err)).toMatch(/no responde/);
  });

  it('no pisa el cargador de arranque', async () => {
    const big = new Uint8Array(ATMEGA328P.flashBytes);
    await expect(uploadStk500(new FakeOptiboot(), big, { sleep: noSleep })).rejects.toThrow(/cargador de arranque/);
  });
});
