import type { BoardSpec } from '@elab/arduino';

/** `digital`: cualquiera que pueda dar 0 o 1; `pwm`: con analogWrite; `analog`: con analogRead. */
export type PinKind = 'digital' | 'pwm' | 'analog';

/** Lo que se lee en el bloque y lo que se escribe en el código. */
export type PinOption = readonly [label: string, code: string];

/** Pines de la placa para la lista de un bloque, con el nombre que llevan en el dibujo. */
export function pinOptions(board: BoardSpec, kind: PinKind): readonly PinOption[] {
  const out: PinOption[] = [];
  for (const [name, pin] of Object.entries(board.pins)) {
    // PB5 es el reinicio del ATtiny85: usarlo como pin normal deja el chip sin poder programarse.
    if (name === board.resetPin) continue;
    if (kind === 'analog') {
      if (pin.adc !== undefined) out.push([name, `A${pin.adc}`]);
    } else if (pin.port && (kind === 'digital' || pin.pwm)) out.push([name, name.replace(/^(D|PB)/, '')]);
  }
  return out;
}
