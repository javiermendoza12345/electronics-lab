# Electronics Lab

Laboratorio web de simulación electrónica y automatización industrial que funciona por completo en el navegador: sin cuentas, sin backend y con uso sin conexión (PWA).

**Aplicación:** <https://javiermendoza12345.github.io/electronics-lab/> · **Manual de usuario:** [docs/manual-usuario.md](docs/manual-usuario.md)

![Editor de circuitos en vista realista: un Arduino Uno hace parpadear un LED mientras el amperímetro mide la corriente](docs/img/editor-realista-arduino.png)

## Qué es

Electronics Lab reúne en una sola página web lo que normalmente piden varios programas de escritorio: un editor de esquemas, un simulador SPICE, un emulador de Arduino, un simulador de lógica digital y un PLC con sus tres lenguajes. Está pensado para aprender y enseñar, por eso trae una Academia con 30 tutoriales que se abren directamente en el simulador.

Todo se ejecuta en el equipo del usuario. Los proyectos se guardan en el navegador (IndexedDB) y se pueden exportar a un archivo `.elab.json`.

## Funciones

### Editor de circuitos

- Lienzo con rejilla, zoom y desplazamiento, cables ortogonales con codos redondeados y colores, uniones en T y etiquetas de red.
- **Vista realista** (piezas como son, con polaridad marcada y LED que brillan) y **vista de esquema** con símbolos normalizados. Se cambia con un botón y el circuito no se toca.
- Más de 100 componentes: pasivos, semiconductores, control de alterna (tiristor, triac y optoacopladores), fuentes y reguladores, batería que se descarga y panel solar, instrumentos (voltímetro, amperímetro, osciloscopio), sensores, actuadores, visualizadores, relés, piezas de radio (antenas con emisoras AM y FM, condensador variable, auricular), lógica digital, protoboard y placas Arduino, ATtiny85, Raspberry Pi Pico y ESP32.
- Copiar, pegar, duplicar, alinear, repartir y agrupar; deshacer y rehacer con historial de cambios.
- Netlist en vivo con avisos de conexión antes de simular, y sondas al pasar el ratón por un cable.
- Exportar a imagen PNG o a SVG.
- **Montaje en protoboard paso a paso**: coloca el circuito en una protoboard real y guía el montaje cable por cable, con el agujero de cada patilla.
- Informe de práctica en PDF con esquema, materiales, mediciones, gráficas y conclusiones.
- Exportar a KiCad (esquema y placa) e importar proyectos de KiCad 6 o posterior, con su placa.

<table>
  <tr>
    <td><img src="docs/img/editor-esquema-arduino.png" alt="El mismo circuito en vista de esquema"></td>
    <td><img src="docs/img/editor-oscuro.png" alt="Editor con el tema oscuro"></td>
  </tr>
  <tr>
    <td align="center">Vista de esquema</td>
    <td align="center">Tema oscuro</td>
  </tr>
</table>

### Simulación analógica

- **ngspice** compilado a WebAssembly y un **solver MNA propio** más rápido para circuitos sencillos.
- Punto de operación (DC), transitorio y respuesta en frecuencia (AC), con gráficas de señales y lecturas de los instrumentos sobre el lienzo.
- **Instalaciones eléctricas** de casas y empresas a 127/220 V: centro de carga, apagadores, contactos, diferencial, contactor y motor trifásico, con protecciones que se disparan y se rearman.
- **Barrido** de un valor y **Monte Carlo** con las tolerancias de las piezas; **temperatura** de transistores y reguladores, con el disipador que necesitan.
- **Consumo y autonomía**: potencia de cada fuente y de cada pieza, energía al día y cuánto dura una batería, también en tiempo real.
- Radios de AM y FM con varias emisoras y ruido; en el escritorio, FM a su frecuencia real (88 a 108 MHz) con ngspice nativo.

![Carga de un condensador en un análisis transitorio con ngspice](docs/img/analogico-transitorio.png)

### Arduino Uno y Nano

