# ADR 0013: componentes nuevos para completar el temario de la Academia

- Estado: aceptada (Fase 7, 2026-12-16)

## Contexto

Seis tutoriales del temario (protoboard, transistores, sensores, actuadores, amplificadores
operacionales e I2C/SPI/UART) necesitaban componentes que no existían. La regla del proyecto es
no añadir nada que aparente funcionar sin pruebas que lo demuestren.

## Decisión

- **Transistores (NPN, PNP, MOSFET N y P)**: `bjtEval` y `mosEval` (`packages/analog/src/mna/devices.ts`)
  copian las ecuaciones de ngspice (Gummel-Poon con solo IS, BF y BR; MOSFET de nivel 1 con
  W = L y sustrato en la fuente), con la limitación pnjlim / fetlim / limvds de SPICE. Las pruebas
  cruzadas con ngspice WASM (`cross-engine.test.ts`) dan diferencias menores de 0,1 mV (1 mV en
  saturación, el RELTOL de ngspice).
- **Operacional**: fuente de tensión no lineal `m + h·tanh(A·(v+ − v−)/h)`, emitida a ngspice como
  fuente B con la misma expresión. Entradas ideales; sin ancho de banda ni slew rate.
- **Sensores**: LDR (`R10·(lux/10)^−γ`) y NTC (ecuación B) son resistencias con mando en tiempo real.
- **Actuadores**: el motor de CC se modela con su circuito equivalente exacto (R y L del bobinado,
  inercia J/Ke² como condensador y rozamiento Ke²/b como resistencia); la velocidad es la tensión
  del condensador dividida por Ke. El zumbador activo es una carga resistiva que «suena» por
  encima de su tensión mínima; no se reproduce sonido.
- **LM75 (I2C)**: dispositivo del bus TWI de avr8js con los registros del LM75. Responde si SDA y
  SCL van a A4 y A5 y está alimentado. Las transferencias son instantáneas: se simulan el
  protocolo y los datos, no la temporización eléctrica de SDA/SCL. El sketch de prueba usa la
  biblioteca `Wire` del núcleo oficial 1.8.6.
- **Protoboard**: la netlist admite `buses` (pines unidos internamente) y `socket` (un pin colocado
  sobre un agujero queda conectado). Es un componente sin elementos eléctricos.
- El solver MNA acepta, tras 50 iteraciones sin alcanzar su tolerancia estricta, las tolerancias por
  defecto de ngspice: el redondeo de circuitos con conductancias muy dispares (la inercia de un
  motor con paso de 20 µs) no deja bajar de ahí.

## Consecuencias

Los 27 tutoriales se verifican en CI. SPI no tiene dispositivo propio todavía: el tutorial lo
explica, pero sus comprobaciones usan I2C y UART.
