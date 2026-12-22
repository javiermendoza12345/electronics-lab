# Simulación analógica (Fase 3)

## Flujo

1. El editor deriva la netlist (`@elab/netlist`) del esquema actual.
2. `lowerToAnalog` la traduce al circuito intermedio `AnalogCircuit` usando el modelo `analog` de cada componente del catálogo. Si hay diagnósticos de error, la simulación no empieza y se muestran.
3. `AnalogSimulator` (`frontend/src/simulation/analog/simulator.ts`) la envía al motor elegido, cada uno en su Web Worker:
   - **ngspice**: `toSpice` genera la netlist SPICE (visible en el panel), el Worker la ejecuta y `fromSpice` devuelve los vectores por id de red y nombre de elemento.
   - **MNA**: `mnaOperatingPoint` o `mnaTransient` sobre el mismo circuito.
4. El panel de simulación muestra tablas (punto de operación), formas de onda (transitorio) o diagramas de Bode (AC). Las lecturas de voltímetros, amperímetros y osciloscopios aparecen también en el esquema y las tensiones de red en la netlist, mientras el circuito no cambie.

## Componentes y modelos

| Componente | Elemento | Notas |
| --- | --- | --- |
| Resistencia | R | |
| Potenciómetro | 2 × R | Dividido según la posición del cursor (mínimo 1 mΩ por tramo) |
| Condensador (y electrolítico) | C | Tensión inicial como condición `uic` |
| Bobina | L | Corriente inicial como condición `uic` |
| Fuente de tensión continua / alterna | V | La alterna es `SIN(offset amplitud frecuencia 0 0 fase)` y `AC amplitud fase` |
| Fuente de corriente continua | I | |
| Diodo | D | 1N4148 (IS 2,52 nA, N 1,752, RS 0,568 Ω) y 1N4007 (IS 7,03 nA, N 1,81, RS 0,034 Ω) |
| LED | D | Rojo 1,8 V, verde 2,1 V, amarillo 2,0 V, azul y blanco 3,0 V a 10 mA (N 2, RS 2 Ω) |
| Interruptor | R / nada | Cerrado: 1 mΩ. Abierto: sin elemento |
| Voltímetro | sonda | No carga el circuito |
| Amperímetro | V de 0 V | Mide la corriente que entra por `+` |
| Osciloscopio | 2 sondas | CH1 y CH2 respecto a la referencia |

## Varias emisoras y ruido

Cada antena suma hasta cuatro emisoras (frecuencia, tono e intensidad propios) y un ruido de fondo. El ruido es una suma determinista de 16 portadoras cercanas a las emisoras, con la frecuencia moviéndose despacio (`noiseTones` en `ir.ts`): el mismo proyecto da siempre el mismo resultado y en los dos motores. No se usa `TRNOISE` de ngspice porque recorta el paso de tiempo y altera la amplitud del circuito LC.

La vista **Emisoras** (`tuning.ts`) reconoce cada emisora por su tono de audio en la señal que se escucha, y da la separación entre las dos más fuertes y la relación con el ruido. Necesita tonos distintos.

## Barrido y Monte Carlo

`frontend/src/stores/variation.ts` prepara la lista de circuitos y `useSimulation` los resuelve uno tras otro con el motor elegido; se puede detener y se conservan los ya resueltos.

- **Barrido:** una propiedad numérica de una pieza entre dos valores, lineal o logarítmico (2 a 100 circuitos).
- **Monte Carlo:** cada resistencia, condensador, bobina y ganancia de transistor se multiplica por un factor de una normal cuya σ es un tercio de la tolerancia, recortada en la tolerancia (2 a 500 circuitos). La semilla se guarda en el proyecto, así que el sorteo se puede repetir.

## Análisis térmico

`thermal.ts` calcula la potencia que disipa cada diodo, transistor y regulador con las tensiones ya resueltas, y la temperatura de su unión: `Tj = Ta + P · RθJA`, o `Ta + P · (RθJC + 0,5 + Rθ del disipador)` si lleva uno. En un transitorio se usa la media de la segunda mitad. Las resistencias térmicas son valores típicos de las hojas de datos (`PACKAGE_THERMAL`).

### Efecto del calor

