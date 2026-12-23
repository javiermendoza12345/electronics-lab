import { LEVELS, type Level, type Tutorial } from '@elab/academy';
import { introduccion } from './principiante/01-introduccion';
import { voltajeCorriente } from './principiante/02-voltaje-corriente';
import { leyOhm } from './principiante/03-ley-ohm';
import { serie } from './principiante/04-serie';
import { paralelo } from './principiante/05-paralelo';
import { multimetro } from './principiante/06-multimetro';
import { protoboard } from './principiante/07-protoboard';
import { leds } from './principiante/08-leds';
import { capacitores } from './intermedio/01-capacitores';
import { inductores } from './intermedio/02-inductores';
import { diodos } from './intermedio/03-diodos';
import { transistores } from './intermedio/04-transistores';
import { electronicaDigital } from './intermedio/05-electronica-digital';
import { arduino } from './intermedio/06-arduino';
import { sensores } from './intermedio/07-sensores';
import { actuadores } from './intermedio/08-actuadores';
import { comunicacionSerial } from './intermedio/09-comunicacion-serial';
import { tablaDeVerdad } from './intermedio/10-tabla-de-verdad';
import { electronicaAnalogica } from './avanzado/01-electronica-analogica';
import { amplificadoresOperacionales } from './avanzado/02-amplificadores-operacionales';
import { adcDac } from './avanzado/03-adc-dac';
import { pwm } from './avanzado/04-pwm';
import { i2cSpiUart } from './avanzado/05-i2c-spi-uart';
import { programacionAvanzada } from './avanzado/06-programacion-avanzada';
import { plc } from './avanzado/07-plc';
import { ladder } from './avanzado/08-ladder';
import { automatizacion } from './avanzado/09-automatizacion-industrial';
import { sistemasControl } from './avanzado/10-sistemas-control';
import { radioAm } from './avanzado/11-radio-am';
import { radioFm } from './avanzado/12-radio-fm';

/** Tutoriales de la Academia, en orden de nivel y de posición. */
export const TUTORIALS: readonly Tutorial[] = [
  introduccion,
  voltajeCorriente,
  leyOhm,
  serie,
  paralelo,
  multimetro,
  protoboard,
  leds,
  capacitores,
  inductores,
  diodos,
  transistores,
  electronicaDigital,
  arduino,
  sensores,
  actuadores,
  comunicacionSerial,
  tablaDeVerdad,
  electronicaAnalogica,
  amplificadoresOperacionales,
  adcDac,
  pwm,
  i2cSpiUart,
  programacionAvanzada,
  plc,
  ladder,
  automatizacion,
  sistemasControl,
  radioAm,
  radioFm,
].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.order - b.order);

export function tutorialById(id: string): Tutorial | undefined {
  return TUTORIALS.find((t) => t.id === id);
}

export function tutorialsOf(level: Level): Tutorial[] {
  return TUTORIALS.filter((t) => t.level === level);
}