- ATmega328P emulado con **avr8js** y co-simulado en tiempo real con el circuito.
- **Compilación en el navegador**: escribe el `.ino` y pulsa Ejecutar. avr-gcc 7.3.0 en WebAssembly (sin servidor, sin conexión tras la primera vez) con las bibliotecas Servo, LiquidCrystal_I2C, Wire, SPI, Stepper, DHT, DallasTemperature, Keypad, MFRC522, MPU6050, RTClib, NeoPixel, Adafruit_SSD1306 y más; errores explicados en español.
- **Programación con bloques** al estilo Scratch, con el código Arduino que generan a la vista; se compila y corre igual que un sketch escrito a mano.
- También carga programas **.hex** del Arduino IDE; 21 ejemplos listos (parpadeo, serie, ADC, servo, paso a paso, L298N, encoder, teclado, 74HC595, HC-SR04, DHT11 y DHT22, DS18B20, MPU6050, DS3231, RFID, LCD y OLED I2C, WS2812…) y editor CodeMirror.
- **Monitor serie**, mandos (pulsadores, potenciómetros, sensores) y lecturas de pines y LED.

![Monitor serie con el ejemplo «Eco serie»](docs/img/arduino-monitor-serie.png)

### ATtiny85, Raspberry Pi Pico y ESP32

- **ATtiny85** emulado instrucción a instrucción, programado en Arduino y alimentado por VCC como el chip real.
- **Raspberry Pi Pico y ESP32** con **MicroPython 1.26.1** real en WebAssembly: `machine` (Pin, PWM, ADC, I2C, SPI, UART, Timer), `neopixel`, `dht`, `onewire`, `ds18x20`, `lcd_i2c`, `ssd1306`, `mpu6050`, `ds3231`, `mfrc522` y `asyncio`. El procesador no se emula (los tiempos por instrucción son aproximados) y no hay Bluetooth.
- **WiFi simulado en el ESP32**: `network`, `socket`, `requests` y `umqtt` sobre una red dentro de la aplicación, sin salida a Internet, con un navegador para las páginas de la placa y un broker MQTT. Ver [docs/simulation/red-wifi.md](docs/simulation/red-wifi.md).

### Depurador y analizador lógico

- **Depurador** para sketches y MicroPython: puntos de parada con un clic, línea siguiente, entrar, salir, variables y pila de llamadas; el circuito se detiene con el programa.
- **Analizador lógico** por placa: disparo por flanco, decodificación de **UART, I2C y SPI** y exportación a CSV y VCD (GTKWave, PulseView).

![Analizador lógico decodificando el I2C entre una Pico y una pantalla LCD](docs/img/analizador-logico-i2c.png)

### Electrónica digital

- Motor por eventos con cuatro valores (0, 1, X, Z): compuertas, biestables D, T, JK y SR, contador, multiplexores, decodificadores, sumador, relojes, sondas y visualizador hexadecimal.
- Cronogramas y tablas de verdad automáticas; las entradas se cambian con un clic en el lienzo.
- De la tabla de verdad al circuito: simplifica con mapas de Karnaugh y dibuja las compuertas, también solo con NAND o solo con NOR.

### PLC

- Programación en **Ladder (LD)**, **bloques (FBD)** y **texto estructurado (ST)** según IEC 61131-3, con temporizadores, contadores y flancos.
- Intérprete con ciclo determinista y perro guardián, valores en vivo y procesos animados: arranque y paro de un motor, semáforo con peatones, llenado de un depósito, banda transportadora y ascensor de 3 pisos.

![Programa de arranque y paro en Ladder con el PLC en RUN](docs/img/plc-ladder.png)

### Academia

- 30 tutoriales de principiante a avanzado, cada uno con su circuito o programa listo para abrir.
- Ejercicios corregidos por los mismos motores de simulación y evaluación final. El progreso se guarda en el navegador.

- **Tutor:** «¿Por qué no funciona?» revisa el circuito y el programa de Arduino en el navegador y explica cada fallo, su causa y cómo arreglarlo.
- **Modo profesor con examen:** tareas por enlace, con tiempo límite, una sola entrega y corrección automática.

![Lista de tutoriales de la Academia](docs/img/academia-lista.png)

### Prácticas

- Más de 50 proyectos de práctica de novato a experto: del LED con resistencia a una radio AM, una fuente conmutada, un control PID, una ALU de 4 bits o un ascensor con PLC.
- Cada uno con su explicación, esquema, código, resultado esperado verificado en CI y propuestas de cambios; se abren en el simulador y la copia del alumno se puede comprobar.

