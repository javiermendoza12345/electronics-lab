import type { CircuitBuilder } from '@elab/academy';
import type { PropertyValue } from '@elab/schema';

/**
 * Plantilla de cableado alrededor de un Arduino Uno colocado en (0, 20): los pines digitales
 * quedan arriba (y = 20) y la alimentación y las entradas analógicas abajo (y = 34). Las
 * piezas de los pines digitales se colocan en filas a la derecha de la placa; cada pin sube
 * en vertical hasta su fila, así que los cables no se cruzan.
 */
export const UNO_ID = 'u1';
const UNO_X = 0;
const UNO_Y = 20;
/** Primera columna libre a la derecha de la placa (su dibujo realista llega a x ≈ 29). */
export const RIGHT_X = 34;
/** Separación vertical entre filas: cabe el dibujo realista de un LED. */
export const ROW_GAP = 5;

export function addUno(b: CircuitBuilder): CircuitBuilder {
  return b.add(UNO_ID, 'board.arduino-uno', UNO_X, UNO_Y);
}

/** Coordenada x de un pin digital del Uno (D13 en x = 2 … D2 en x = 24). */
export function digitalX(pin: number): number {
  return UNO_X + 2 + (13 - pin) * 2;
}

/** Fila de las piezas del pin: cuanto más a la derecha está el pin, más baja su fila. */
export function rowOf(pin: number, pins: readonly number[]): number {
  const sorted = [...pins].sort((a, b) => a - b);
  return UNO_Y - 4 - ROW_GAP * sorted.indexOf(pin);
}

export interface LedSpec {
  readonly pin: number;
  readonly led: string;
  readonly resistor: string;
  readonly color: string;
  readonly ohms?: number;
}

/**
 * Pin → resistencia → LED → bus de GND. El bus baja por x = RIGHT_X + 16 y sube a GND2 (el
 * GND de arriba a la izquierda) por encima de todo.
 */
export function ledRows(b: CircuitBuilder, leds: readonly LedSpec[], extraPins: readonly number[] = []): CircuitBuilder {
  const pins = [...leds.map((l) => l.pin), ...extraPins];
  const busX = RIGHT_X + 16;
  let top = Infinity;
  let topLed = '';
  let previous = '';
  let previousRow = 0;
  for (const l of [...leds].sort((a, c) => a.pin - c.pin)) {
    const row = rowOf(l.pin, pins);
    b.add(l.resistor, 'passive.resistor', RIGHT_X, row, { resistance: l.ohms ?? 220 });
    b.add(l.led, 'semiconductor.led', RIGHT_X + 8, row, { color: l.color });
    b.wire(`${l.resistor}.1`, `${UNO_ID}.D${l.pin}`);
    b.wire(`${l.resistor}.2`, `${l.led}.A`);
    if (previous) b.wire(`${l.led}.K`, `${previous}.K`, [{ x: busX, y: row }, { x: busX, y: previousRow }]);
    previous = l.led;
    previousRow = row;
    if (row < top) {
      top = row;
      topLed = l.led;
    }
  }
  return b.wire(`${topLed}.K`, `${UNO_ID}.GND2`, [
    { x: busX, y: top },
    { x: busX, y: top - 4 },
    { x: UNO_X, y: top - 4 },
  ]);
}

/** Pulsador entre un pin digital y GND (para INPUT_PULLUP), en la fila del pin. */
export function buttonToGround(b: CircuitBuilder, pin: number, id: string, pins: readonly number[], ref?: string): CircuitBuilder {
  const row = rowOf(pin, pins);
  const busX = RIGHT_X + 16;
  b.add(id, 'electromechanical.pushbutton', RIGHT_X + 4, row, {}, ref ? { ref } : {});
  b.wire(`${id}.1`, `${UNO_ID}.D${pin}`);
  return b.wire(`${id}.2`, `${UNO_ID}.GND2`, [
    { x: busX, y: row },
    { x: busX, y: rowOf(Math.max(...pins), pins) - 4 },
    { x: UNO_X, y: rowOf(Math.max(...pins), pins) - 4 },
  ]);
}

