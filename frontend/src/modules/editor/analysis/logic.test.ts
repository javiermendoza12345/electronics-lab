import { BOARDS, LogicTrace } from '@elab/arduino';
import { describe, expect, it } from 'vitest';
import { annotationText, decodeWindow, decodedLines, defaultDecoder, findTrigger, pulseAt, triggeredStart, visibleChannels } from './logic';

const uno = BOARDS['uno']!;

/** Captura con «Hi\n» a 9600 baudios en D1 y una onda cuadrada de 1 kHz en D3. */
function trace(): LogicTrace {
  const tx = { times: [0], levels: [1] };
  const bit = 1 / 9600;
  [...'Hi\n'].forEach((ch, n) => {
    const at = 0.01 + n * 10 * bit;
    const code = ch.codePointAt(0)!;
    tx.times.push(at, ...Array.from({ length: 9 }, (_, i) => at + (i + 1) * bit));
    tx.levels.push(0, ...Array.from({ length: 8 }, (_, i) => (code >> i) & 1), 1);
  });
  const wave = { times: Array.from({ length: 80 }, (_, i) => i * 0.0005), levels: Array.from({ length: 80 }, (_, i) => i % 2) };
  const out = new LogicTrace();
  out.append({ pins: { D1: tx, D3: wave, D7: { times: [0], levels: [0] } }, overflow: false }, 0.04);
  return out;
}

describe('analizador lógico: vista', () => {
  it('muestra los canales que se mueven, los elegidos y los del decodificador', () => {
    const none = defaultDecoder(uno);
    expect(visibleChannels(uno, trace(), null, none)).toEqual(['D1', 'D3']);
    expect(visibleChannels(uno, trace(), ['D7'], { ...none, protocol: 'i2c' })).toEqual(['D7', 'A4', 'A5']);
  });

  it('dispara con el flanco pedido y espera a tener la ventana completa', () => {
    const tr = trace();
    expect(findTrigger(tr, { pin: 'D3', edge: 'falling' }, 0.0101)).toBeCloseTo(0.011, 9);
    expect(findTrigger(tr, { pin: 'D7', edge: 'rising' }, 0)).toBeNull();
    expect(triggeredStart(tr, { pin: 'D1', edge: 'falling' }, 0, 0.01)).toBeCloseTo(0.009, 9);
    expect(triggeredStart(tr, { pin: 'D1', edge: 'falling' }, 0, 0.05)).toBeNull();
  });

  it('decodifica la ventana con velocidad automática y la pasa a texto', () => {
    const settings = { ...defaultDecoder(uno), protocol: 'uart' as const };
    const decoded = decodeWindow(trace(), settings, 0.005, 0.02);
    expect(decoded.baud).toBe(9600);
    expect(decoded.annotations.map((a) => annotationText(a, 'uart'))).toEqual(['H', 'i', '0x0A']);
    expect(decodedLines(decoded, 'uart')).toEqual(['Hi']);
  });

  it('mide el pulso bajo el cursor', () => {
    const p = pulseAt(trace().channels.get('D3')!, 0.0102);
    expect(p?.width).toBeCloseTo(0.0005, 9);
    expect(p?.period).toBeCloseTo(0.001, 9);
  });
});