![Lista de proyectos de práctica](docs/img/practicas-lista.png)

### Interfaz

- **Recorrido guiado** para quien empieza: enciende un primer LED con marcas que dicen dónde hacer clic, y avanza según el estado real del circuito.
- Paneles plegables y **modo foco** con atajos: Ctrl+B (componentes), Ctrl+J (resultados), Ctrl+Alt+B (barra derecha) y Ctrl+Mayús+F (todo el lienzo). La disposición se recuerda.
- Tema claro, oscuro o el del sistema.
- **Español e inglés:** botón ES/EN en la cabecera; se recuerda en el navegador. Incluye tutoriales, prácticas, retos y corrección; el código de los ejemplos sigue en español.
- **Tableta y pantalla táctil:** tocar coloca piezas y tiende cables, un dedo desplaza el lienzo, dos dedos lo amplían y el doble toque cierra un cable. En pantallas estrechas el editor empieza sin paneles laterales.
- **Subir a un Arduino real por USB:** en la pestaña del programa, «Subir a la placa por USB» graba y verifica el programa en un Uno o Nano (Chrome, Edge o la versión de escritorio). En otros navegadores se puede descargar el .hex.
- **Versión de escritorio** (Tauri) para Windows, macOS y Linux, que se actualiza sola: ver [desktop/README.md](desktop/README.md).
- **PWA:** funciona sin conexión desde la primera visita, se puede instalar y avisa cuando hay una versión nueva.

![Modo foco: el lienzo ocupa toda la pantalla](docs/img/editor-modo-foco.png)

El [manual de usuario](docs/manual-usuario.md) explica cada pantalla paso a paso.

## Estado

| Fase | Alcance | Estado |
| --- | --- | --- |
| 1. Arquitectura | Monorepo, esquema de proyecto, contratos de motores, netlist, ngspice WASM | Terminada |
| 2. Editor visual | Dashboard, lienzo Konva, biblioteca, cables, propiedades, IndexedDB, offline básico | Terminada |
| 3. Simulación analógica | ngspice (.op/.tran/.ac), solver MNA, instrumentos | Terminada |
| 4. Arduino | avr8js (Uno, Nano), CodeMirror 6, monitor serie, co-simulación, LED que se iluminan | Terminada |
| 5. Electrónica digital | Compuertas, biestables, contador, cronogramas, tablas de verdad | Terminada |
| 6. PLC | Ladder, FBD y ST, temporizadores y contadores, procesos visuales | Terminada |
| 7. Academia | 30 tutoriales con proyecto abrible, ejercicios corregidos por los motores y evaluación | Terminada |
| 8. PWA y optimización | Offline desde la primera visita, aviso de versión nueva, carga bajo demanda, despliegue en GitHub Pages | Terminada |
| Interfaz | Tema oscuro, vista realista, 29 piezas nuevas, edición avanzada, paneles plegables y modo foco | Terminada |

Ninguna fase avanza sin que la anterior pase sus criterios de salida en CI.

## Tecnologías

React 19 + TypeScript + Vite, Konva (lienzo), CodeMirror 6, ngspice (WebAssembly), avr8js, Dexie (IndexedDB), Zod, Tailwind CSS, vite-plugin-pwa (Workbox), Vitest y Playwright. Los motores de simulación corren en Web Workers para no bloquear la interfaz. La página se sirve con una CSP estricta.

## Estructura

