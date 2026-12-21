# Arduino en tiempo real (Fase 4)

## Qué se simula

- **Placas**: Arduino Uno y Arduino Nano (ATmega328P a 16 MHz) y ATtiny85 (8 MHz) con avr8js 0.21.1 (MIT). La Raspberry Pi Pico y el ESP32 van con MicroPython: ver [micropython.md](micropython.md).
- **ATtiny85**: se alimenta por VCC (por debajo de 2,7 V queda en reinicio) y sus salidas siguen esa tensión. Tiene puerto B, timers 0 y 1, ADC, interrupciones y EEPROM. No se simulan el USI (I2C o SPI por hardware) ni el puerto serie, que el chip no tiene.
- **Periféricos con pruebas**: puertos B, C y D (E/S digital, `INPUT_PULLUP`), timers 0, 1 y 2 (`millis`, `delay`, PWM de `analogWrite`), USART0 (`Serial`), conversor analógico de 10 bits (`analogRead`). EEPROM, SPI, TWI y watchdog están instanciados porque el núcleo de Arduino los toca, pero todavía no hay dispositivos externos que hablen SPI o I²C.
- **Circuito**: el mismo `AnalogCircuit` de la Fase 3, resuelto por el solver MNA en modo tiempo real (Euler implícito, solo se vuelve a resolver cuando algo cambia o hay condensadores o bobinas).

## Co-simulación

`ArduinoSimulation` (`packages/arduino/src/cosim.ts`) avanza a intervalos de 20 µs:

1. Cada placa ejecuta instrucciones hasta el final del intervalo.
2. Si algún puerto cambió, cada pin se traduce en un equivalente de Norton (elemento `P`):
   - salida: 25 Ω a 0 V o 5 V;
   - `INPUT_PULLUP`: 35 kΩ a 5 V;
   - entrada: alta impedancia.
3. El solver MNA avanza el mismo intervalo.
4. La tensión de cada pin vuelve al microcontrolador: entradas digitales con histéresis (sube a 2,6 V, baja a 2,2 V) y canales del ADC con la tensión de su red.

Los pines 5V y 3V3 de la placa son fuentes de tensión; los dos GND son la tierra. Los pulsadores e interruptores son resistencias de 1 mΩ o 1 TΩ, así pulsar no cambia la topología. Los potenciómetros son dos resistencias que se mueven durante la ejecución.

Las corrientes de los LED y las lecturas de los instrumentos son medias entre fotogramas, así que un LED con PWM se ve con su brillo medio.

## Tiempo real

El motor corre en su propio Web Worker (`frontend/src/simulation/engines/avr/`) y va al ritmo del reloj real: unos 30 fotogramas por segundo con el estado de los pines, las corrientes de los LED, las sondas y los bytes del puerto serie. Si el equipo no da para tanto, va más despacio en lugar de saltarse tiempo, y el panel muestra el factor de velocidad. Medido en este contenedor (Node 22), la co-simulación da unas 1,25 veces tiempo real.

Las entradas del usuario (pulsar, mover un potenciómetro, escribir en el monitor serie) llegan al Worker sin esperar al fotograma siguiente. Cualquier cambio del esquema o del programa cargado detiene la ejecución.

## Programas

- Cada placa guarda en el proyecto `sketch.ino`, `programa.hex` y `programa.json` (origen del .hex y huella del sketch con el que se compiló).
- **Ejemplos incluidos** (`packages/arduino/examples/`): parpadeo, pulsador y LED, eco serie y lectura analógica. Son sketches reales compilados con avr-gcc 7.3.0 y ArduinoCore-avr 1.8.6 con las mismas opciones que el IDE; `engines-build/arduino-examples/build.sh` los regenera.
- **Programas propios**: se compilan en el navegador (ver [avr-gcc-wasm.md](avr-gcc-wasm.md)). «Ejecutar» compila antes de arrancar las placas cuyo programa no corresponde al sketch (sin programa, o compilado de otra versión); un `.hex` cargado de un archivo se respeta. `programa.json` guarda `kind: "compiled"` y la huella del sketch compilado.
- El editor de código es CodeMirror 6 dentro de un shadow root, para que sus estilos usen hojas construidas y no choquen con la CSP `style-src 'self'`.

## LED en el esquema

- En tiempo real: brillo según la corriente media del fotograma.
- Tras un punto de operación (ngspice o MNA): la corriente se recalcula con el mismo modelo de diodo a partir de la tensión entre ánodo y cátodo.
- Brillo pleno a 20 mA, apagado por debajo de 0,1 mA. Por encima de 30 mA el panel avisa de sobrecorriente.
- El LED «L» de la placa sigue al pin D13 (en la placa real lo excita un amplificador, así que no carga el pin).

## Pruebas

- `packages/arduino/src/arduino.test.ts`: lectura de `.hex`, parpadeo, LED y pulsador (corriente y mensajes serie), eco serie y ADC con potenciómetro y PWM.
- `frontend/src/simulation/realtime/session.test.ts`: sesión en tiempo real con Worker en memoria.
- `e2e/arduino.spec.ts`: en Chrome, con la build de producción, montar el circuito con el ratón, cargar el ejemplo, pulsar en el esquema, ver el LED y el monitor serie; eco serie; LED encendido tras un punto de operación.

## Límites

- Sin Arduino Mega.