/** Coordenadas de los pines de abajo del Uno. */
export const BOTTOM = { y: UNO_Y + 14, v5: UNO_X + 2, gnd: UNO_X + 4, a0: UNO_X + 8 } as const;

/** Potenciómetro bajo la placa con el cursor en la entrada analógica `a` (0 = A0). */
export function potOnAnalog(b: CircuitBuilder, id: string, a: number, props: Record<string, PropertyValue> = {}): CircuitBuilder {
  const wx = BOTTOM.a0 + 2 * a;
  const y = BOTTOM.y + 6 + 4 * a;
  b.add(id, 'passive.potentiometer', wx - 3, y, props);
  b.wire(`${id}.W`, `${UNO_ID}.A${a}`);
  b.wire(`${id}.1`, `${UNO_ID}.GND`, [{ x: BOTTOM.gnd, y }]);
  return b.wire(`${id}.2`, `${UNO_ID}.5V`, [
    { x: wx + 3, y: y + 2 },
    { x: BOTTOM.v5, y: y + 2 },
  ]);
}

export interface DividerPart {
  readonly id: string;
  readonly type: string;
  readonly props?: Record<string, PropertyValue>;
}

/**
 * Divisor de tensión en la entrada analógica `a`, en la columna `k` a la derecha de la placa:
 * `toGround` entre GND y el nudo, `toSupply` entre el nudo y 5 V. GND llega por arriba
 * (y = 40) y 5 V por abajo (y = 60) para que los dos buses no se crucen.
 */
export function analogDivider(b: CircuitBuilder, a: number, k: number, toGround: DividerPart, toSupply: DividerPart): CircuitBuilder {
  const x = RIGHT_X + 8 * k;
  const ax = BOTTOM.a0 + 2 * a;
  b.add(toGround.id, toGround.type, x, 42, toGround.props ?? {}, { rotation: 90 });
  b.add(toSupply.id, toSupply.type, x, 50, toSupply.props ?? {}, { rotation: 90 });
  b.wire(`${toGround.id}.1`, `${UNO_ID}.GND`, [{ x, y: 40 }, { x: BOTTOM.gnd, y: 40 }]);
  b.wire(`${toGround.id}.2`, `${toSupply.id}.1`);
  b.wire(`${toSupply.id}.2`, `${UNO_ID}.5V`, [{ x, y: 60 }, { x: BOTTOM.v5, y: 60 }]);
  return b.wire(`${toGround.id}.2`, `${UNO_ID}.A${a}`, [{ x: x - 3, y: 48 }, { x: x - 3, y: 37 + a }, { x: ax, y: 37 + a }]);
}

/**
 * Pantalla LCD I2C bajo la placa, a la derecha, en (x, y): SDA y SCL bajan desde A4 y A5.
 * GND y VCC suben por columnas distintas (x − 2 y x − 4) hasta y = 36 y 37 para que no se
 * crucen entre sí ni pasen por encima de las piezas que haya bajo 5 V.
 */
export function lcdBelow(b: CircuitBuilder, x: number, y: number): CircuitBuilder {
  return b
    .add('lcd1', 'display.lcd-i2c', x, y)
    .wire(`${UNO_ID}.A4`, 'lcd1.SDA', [{ x: 16, y: y + 4 }])
    .wire(`${UNO_ID}.A5`, 'lcd1.SCL', [{ x: 18, y: y + 6 }])
    .wire('lcd1.GND', `${UNO_ID}.GND`, [{ x: x - 2, y }, { x: x - 2, y: BOTTOM.y + 2 }, { x: BOTTOM.gnd, y: BOTTOM.y + 2 }])
    .wire('lcd1.VCC', `${UNO_ID}.5V`, [{ x: x - 4, y: y + 2 }, { x: x - 4, y: BOTTOM.y + 3 }, { x: BOTTOM.v5, y: BOTTOM.y + 3 }]);
}