```text
frontend/            Aplicación React + TypeScript + Vite
  public/engines/    Motores WASM versionados (ngspice)
  src/simulation/    Contrato de motores, Workers, adaptadores
  src/stores/        Estado del editor y operaciones puras sobre el circuito
  src/modules/       Pantallas: panel de proyectos, editor de circuitos, editor de PLC y Academia
  src/storage/       Proyectos en IndexedDB (Dexie), importación y exportación
packages/
  schema/            Formato de proyecto (Zod), importación/exportación, migraciones
  netlist/           Netlist eléctrica derivada y diagnósticos de conexión
  component-sdk/     defineComponent(), registro de componentes, unidades SI
  catalog/           Catálogo de componentes, incluidas las placas con microcontrolador
  analog/            Circuito analógico intermedio, netlist SPICE y solver MNA propio
  arduino/           ATmega328P y ATtiny85 (avr8js), MicroPython, depurador, analizador lógico, co-simulación con el solver MNA, periféricos y ejemplos compilados
  digital/           Motor digital por eventos (0/1/X/Z), tablas de verdad y cronogramas
  plc/               PLC: compilador de ST, Ladder y FBD, intérprete con ciclo determinista y procesos
  academy/           Formato de los tutoriales y corrección de resultados con los motores
content/tutorials/   Tutoriales de la Academia como datos, verificados en CI
content/locales/     Traducción al inglés de tutoriales, prácticas y retos (clave = texto en español)
content/practice/    Proyectos de práctica (novato a experto), verificados en CI
engines-build/       Builds reproducibles de motores WASM y de los ejemplos de Arduino
e2e/                 Pruebas de extremo a extremo (Playwright) sobre la build de producción
docs/                Manual de usuario, arquitectura, ADRs, esquema JSON, motores y capturas (docs/img)
```

## Instalación y desarrollo

Requisitos: **Node 22** o superior y **pnpm 10** (`corepack enable` lo activa con la versión fijada en `package.json`).

```bash
git clone https://github.com/javiermendoza12345/electronics-lab.git
cd electronics-lab
pnpm install
pnpm dev          # servidor de desarrollo en http://localhost:5173
```

### Comandos

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo con recarga en caliente |
| `pnpm build` | Build de producción en `frontend/dist` |
| `pnpm --filter @elab/frontend preview` | Sirve la build de producción en local (puerto 4173) |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | Comprobación de tipos de todos los paquetes y de las E2E |
| `pnpm test` | Pruebas unitarias y de integración (Vitest), incluidos los 30 tutoriales |
| `pnpm check:licenses` | Verifica las licencias de las dependencias |
| `pnpm check` | lint + typecheck + pruebas + licencias (lo mismo que CI) |
| `pnpm e2e` | Pruebas E2E con Playwright contra `vite preview` |

Para las E2E, la primera vez instala el navegador con `pnpm exec playwright install chromium`, o usa el Chrome del sistema con `PW_CHANNEL=chrome pnpm e2e`.

Build para una subruta (la que usa GitHub Pages): `ELAB_BASE=/electronics-lab/ pnpm build`.

### Motores y ejemplos

- Regenerar ngspice WASM (requiere Docker): `engines-build/ngspice/build.sh`.
- Preparar el ngspice nativo del escritorio: `engines-build/ngspice/native.sh`.
- Regenerar los ejemplos de Arduino (requiere `gcc-avr`, `avr-libc` y `binutils-avr`): `engines-build/arduino-examples/build.sh`.

## Despliegue

La aplicación es un sitio estático. El job `pages` de `.github/workflows/ci.yml` la construye con `ELAB_BASE=/electronics-lab/` y la publica en GitHub Pages cuando todas las comprobaciones pasan en un push a `main`. Ver `docs/architecture/adr/0014-pwa-y-despliegue.md`.

Para que el job pueda publicar, GitHub Pages debe estar activado una vez en el repositorio: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Cualquier otro hosting estático sirve igual: basta con subir el contenido de `frontend/dist` (construido con el `ELAB_BASE` de la ruta donde vaya a vivir).

## Documentación

- [Manual de usuario](docs/manual-usuario.md)
- [Visión general de la arquitectura](docs/architecture/overview.md) y [decisiones (ADR)](docs/architecture/adr)
- Motores: [contrato](docs/simulation/engine-contract.md), [analógico](docs/simulation/analog.md), [ngspice WASM](docs/simulation/ngspice-wasm.md), [Arduino](docs/simulation/arduino.md), [bloques](docs/simulation/bloques.md), [MicroPython](docs/simulation/micropython.md), [depurador y analizador lógico](docs/simulation/depurador-analizador.md), [digital](docs/simulation/digital.md), [PLC](docs/simulation/plc.md)
- [Academia](docs/tutorials/academia.md) y [esquema del formato de proyecto](docs/schema/project-1.schema.json)

## Licencia

MIT. Las licencias de terceros se verifican en CI (`pnpm check:licenses`). Ver `THIRD_PARTY_NOTICES.md`.
