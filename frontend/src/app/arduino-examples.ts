import ecoSerieHex from '@elab/arduino/examples/eco-serie/eco-serie.hex?raw';
import ecoSerieIno from '@elab/arduino/examples/eco-serie/eco-serie.ino?raw';
import lecturaHex from '@elab/arduino/examples/lectura-analogica/lectura-analogica.hex?raw';
import lecturaIno from '@elab/arduino/examples/lectura-analogica/lectura-analogica.ino?raw';
import parpadeoHex from '@elab/arduino/examples/parpadeo/parpadeo.hex?raw';
import parpadeoIno from '@elab/arduino/examples/parpadeo/parpadeo.ino?raw';
import pulsadorHex from '@elab/arduino/examples/pulsador/pulsador.hex?raw';
import pulsadorIno from '@elab/arduino/examples/pulsador/pulsador.ino?raw';

export interface ArduinoExample {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly sketch: string;
  /** Compilado del mismo sketch (engines-build/arduino-examples/build.sh). */
  readonly hex: string;
}

/** Ejemplos incluidos: sketches reales compilados con avr-gcc 7.3.0 y ArduinoCore-avr 1.8.6. */
export const ARDUINO_EXAMPLES: readonly ArduinoExample[] = [
  { id: 'parpadeo', name: 'Parpadeo', summary: 'El LED del pin 13 se enciende y apaga cada medio segundo.', sketch: parpadeoIno, hex: parpadeoHex },
  { id: 'pulsador', name: 'Pulsador y LED', summary: 'Pulsador del pin 2 a GND; el LED del pin 13 sigue al pulsador.', sketch: pulsadorIno, hex: pulsadorHex },
  { id: 'eco-serie', name: 'Eco serie', summary: 'Devuelve en mayúsculas lo que escribas en el monitor serie.', sketch: ecoSerieIno, hex: ecoSerieHex },
  { id: 'lectura-analogica', name: 'Lectura analógica', summary: 'Lee A0, lo envía por serie y regula con PWM el brillo de un LED en el pin 9.', sketch: lecturaIno, hex: lecturaHex },
];
