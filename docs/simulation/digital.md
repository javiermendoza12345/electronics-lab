# Electrónica digital (Fase 5)

## Qué se simula

- **Compuertas** de dos entradas AND, OR, NAND, NOR, XOR y XNOR, y el inversor (NOT), con símbolos rectangulares IEC.
- **Biestables** D, T y JK con flanco de subida y entradas asíncronas S y R (activas a 1, sin conectar valen 0); biestable SR asíncrono con compuertas NOR.
- **Contador binario de 4 bits** con EN (sin conectar vale 1), CLR asíncrono y acarreo CO (vale 1 en la cuenta 15).
- **Bloques combinacionales**: multiplexores de 4 a 1 (74HC153) y de 8 a 1 (74HC151), decodificadores de 2 a 4 (74HC139) y de 3 a 8 (74HC138), con la salida elegida a 0 o a 1, y sumador de 4 bits (74HC283). Sin conectar, las entradas de habilitación quedan activas y el acarreo CI vale 0. Con una entrada de selección en X solo quedan en X las salidas que dependen de ella.
- **Fuentes y salidas**: entrada lógica (0/1), reloj (hasta 10 MHz), sonda lógica y visualizador hexadecimal de 4 bits.
- La tierra vale 0 lógico. Un circuito solo con componentes lógicos no necesita tierra.

Los circuitos que mezclan componentes analógicos y lógicos dan un error explicado: la simulación mixta no está en esta fase.

## Motor (`packages/digital`)

Motor propio por eventos, sin dependencias externas, que corre en su propio Web Worker (`frontend/src/simulation/engines/digital/`).

- **Lógica de cuatro valores**: 0, 1, X (desconocido o conflicto) y Z (alta impedancia). Una entrada sin conectar vale X, salvo S, R, CLR (0) y EN (1).
- **Tiempo en nanosegundos**. Retardos: compuertas 10 ns, biestables 15 ns, biestable SR 10 ns, contador y sumador 20 ns, multiplexores y decodificadores 15 ns; entradas, relojes y sondas 0.
- **Retardo inercial**: un pulso más corto que el retardo de una compuerta no llega a su salida.
- **Arranque**: los dispositivos con memoria empiezan con su estado inicial (propiedad «Estado inicial de Q» de los biestables, contador a 0) y el resto se evalúa a partir de ahí.
- **Flancos**: solo cuenta la subida de 0 a 1. Una subida desde X no dispara; una bajada a X deja la salida en X.
- **Oscilaciones**: si al llegar al tiempo final sin relojes quedan eventos pendientes, el resultado se marca como inestable y el panel lo avisa (por ejemplo, un SR con S y R bajando a la vez).
- **Límite de eventos**: 1 000 000 por simulación (límite de recursos del contrato de motores). Si se alcanza, el cronograma se corta y el panel lo dice.

## Interfaz

En el panel de simulación, el análisis «Digital: cronograma y tabla de verdad»:

- **Tiempo final** (por defecto 10 ms, máximo 10 s) y **Simular**.
- **Valores al final** de cada sonda y visualizador, que también se ven sobre el esquema: la sonda se ilumina en verde cuando vale 1 y el visualizador muestra su dígito.
- **Cronograma**: una fila por reloj, entrada, sonda y visualizador (como bus con su valor hexadecimal); X en rojo, Z a media altura. Al pasar el ratón se leen todos los valores en ese instante.
- **Tabla de verdad**: solo para circuitos combinacionales (sin memoria ni relojes), con hasta 10 entradas. Cada combinación se deja asentar 100 µs y se leen las sondas. Las filas que no se estabilizan se marcan en rojo.
- **Entradas desde el esquema**: con el análisis digital elegido, un clic en una entrada lógica cambia su valor y vuelve a simular.

## De la tabla de verdad al circuito

- `packages/digital/src/karnaugh.ts` prueba los 3^n grupos posibles (n ≤ 4) y busca la cubierta mínima exacta: menos grupos y, a igualdad, menos literales. Las X ayudan a agrandar grupos, pero no hay que cubrirlas.
- `packages/digital/src/synthesis.ts` pasa las ecuaciones a compuertas de dos entradas sin repetir ninguna: las salidas comparten las que coinciden. En NAND y en NOR anula las negaciones dobles. Una XOR de varias variables se detecta aparte, porque en el mapa no tiene celdas vecinas.
- `frontend/src/truth-table/layout.ts` coloca las compuertas por niveles. Entre dos columnas cada conexión tiene su propia vertical, así que el dibujo no necesita buscar caminos ni etiquetas de red. `draw.ts` lo convierte en circuito con el mismo código que el asistente, que comprueba que la netlist coincide.

## Pruebas

- `packages/digital/src/digital.test.ts`: tablas de verdad de las compuertas y de un semisumador, tablas características de D, T, JK, S/R asíncronos y biestable SR, contador integrado de 0 a 15 con CO, EN y CLR, contador asíncrono de 4 bits con biestables T, retardo inercial, bucle de inversor (X), carrera del biestable SR (inestable), límite de eventos y errores de traducción.
- `packages/digital/src/combinational.test.ts`: multiplexores, decodificadores y sumador en todas sus combinaciones.
- `packages/digital/src/synthesis.test.ts` y `frontend/src/truth-table/`: mínimo de grupos comparado con fuerza bruta, y circuitos dibujados y simulados cuya tabla de verdad es la pedida.
- `frontend/src/stores/digital.test.ts`: lecturas del esquema.
- `e2e/digital.spec.ts`: tabla de verdad de una XOR, entradas cambiadas con clic en el esquema y contador de 4 bits con reloj y visualizador (10 flancos dan «A»; 20 flancos dan la vuelta a «4»), sin errores de consola ni de CSP.
