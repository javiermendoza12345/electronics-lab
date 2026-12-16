import { describe, expect, it } from 'vitest';
import { terminalColor } from './terminal';

describe('terminal de etiqueta de red', () => {
  it('colorea alimentación, tierra y señales', () => {
    for (const n of ['VCC', '5V', '+12V', '3V3', 'vin', '9V_BAT']) expect(terminalColor(n), n).toBe('#dc2626');
    for (const n of ['GND', 'gnd_a', '0', 'Tierra', '-']) expect(terminalColor(n), n).toBe('#1f2937');
    for (const n of ['SDA', 'OUT', 'D13', 'V_OUT']) expect(terminalColor(n), n).toBe('#2563eb');
  });
});
