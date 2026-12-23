# ADR 0018: Exportar e importar KiCad

- Estado: propuesta (2026-12-22)

## Contexto

Un diseño hecho aquí tiene que poder seguir en una herramienta profesional, y un esquema de KiCad,
abrirse aquí para simularlo. Las conexiones de la aplicación son explícitas (cable, unión, etiqueta);
las de KiCad salen de la geometría: dos extremos en el mismo punto están unidos.

## Decisión

**Formato.** Se escribe el de KiCad 7 (`kicad_sch` 20230121, `kicad_pcb` 20221018), que abren esa
versión y todas las siguientes. Se lee desde KiCad 6. Lector y escritor de expresiones S propios, sin
dependencias; el ZIP se lee con `DecompressionStream`, con límite de tamaño.

**Exportar.** Un cable se copia tal cual solo si en KiCad no tocaría otra red; si no, esa red se une
con etiquetas. Las piezas cuyos pines se pisan se separan. La placa sale del mismo trazado que el
Gerber, con las reglas elegidas. Símbolos y huellas van en el proyecto, no dependen de la versión
de las bibliotecas de KiCad.

**Volver.** Cada símbolo lleva dos campos ocultos, `Elab_Type` y `Elab_Props`: la pieza vuelve exacta,
y si en KiCad se cambió su valor, manda el nuevo.

**Importar.** Se calculan las redes con las reglas de KiCad, hojas incluidas, y se rehacen con cables,
uniones y etiquetas. Los símbolos se reconocen por su biblioteca, y sus pines por nombre o número. Uno
desconocido pasa a ser una pieza propia con su dibujo y sin modelo: nunca se cambia por otra parecida.

**La placa importada.** El proyecto guarda el `.kicad_pcb` entero (sin identificadores ni imágenes,
comprimido) y los enlaces entre los pines del circuito y las patillas («U1.8»). Se vuelve a leer al
abrirla. Guardar solo lo que la aplicación entiende ocuparía menos, pero no permitiría devolver a
KiCad la misma placa. `board-layout.ts` la convierte en el mismo `PcbLayout` del trazado propio, así
que la vista, las reglas, el 3D, el PDF y los Gerber son los de siempre. Al exportar se devuelve el
archivo original y solo cambian los nombres de las redes y el enlace de cada huella con su símbolo; el
esquema toma de la placa las referencias y los números de patilla. Sin esquema, las piezas se
reconocen por su huella, valor y referencia, y dibuja el circuito el trazador del asistente.

## Comprobación

Con `kicad-cli` 7.0.11 y 10.0.9 (a mano, no en CI): las 49 prácticas con circuito dan en KiCad las
mismas redes que en el simulador. Al importar 54 esquemas de ejemplo de KiCad 7 y 10, ninguna red se
une con otra; solo quedan redes partidas en los que llevan señales por buses. La ida y vuelta de las
49 prácticas es una prueba automática (`roundtrip.test.ts`).

Con las 14 placas de ejemplo de KiCad 7 y tres de KiCad 10 (a mano): la revisión de reglas no da cortos
ni redes abiertas falsas; en las cinco comparadas, los Gerber coinciden con los de `kicad-cli` salvo la
letra de los rótulos; y las que se devuelven se abren en KiCad con las mismas conexiones.

## Consecuencias

- La placa importada no se edita en la aplicación, y no viaja en los enlaces para compartir.
- La letra de los rótulos de cobre y serigrafía no es la de KiCad.
- No se importan los buses entre hojas ni los modelos SPICE de los símbolos.
- El plano de tierra va sin rellenar: hay que pulsar **B** en KiCad.
- Límites del formato de piezas propias: de una pieza con más de 64 patillas se pierden las que sobran, y
  no se abre un esquema con más de 200 símbolos distintos sin equivalencia.
