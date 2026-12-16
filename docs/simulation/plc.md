# PLC (Fase 6)

## Qué se simula

Un autómata programable con 16 entradas digitales (%IX0.0 … %IX1.7), 16 salidas (%QX0.0 … %QX1.7) y 4 palabras analógicas de entrada y de salida (%IW0 … %IW3, %QW0 … %QW3, INT). El programa se escribe en uno de los tres lenguajes de IEC 61131-3 que cubre esta fase:

- **Ladder (LD)**: escalones en una rejilla de 8 columnas y hasta 8 ramas en paralelo. Contactos NA, NC y de flanco (P, N); bobinas normal, negada, Set y Reset; temporizadores TON, TOF y TP; contadores CTU y CTD.
- **Diagrama de bloques (FBD)**: entradas, salidas, AND, OR, XOR, NOT, comparadores, suma, resta, multiplicación, división, SEL y los bloques de función estándar.
- **Texto estructurado (ST)**: `PROGRAM … END_PROGRAM` con bloques `VAR` (y `AT %IX0.0`), asignación, `IF/ELSIF/ELSE`, `CASE` con rangos y listas, `FOR … BY`, `WHILE`, `REPEAT`, `EXIT`, `RETURN`, llamadas a bloques de función con `:=` y `=>`, y las funciones ABS, SQRT, TRUNC, MIN, MAX, LIMIT, SEL y las conversiones `X_TO_Y`.

Tipos: BOOL, INT (16 bits), DINT (32 bits), REAL y TIME (`T#1m30s`, `T#500ms`). Bloques de función: TON, TOF, TP, CTU, CTD, CTUD, R_TRIG, F_TRIG, SR y RS.

Cada proyecto guarda los tres programas; se ejecuta el de la pestaña activa.

## Motor (`packages/plc`)

1. **ST** se analiza (léxico y sintaxis propios) a un árbol sintáctico.
2. **Ladder** y **FBD** se traducen al mismo árbol:
   - en Ladder, la corriente avanza columna a columna; las uniones verticales hacen un OR de las filas que unen; la salida de cada celda queda en una variable oculta, que la interfaz usa para pintar la corriente;
   - en FBD, las compuertas se convierten en expresiones y los bloques de función y las salidas en sentencias ordenadas por dependencias. Una realimentación entre compuertas es un error; a través de un bloque de función se admite y lee la salida del ciclo anterior.
3. El compilador comprueba los tipos y las direcciones y genera código para una **máquina de pila**. Los errores llevan su línea (ST), su celda («escalón:fila:columna») o su bloque.
4. El **intérprete** ejecuta ese código sin `eval` ni `new Function`, con un perro guardián de 200 000 instrucciones por ciclo y fallo de ejecución en la división entera por cero. Un fallo para el PLC (STOP) e indica la línea, la celda o el bloque.

### Ciclo de escaneo determinista

Cada ciclo copia la imagen de entradas, ejecuta el programa entero y publica la imagen de salidas. El tiempo del PLC avanza exactamente el periodo del ciclo (10 ms por defecto, de 1 a 1000 ms), no el tiempo de reloj, así que la misma secuencia de entradas da siempre las mismas salidas, ciclo a ciclo. Los temporizadores usan ese tiempo.

En el navegador el PLC corre en su propio Web Worker al ritmo del reloj real (unos 30 fotogramas por segundo con E/S, variables y corriente de Ladder). Si el equipo no llega, va más despacio en lugar de saltarse ciclos.

## Procesos visuales

| Proceso | Entradas | Salidas |
| --- | --- | --- |
| Arranque y paro de un motor | %IX0.0 marcha (NA), %IX0.1 paro (NC), %IX0.2 relé térmico (NC, se queda disparado) | %QX0.0 contactor KM1, %QX0.1 piloto de marcha, %QX0.2 piloto de avería |
| Semáforo con paso de peatones | %IX0.0 interruptor de marcha, %IX0.1 pulsador de peatones | %QX0.0 rojo, %QX0.1 ámbar, %QX0.2 verde, %QX0.3 peatones rojo, %QX0.4 peatones verde |
| Llenado de un depósito | %IX0.0 marcha, %IX0.1 paro (NC), %IX0.2 nivel bajo, %IX0.3 nivel alto, %IX0.4 consumo, %IW0 nivel (‰) | %QX0.0 bomba, %QX0.1 válvula de vaciado, %QX0.2 alarma |

Los contactos NC valen 1 sin accionar, como en un cuadro real. El semáforo cuenta los ciclos con verde a la vez para vehículos y peatones y lo avisa. El depósito avisa si se desborda. Sin proceso, el panel ofrece un interruptor por cada entrada %IX0.0 … %IX0.7.

## Pruebas

- `packages/plc/src/st.test.ts`: expresiones, desbordamiento de INT, sentencias de control, funciones, errores de compilación con su línea, perro guardián y división por cero.
- `packages/plc/src/fb.test.ts`: TON, TOF, TP, CTU, CTD, R_TRIG, F_TRIG, SR y RS ciclo a ciclo.
- `packages/plc/src/exit-criteria.test.ts`: **criterio de salida**. Los ejemplos de arranque-paro y de semáforo, escritos en ST, Ladder y FBD, dan exactamente las mismas salidas en los mismos ciclos; el semáforo nunca da verde a la vez a vehículos y peatones; el depósito se llena hasta el sensor alto.
- `e2e/plc.spec.ts`: en Chrome real, el arranque-paro con los tres lenguajes, el semáforo en FBD, un escalón dibujado a mano y el perro guardián de un bucle sin fin.

## Pendiente

- Importar y exportar PLCopen XML (TC6) para llevar el programa a OpenPLC.
- Varias POU (funciones y bloques de función del usuario) y tareas con prioridades.
