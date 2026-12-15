# ADR 0009: Arduino en tiempo real

- Estado: aceptada (2026-12-15)

## Contexto

La Fase 4 tiene que ejecutar programas de Arduino junto con el circuito que el usuario dibuja, en el navegador y sin servidor.

## Decisión

- **Emulador**: avr8js 0.21.1 (MIT), solo para placas con ATmega328P (Uno y Nano).
- **Co-simulación**: el MCU y el solver MNA se turnan a intervalos de 20 µs. Los pines son equivalentes de Norton cuyo estado fija el programa. ngspice no se usa en tiempo real porque no puede pausarse e intercambiar estado con el MCU en cada intervalo.
- **Un Worker por ejecución**, que se crea al pulsar Ejecutar y se destruye al terminar. Va al ritmo del reloj real y nunca se salta tiempo simulado.
- **Programas como `.hex`**. Los ejemplos se compilan fuera del navegador con un script reproducible. La compilación dentro del navegador queda para más adelante como descarga opcional.
- **Editor CodeMirror 6** en lugar de Monaco: Monaco inserta estilos en línea que la CSP estricta bloquea. Lo decidió el usuario.
- **Contrato de motores**: nueva petición `input` para entradas inmediatas, y análisis `interactive` en el que el límite de tiempo pasa a ser de silencio (10 s sin fotogramas).

## Consecuencias

- La misma `lowerToAnalog` sirve para los dos modos; las placas solo existen en modo tiempo real y en los otros análisis dan un error explicado.
- El núcleo de Arduino (LGPL-2.1) va enlazado en los `.hex` de ejemplo: se publican las fuentes de los sketches y el script que los genera, con la versión exacta del núcleo.