`heat.ts` repite la simulación con cada pieza a la temperatura que dio la anterior, hasta que coinciden (0,5 °C). Está activado por defecto; la casilla «Efecto del calor» lo quita y entonces todo se simula a 27 °C. Si ninguna pieza se aparta 5 °C de esos 27, se simula una sola vez.

- **Diodos, LED y bipolares:** IS y la tensión térmica con las ecuaciones de SPICE (unos −2 mV/°C); la ganancia sube con `T^1,5`.
- **MOSFET:** la transconductancia baja con `T^−1,5` y el umbral 3 mV/°C.
- **Zener:** deriva de la serie BZX79, negativa por debajo de 5 V y positiva por encima.
- **7805 y LM317:** al llegar a 150 °C bajan su salida hasta quedarse ahí. Es la media de lo que hace el chip real, que se apaga y se enciende. Si la corriente la impone la carga (fuente de corriente), protegerse no lo enfría y se deja su salida normal.
- **Embalamiento térmico:** si cada grado trae más de un grado, la temperatura sube hasta el tope del modelo (250 °C).
- Las piezas sin datos térmicos (LED, puente, 555, relés) están a la temperatura del aire.
- En AC las temperaturas salen del punto de operación.

Los modelos calientes se escriben con los parámetros de siempre (IS, N, NF, BF, KP…), no con la opción `TEMP` de ngspice, para que los dos motores resuelvan lo mismo.

No se simula cómo se va calentando: el transitorio muestra el circuito ya caliente. El tiempo real (Arduino) sigue a 27 °C, y las resistencias y las piezas con modelo SPICE propio no cambian.

## ngspice nativo (escritorio)

La versión de escritorio lleva la misma versión de ngspice como ejecutable aparte, más rápido y sin el límite de memoria de WebAssembly. Es lo que permite simular FM a su frecuencia real (88 a 108 MHz: paso de 0,25 ns y más de un millón de puntos). `native.ts` envía la netlist al lado Rust (`desktop/src-tauri/src/spice.rs`), que solo admite una lista cerrada de instrucciones (una pieza SPICE importada no puede leer archivos ni ejecutar órdenes), la ejecuta y devuelve el archivo binario de resultados. Si el ejecutable falta, se usa el de WebAssembly.

## Límites

- Transitorio de paso fijo con un máximo de 200 000 puntos. En la versión de escritorio con el motor ngspice, 4 000 000 (y 40 millones de valores guardados en total).
- AC solo con ngspice (de 1 a 1000 puntos por década).
- Sin ruptura inversa en los diodos, y sin capacidad de unión salvo en los conectados a un transformador: en ngspice llevan 15 pF (`WINDING_DIODE_CAPACITANCE`), porque sin ella el paso de tiempo se reduce sin fin cuando el rectificador se corta.

## Pruebas

- `packages/analog/src/analog.test.ts`: solver MNA frente a soluciones analíticas, traducción del esquema y netlist SPICE exacta.
- `frontend/src/simulation/analog/practice-ngspice.test.ts`: todas las prácticas, retos y tutoriales analógicos, con sus variaciones y ejercicios, en ngspice WASM.
- `frontend/src/simulation/analog/cross-engine.test.ts`: ngspice WASM real frente a MNA y frente a la solución analítica (RC, RLC, diodos, rectificador, filtro AC).
- `packages/analog/src/heat.test.ts` y `frontend/src/stores/thermal.test.ts`: derivas con la temperatura, equilibrio térmico, embalamiento y protección de los reguladores.
- `frontend/src/simulation/analog/radio.test.ts`: radios de AM y FM, cuatro emisoras con ruido y, si está compilado el ngspice nativo, FM a 92, 98 y 104 MHz.
- `e2e/advanced-simulation.spec.ts`: Monte Carlo, barrido, temperatura y emisoras en el navegador.
- `e2e/simulation.spec.ts`: el circuito dibujado con el ratón se simula en el navegador con los dos motores.

## Circuitos grandes (motor MNA)

A partir de 30 incógnitas el solver usa una matriz dispersa (`packages/analog/src/mna/sparse.ts`); por debajo, la densa. El orden de eliminación (Markowitz con umbral) se elige una vez y se reutiliza mientras los pivotes sigan siendo estables. Si la matriz parece singular, decide la densa, así que los avisos son los mismos en los dos casos.
