# Manual de usuario de Electronics Lab

Electronics Lab es un laboratorio de electrónica y automatización que funciona entero en el
navegador. No hace falta crear una cuenta ni instalar nada: abre
<https://javiermendoza12345.github.io/electronics-lab/> y empieza a montar circuitos.

Este manual recorre la aplicación pantalla por pantalla. Las capturas se tomaron con la versión
actual de la aplicación; algunas usan los proyectos de la Academia, que puedes abrir tú mismo
para seguir los pasos.

## Contenido

1. [Primeros pasos](#1-primeros-pasos)
2. [Panel de proyectos](#2-panel-de-proyectos)
3. [El editor de circuitos](#3-el-editor-de-circuitos)
4. [Dibujar un circuito](#4-dibujar-un-circuito)
5. [Simulación analógica](#5-simulación-analógica)
6. [Arduino y otras placas](#6-arduino-y-otras-placas)
7. [Electrónica digital](#7-electrónica-digital)
8. [Programas de PLC](#8-programas-de-plc)
9. [Academia y proyectos de práctica](#9-academia)
10. [Paneles, modo foco y tema](#10-paneles-modo-foco-y-tema)
11. [Guardar, exportar e importar](#11-guardar-exportar-e-importar)
12. [Uso sin conexión e instalación](#12-uso-sin-conexión-e-instalación)
13. [Atajos de teclado](#13-atajos-de-teclado)
14. [Preguntas frecuentes](#14-preguntas-frecuentes)

---

## 1. Primeros pasos

- **Navegador recomendado:** Chrome, Edge o Firefox recientes en un ordenador. La aplicación
  funciona en tabletas, pero el editor está pensado para ratón y teclado.
- **Tus datos se quedan en tu equipo.** Los proyectos se guardan en el almacenamiento del
  navegador (IndexedDB). No se envían a ningún servidor. Si cambias de equipo o de navegador,
  exporta el proyecto a un archivo (ver [sección 11](#11-guardar-exportar-e-importar)).
- **Si es tu primera vez**, pulsa **Empezar el recorrido** en la pantalla de inicio (ver
  [Recorrido guiado](#recorrido-guiado)).
- **Para seguir aprendiendo**, ve a la **Academia**, abre un tutorial y pulsa
  **Abrir en el simulador**: tendrás un circuito ya montado para experimentar.

### Recorrido guiado

![Recorrido guiado: marcas 1 y 2 sobre los puntos que hay que unir](img/recorrido-guiado.png)

En unos tres minutos enciendes tu primer LED: colocas la pieza, la conectas, simulas y cambias
una resistencia para ver qué pasa. Cada paso señala dónde hacer clic y avanza solo cuando el
circuito está como debe, lo hagas como lo hagas.

- **Hacerlo por mí** completa el paso si te atascas.
- Si deshaces o borras algo, el recorrido vuelve al paso que falta.
- Puedes salir con la **X**. Si solo cambias de pantalla, el inicio te ofrece seguir donde lo dejaste.
- Para repetirlo: **Recorrido guiado** en la pantalla de inicio o en la paleta (**Ctrl+K**).

El circuito, «Mi primer circuito», queda guardado en tus proyectos como cualquier otro.

## 2. Panel de proyectos

![Panel de proyectos con varios proyectos guardados](img/panel-proyectos.png)

Es la pantalla de inicio. Desde aquí puedes:

| Zona | Qué hace |
| --- | --- |
| **Nuevo proyecto** | Escribe un nombre, elige el tipo y pulsa **Nuevo proyecto**. *Circuito* sirve para analógica, Arduino y digital; *Programa de PLC* abre el editor de Ladder, FBD y ST. |
| **Importar archivo .elab.json** | Abre un proyecto que exportaste antes o que te pasó otra persona. |
| **Importar de KiCad** | Abre un proyecto de KiCad, con su placa. Ver [KiCad](#kicad). |
| **Academia** | Lleva a los tutoriales. |
| **Mis proyectos** | Tarjetas con tus proyectos. Los iconos de cada tarjeta son, en orden: abrir, renombrar, duplicar, exportar y eliminar. |
| **Copia de seguridad** | Guarda todos los proyectos en un archivo o en una carpeta, y los recupera. Ver [sección 11](#copia-de-seguridad). |
| **Disponible sin conexión** | Indica que la aplicación ya está guardada en el navegador y funciona sin Internet. |
| **Diagnóstico del motor de simulación** | Comprueba que ngspice (WebAssembly) carga bien en tu navegador. Útil si una simulación no arranca. |
| **Botón de tema** (arriba a la derecha) | Cambia entre tema claro, oscuro y el del sistema. |

## 3. El editor de circuitos

![Editor de circuitos en vista realista con un Arduino Uno en marcha](img/editor-realista-arduino.png)

El editor tiene cinco zonas:

1. **Barra superior.** Volver a proyectos, nombre del proyecto, herramientas (seleccionar,
   cable, etiqueta), girar, reflejar y borrar, copiar, pegar, duplicar, **Organizar**
   (alinear, repartir, agrupar), deshacer, rehacer, **Historial de cambios**, buscador,
   asistente, el selector **Esquema / Realista**, el estado de guardado,
   el tema, **Guardar imagen** y **Exportar**.
2. **Componentes** (izquierda). La biblioteca, con buscador y categorías plegables: pasivos,
   semiconductores, fuentes, instrumentos, sensores, actuadores, visualizadores,
   electromecánicos, lógica digital y placas.
3. **Lienzo** (centro). Donde se monta el circuito. Abajo a la izquierda están el zoom,
   **Encuadrar todo** y **Modo foco**, con la posición del puntero en la rejilla. La rueda del
   ratón amplía donde apuntas y arrastrar con el botón derecho mueve la vista.
4. **Simulación** (abajo). Elige el análisis, ajusta sus parámetros y pulsa **Simular**, o
   **Ejecutar** en tiempo real. Aquí aparecen resultados, gráficas, el programa del Arduino y el
   monitor serie.
5. **Propiedades y Netlist** (derecha). Propiedades del elemento seleccionado (o del proyecto si
   no hay nada seleccionado) y la lista de redes eléctricas, con los avisos de conexión.

La **barra de estado** inferior muestra el análisis elegido, su estado y el número de
componentes y cables. Sus botones ▶ y ■ inician y paran la simulación desde cualquier sitio.

### Varios proyectos en pestañas

Encima del editor hay una fila de **pestañas**, como en un navegador o en un IDE. Cada proyecto
que abres (desde el panel, desde la Academia o con el botón **+**) se queda en su pestaña, y
puedes pasar de uno a otro sin perder nada: cada pestaña conserva su **historial de deshacer**,
el zoom y el encuadre, la selección, los resultados y la **simulación en marcha** (un Arduino
sigue ejecutándose mientras trabajas en otro circuito).

- **+** abre un proyecto guardado en una pestaña nueva, o crea un circuito o un programa de PLC.
- Para **cerrar** una pestaña, pulsa su ✕ o haz clic con la rueda del ratón. Lo pendiente se
  guarda antes.
- **Arrastra** una pestaña para cambiar el orden. Con el teclado: ← y → para moverte entre
  pestañas, **Supr** para cerrar la seleccionada.
- Las pestañas abiertas **se recuerdan al recargar**. Ir al panel de proyectos o a la Academia no
  las cierra: el enlace **Pestañas** de la cabecera te devuelve a ellas.
- Hay un máximo de 12 pestañas; al abrir la decimotercera se cierra la que llevas más tiempo
  sin usar.

### Vista realista y vista de esquema

El selector **Esquema / Realista** de la barra superior cambia el dibujo de las piezas sin
tocar el circuito. La vista **realista** (por defecto) muestra las piezas como son: bandas de
color en las resistencias, LED que brillan, la placa Arduino con sus pines rotulados y la
polaridad marcada con **+** y **−** (la patilla larga es el ánodo). La vista **esquema** usa
los símbolos normalizados.

![El mismo circuito en vista de esquema](img/editor-esquema-arduino.png)

Los pines están en el mismo sitio en las dos vistas, así que puedes cambiar en cualquier
momento.

La **protoboard** también tiene dibujo realista: placa blanca, raíles con franja roja (+) y azul
(−) y el canal central para los circuitos integrados. Suelta una pieza de forma que sus patas
caigan sobre los agujeros y quedará pinchada: cada columna de cinco agujeros (a–e y f–j) es una
misma red y cada raíl recorre la placa de lado a lado. La protoboard siempre se dibuja debajo de
las piezas.

## 4. Dibujar un circuito

### Colocar componentes

- Haz clic en una pieza de la biblioteca y luego clic en el lienzo. Mantén **Mayús** para
  colocar varias seguidas. También puedes **arrastrarla** al lienzo.
- Usa el buscador (**Buscar componente…**) para encontrarla por nombre.
- Con una pieza seleccionada: **R** la gira 90°, **F** la refleja y **Supr** la borra (junto con
  los cables que dependen de ella).

### Trazar cables

1. Haz clic en un **pin** (los círculos en los extremos de cada pieza) para empezar un cable.
   También puedes elegir antes la herramienta cable con **W**.
2. Haz clic en zonas vacías para añadir **codos**.
3. Termina con un clic en otro pin, en una unión o encima de otro cable (crea una **unión en T**).
   Un **doble clic** en vacío termina el cable en una unión libre. **Esc** cancela.

Los cables se dibujan con codos redondeados. Selecciona uno para cambiar su **color** en el panel
de propiedades; **Auto** lo colorea según la red.
Con **L** colocas **etiquetas de red**: dos etiquetas con el mismo nombre quedan conectadas
aunque no haya un cable entre ellas. En la vista realista se dibujan como un **terminal
redondo**: rojo para la alimentación (`VCC`, `5V`, `+12V`…), negro para tierra (`GND`) y azul
para las demás señales.

### Editar propiedades

![Fuente seleccionada con sus propiedades a la derecha](img/editor-propiedades.png)

Al seleccionar una pieza, el panel derecho muestra su referencia (R1, V1, …) y sus valores. Los
valores admiten prefijos del SI: `4k7`, `10u`, `1meg`, `100n`.

### Seleccionar, organizar y deshacer

- Arrastra en una zona vacía para seleccionar con un rectángulo (**Mayús** suma a la
  selección). **Ctrl+A** selecciona todo.
- **Ctrl+C**, **Ctrl+X**, **Ctrl+V** y **Ctrl+D** copian, cortan, pegan y duplican.
- **Organizar** alinea y reparte la selección. **Ctrl+G** agrupa y **Ctrl+Mayús+G** desagrupa;
  un grupo se mueve arrastrando cualquiera de sus piezas.
- **Ctrl+Z** y **Ctrl+Y** deshacen y rehacen. El menú **Historial de cambios** describe cada
  paso y deja volver a cualquiera de ellos.

### Netlist y avisos

El panel **Netlist** lista cada red con los pines que une (`N001: V1.+, R1.1, VM1.+`). Si algo
está mal conectado (un pin suelto, un circuito sin tierra, una fuente en cortocircuito) aparece
un aviso aquí antes de simular. Cuando todo está bien verás **Sin problemas de conexión**.

> Todo circuito analógico necesita una **Tierra** (categoría Fuentes). Es la referencia de 0 V.

## 5. Simulación analógica

En el panel **Simulación**, elige el **Análisis**:

| Análisis | Para qué sirve | Parámetros |
| --- | --- | --- |
| **Punto de operación (DC)** | Tensiones y corrientes en reposo | Motor |
| **Transitorio** | Cómo cambian las señales con el tiempo (carga de un condensador, una fuente alterna) | Paso, tiempo final, motor |
| **Respuesta en frecuencia (AC)** | Ganancia y fase frente a la frecuencia (filtros) | Frecuencia inicial y final, puntos por década, motor |
| **Tiempo real (Arduino y mandos)** | Simulación continua con placas, pulsadores y potenciómetros | — |
| **Digital: cronograma y tabla de verdad** | Circuitos lógicos | Tiempo final |

Hay dos **motores** analógicos: **ngspice** (el simulador SPICE de referencia, compilado a
WebAssembly) y el **MNA propio**, más rápido para circuitos sencillos.

### Punto de operación y sondas

![Punto de operación de la ley de Ohm con la sonda sobre un cable](img/analogico-punto-operacion.png)

Tras simular, los **voltímetros** y **amperímetros** muestran su lectura en el lienzo, y abajo
aparecen tres tablas: instrumentos, tensiones de red y corrientes de rama. La netlist marca la
tensión de cada red. **Pasa el ratón por encima de un cable** para ver una sonda con su tensión y
las corrientes que lo recorren, como si midieras con un polímetro. **Netlist SPICE enviada a
ngspice** despliega el texto exacto que se simuló.

### Avisos didácticos

Si algo se rompería en un montaje real, encima de los resultados aparece un aviso y la pieza
se marca con un triángulo en el lienzo: un **LED que se quemaría** (y si le falta la
resistencia en serie), un **LED al revés**, una **resistencia de 1/4 W sobrecargada**, una
**corriente excesiva** en la fuente o en la placa Arduino (casi siempre un cortocircuito) o un
**condensador electrolítico invertido**. Cada aviso explica el porqué y enlaza al tutorial de
la Academia que lo enseña, que se abre en otra pestaña. Pulsa el nombre de la pieza para
seleccionarla.

### Armar un circuito desde una descripción

Pulsa la **varita** de la barra superior (o búscalo en Ctrl+K). El asistente prepara el encargo y monta
el resultado; el modelo de lenguaje lo pones tú, en el chat de IA que prefieras:

1. **Describe el circuito**: qué debe hacer, con qué se alimenta y qué piezas quieres usar.
2. **Copiar instrucciones** y pégalas en tu chat. Llevan tu descripción y la lista de piezas.
3. **Pega aquí su respuesta**. Verás el circuito ya colocado y cableado, con su explicación.

**Añadir al circuito** lo pone en el lienzo, al lado de lo que ya tengas, y se deshace de una vez con
Ctrl+Z. Si incluye una placa, su programa queda en la pestaña **Programa**.

Antes de añadirlo se comprueba que las piezas, los terminales y los valores existan, que haya tierra
y que no haya cortocircuitos. Si algo falla, **Copiar corrección** te da el mensaje para pedir el
arreglo en el mismo chat. El tutor avisa además de lo que se montaría pero no funcionaría bien, como
un LED sin resistencia. La aplicación no envía nada, y la IA puede equivocarse: revisa el resultado.
Durante un examen sin ayudas el asistente está desactivado.

### Crear un circuito desde una tabla de verdad

Pulsa el botón de la **cuadrícula con una marca** de la barra superior (o búscalo en Ctrl+K):

1. Elige un ejemplo o el número de **entradas** (de 2 a 4) y añade hasta 8 salidas. Los nombres se pueden cambiar.
2. Pulsa cada salida para ponerla a 0, a 1 o a **X** (una combinación que no importa). También puedes
   pulsar las celdas del mapa.
3. El **mapa de Karnaugh** rodea los grupos con los colores de la lista, que dice qué término da cada uno.
   Debajo queda la ecuación más corta.
4. En **Compuertas** elige con cuáles montarlo: AND, OR y NOT agrupando unos o ceros, solo NAND o solo NOR.
   El número entre paréntesis es cuántas hacen falta. Las salidas comparten las que coinciden.

**Añadir al circuito** lo dibuja con entradas lógicas y sondas que llevan los nombres de la tabla. Pulsa
**Simular** para comprobar que su tabla de verdad es la que has escrito; ahí las entradas salen por orden
alfabético. Durante un examen sin ayudas está
desactivado.

### Tutor: ¿por qué no funciona?

![El tutor explica por qué el relé no se activa](img/tutor.png)

Si el circuito no hace lo que esperas, pulsa **¿Por qué no funciona?** en la barra de estado
(también está en la paleta de órdenes, Ctrl+K). El tutor revisa el montaje sin que tengas que
simular y, para cada problema, dice **qué pasa**, **por qué** y **cómo se arregla**, empezando
por el que conviene resolver primero.

- Detecta, entre otros: falta de tierra o de fuente, terminales sueltos, cortocircuitos, LED al
  revés o sin resistencia, resistencias demasiado grandes, tensión insuficiente, interruptores
  abiertos, voltímetros en serie y amperímetros en paralelo, transistores en corte o sin
  saturar, relés que no se activan y piezas dañadas.
- Con un Arduino lee también el programa: falta de `pinMode`, pin equivocado, `analogWrite` en un
  pin sin PWM, entradas al aire o `Serial.begin` olvidado.
- En **Preguntar por** eliges una pieza concreta, por ejemplo «D1 · LED».
- **Señalar en el lienzo** selecciona las piezas implicadas y **Repasar el tema** abre el
  tutorial que lo explica.

El análisis se hace en tu navegador con reglas fijas, sin enviar nada ni usar servicios externos,
y se actualiza al cambiar el circuito. No revisa los programas de PLC, y en los osciladores y
circuitos de alterna solo comprueba las conexiones.

### Transitorio

![Carga de un condensador en un análisis transitorio](img/analogico-transitorio.png)

Las señales aparecen en una gráfica. A la izquierda puedes marcar qué señales mostrar
(instrumentos y tensiones de red). El **osciloscopio** de la biblioteca hace lo mismo para la
señal que mida.

### Barrido y Monte Carlo

Con **Simular** eliges cuántas veces se resuelve el circuito:

- **Barrido de un valor:** elige una pieza y una propiedad, y entre qué valores cambia. Verás cómo
  depende de ella la medida que elijas y todas las curvas superpuestas.
- **Monte Carlo (tolerancias):** las piezas reales no valen exactamente lo que dicen. Se simulan
  muchos circuitos con valores al azar dentro de la tolerancia, y se muestra el reparto de los
  resultados, cuántos quedan dentro del margen que aceptes y qué piezas influyen más.

### Temperatura y disipadores

La pestaña **Temperatura** calcula cuánto se calienta cada diodo, transistor y regulador, y qué
disipador necesita (en °C/W: cuanto menor, más grande). El disipador se pone en las propiedades
de la pieza. Sin él, un transistor que pasa de su límite se quema y un regulador se apaga.

### Consumo y autonomía

La pestaña **Consumo** aparece tras un punto de operación o un transitorio, y también en tiempo
real mientras corre un Arduino. Muestra:

- La **potencia** que gasta el circuito, la energía al día y en 30 días, según las horas de uso.
- Lo que entrega cada fuente y, fuera del tiempo real, en qué piezas se va.
- Si el circuito tiene una **batería**, la carga que le queda y cuánto durará, o cuánto tarda en
  llenarse si se está cargando. Si no la tiene, elige una en **¿Y con una batería?** y verás lo que
  duraría en lugar de la fuente.

En tiempo real se suma lo que gasta la propia placa (unos 45 mA un Uno), que es un valor típico y no
una medida. La corriente que da un ATtiny85 por sus pines se cuenta aparte, no sale de su batería.

### Batería y panel solar

- **Batería que se descarga** (categoría Fuentes): pila AA, AAA, de 9 V, de botón, NiMH, de litio o de
  plomo. Su tensión baja al gastarse. Para verlo en una gráfica, haz un transitorio de horas con un
  paso de unos segundos, o sube **Acelerar la descarga**.
- **Panel solar:** da una corriente proporcional a la **Luz**. En tiempo real la cambias en
  **Mandos**.

### Tiristores, triacs y optoacopladores

- Un **tiristor** o un **triac** se dispara por la puerta y se apaga cuando su corriente pasa por
  cero. Para verlo, usa un transitorio de varios ciclos de una fuente alterna.
- Un **optotriac** (MOC30xx) deja que un Arduino dispare un triac sin unión eléctrica entre los dos
  lados. El de cruce por cero sirve para encender y apagar, no para regular.

> En un montaje real, la tensión de la red puede matar. Practica con un transformador de 12 o 24 V.

### Instalaciones eléctricas de casas y empresas

La categoría **Instalación eléctrica** tiene las piezas de una casa, un taller o una empresa:
acometidas de una, dos y tres fases, termomagnéticos, interruptor diferencial (ICFT), barras,
apagadores, contactos con aparatos, focos y equipos de 220 V; y para la industria, botones, luces
piloto, contactor, relé de sobrecarga y motor trifásico. Vienen a 127/220 V y 60 Hz, como en
México; la tensión se cambia en las propiedades de la acometida.

1. Coloca una **acometida**. Ya trae el neutro unido a la tierra física: no hace falta el símbolo
   de tierra.
2. Pasa cada fase por su termomagnético y llévala a los apagadores y contactos. Los cables toman
   solos el color de su conductor: fases en negro, rojo y azul, neutro en gris y tierra en verde.
3. Pulsa **Ejecutar** y toca las piezas en el dibujo, o usa la pestaña **Mandos**: los apagadores,
   los termomagnéticos y los aparatos se quedan como los dejas; los botones de arranque y paro solo
   actúan mientras los pulsas.

- **Protecciones.** Un termomagnético se dispara por calor si la corriente supera la nominal durante
  un rato, y al instante en un cortocircuito. El diferencial corta cuando parte de la corriente se
  va a tierra. Tócalo para volver a cerrarlo; si la falla sigue ahí, se dispara otra vez. El disparo
  por calor va diez veces más rápido que el real para no esperar: se cambia en sus propiedades.
- **Fallas para ensayar.** En un contacto o en un equipo fijo elige un cortocircuito, la fase tocando
  la carcasa, una fuga por humedad o una persona tocando la fase, y mira qué protección actúa.
- **Avisos.** «¿Por qué no funciona?» encuentra un apagador puesto en el neutro y los aparatos sin
  tierra física: son peligrosos aunque todo parezca funcionar.
- **Motores.** El motor gira según el orden de las fases, toma unas seis veces su corriente al
  arrancar y, sin una fase, se queda zumbando hasta que el relé de sobrecarga lo para.
- **Calculadora.** En **Calculadoras → Protección y calibre** escribe la potencia, la tensión y la
  distancia: da la corriente, el termomagnético, el cable de cobre y la caída de tensión.

En **Prácticas** hay ocho ejemplos listos para abrir, del foco con su apagador al inversor de giro de
un motor trifásico.

Límites: los cables del dibujo no tienen resistencia (la caída de tensión se calcula aparte); no hay
planos arquitectónicos con canalizaciones, arranque estrella-triángulo, variadores, temporizadores
ni fotoceldas. El motor va siempre a plena carga. Es una herramienta para aprender: no sustituye la
norma ni a un electricista calificado.

### Radio: varias emisoras y ruido

Las antenas de AM y FM admiten hasta cuatro emisoras y ruido de fondo en sus propiedades. Tras un
transitorio, la vista **Emisoras** dice cuál se oye, y cuánto se cuelan las demás. Para simular FM
entre 88 y 108 MHz usa la [versión de escritorio](../desktop/README.md) con el motor ngspice, un
paso de 0,25 ns y unos 0,35 ms: tarda unos segundos.

## 6. Arduino y otras placas

Coloca un **Arduino Uno** o **Arduino Nano** (categoría Placas), conecta tus piezas a sus pines
y elige el análisis **Tiempo real (Arduino y mandos)**. El microcontrolador ATmega328P se emula
de verdad (avr8js), ciclo a ciclo, y su salida se resuelve junto al resto del circuito.

Las pestañas del panel inferior son:

- **Programa U1:** escribe tu código (o [prográmalo con bloques](#programar-con-bloques)) y pulsa
  **Compilar**, elige un **Ejemplo** y pulsa **Cargar**, o usa **Cargar .hex**. **Descargar .ino** guarda el código fuente.
- **Monitor serie U1:** lo que el programa envía con `Serial.print`, y una caja para enviarle
  texto.
- **Mandos:** pulsadores, interruptores, potenciómetros y sensores que puedes accionar mientras
  la simulación corre.
- **Lecturas:** corriente y brillo de cada LED, estado de cada pin de la placa.

Pulsa **Ejecutar** para arrancar y **Detener** para parar. Junto al botón se ve el tiempo
simulado y la velocidad respecto al tiempo real (`1.00×`). En el lienzo los LED se encienden, el
LED «L» de la placa parpadea y los instrumentos se actualizan en vivo.

![Monitor serie con el ejemplo «Eco serie»](img/arduino-monitor-serie.png)

**Ejemplos incluidos:** Parpadeo, Pulsador y LED, Eco serie, Lectura analógica, Servo SG90,
Motor paso a paso, Distancia HC-SR04, Temperatura y humedad DHT11, Pantalla LCD I2C, Temperatura
y humedad DHT22, Temperatura DS18B20, Inclinación MPU6050, Reloj DS3231, Tarjetas RFID RC522,
Pantalla OLED 128×64, NEMA 17 con A4988, Motor con puente H L298N, Encoder rotativo, Teclado 4×4,
Ocho LED con un 74HC595 y Tira WS2812. El comentario inicial de cada uno dice cómo se conecta.

### Pantalla OLED, DHT22 y motor NEMA 17

- **Pantalla OLED 128×64:** SDA a A4 y SCL a A5 (21 y 22 en el ESP32, GP4 y GP5 en la Pico). Se
  programa con `Adafruit_SSD1306` y `Adafruit_GFX`, y en MicroPython con `ssd1306`. Lo dibujado
  aparece al llamar a `display()` (o a `show()`). Si queda en negro, revisa la dirección (0x3C o
  0x3D). Con ella vienen siete fuentes de GFX, como `Fonts/FreeSans9pt7b.h`. El desplazamiento
  automático (`startscroll…`) no se simula.
- **DHT22:** se conecta como el DHT11 y mide con un decimal, de −40 a 80 °C. Cambia la temperatura y
  la humedad en **Mandos**.
- **NEMA 17 con A4988:** cada pulso de STEP avanza un paso (200 por vuelta) hacia donde diga DIR;
  MS1, MS2 y MS3 eligen el micropaso. VMOT necesita una fuente aparte de 8 a 35 V con el negativo
  unido a GND; si no se mueve, **Lecturas** dice por qué. No se simula la pérdida de pasos: un motor
  real necesita acelerar poco a poco, como hace el ejemplo. En la Pico y el ESP32, genera los pulsos
  con el pin y no con un PWM de más de 5 kHz, del que el circuito solo ve el valor medio.

### Puente H, encoder, teclado y 74HC595

- **Puente H L298N:** mueve dos motores de CC en los dos sentidos. La pila del motor va entre **+12V**
  y **GND**, con la masa unida a la de la placa. IN1 e IN2 eligen el sentido (iguales, frena) y un
  PWM en ENA regula la velocidad. Sin conectar, ENA y ENB hacen de puente y el motor va a tope. El
  chip pierde unos 2 V, como el real. **Lecturas** dice qué hace cada puente.
- **Encoder rotativo:** en **Mandos**, gíralo paso a paso con las flechas y pulsa su eje con **SW**. El
  módulo no lleva resistencia en SW: usa `INPUT_PULLUP`. No se simulan los rebotes.
- **Teclado 4×4:** pulsa las teclas en el propio esquema o en **Mandos**. Se programa con la biblioteca
  `Keypad`; en MicroPython, el ejemplo lo lee sin biblioteca.
- **74HC595:** une OE con GND y SRCLR con VCC; si no se encienden las salidas, suele faltar una de las
  dos. Funciona con `shiftOut()` y por SPI. Para más salidas, lleva QH′ al SER del siguiente.

### Sensores y módulos: DS18B20, MPU6050, DS3231 y RFID RC522

- **DS18B20:** necesita una resistencia de 4,7 kΩ entre DQ y VDD; sin ella no responde y **Lecturas** lo
  dice. Varios sensores comparten el mismo pin, porque cada uno tiene su número de serie. Bibliotecas:
  `OneWire` y `DallasTemperature`; en MicroPython, `onewire` y `ds18x20`.
- **MPU6050:** inclínalo con sus dos mandos. Mientras se mueve, el giroscopio marca la velocidad.
  Biblioteca: `Adafruit_MPU6050`. No se simulan el pin INT, el procesador DMP ni el ruido.
- **DS3231:** empieza con la hora de tu ordenador, o sin poner en hora si lo eliges en sus propiedades,
  y avanza con el tiempo simulado. Biblioteca: `RTClib`. Comparte la dirección 0x68 con el MPU6050:
  para usar los dos, une AD0 del MPU6050 con VCC (pasa a 0x69).
- **RFID RC522:** va a **3,3 V**; con 5 V el real se estropea, y aquí no responde. En **Mandos**, acerca la
  tarjeta o el llavero, con el UID que fijes en sus propiedades. Sus bloques se leen y se escriben con
  la clave de fábrica, y lo escrito se pierde al detener. Biblioteca: `MFRC522`. No se simulan los
  permisos de cada bloque, los bloques de valor ni el pin IRQ.

En la Pico y el ESP32, los módulos `mpu6050`, `ds3231` y `mfrc522` son de esta aplicación: MicroPython no
trae uno oficial. Para usar tu programa en una placa real, busca el de tu módulo o copia el código de
`packages/arduino/src/micropython/lib/` del repositorio, adaptándolo.

### Usar tu propio código

Escribe el sketch en el editor de la pestaña **Programa** y pulsa **Compilar**, o directamente
**Ejecutar**: igual que «Subir» en el Arduino IDE, compila el código que ha cambiado antes de
arrancar. El compilador es el mismo avr-gcc 7.3.0 del IDE de Arduino, con el núcleo Arduino
1.8.6, convertido a WebAssembly: corre dentro de tu navegador, sin enviar el código a ningún
servidor. La primera vez descarga unos 6 MB; desde entonces funciona sin conexión.

- Como en el IDE, puedes llamar a funciones que defines más abajo.
- Si hay errores, se listan con su línea y una explicación en español (por ejemplo «Falta un
  punto y coma»), y se marcan en el editor; pasa el ratón por la marca para leer el mensaje.
- Tras compilar se ve cuánta memoria flash y RAM usa el programa.
- **Bibliotecas disponibles:** Servo, LiquidCrystal_I2C, LiquidCrystal, Wire (I2C), SPI,
  SoftwareSerial, EEPROM, Stepper, DHT (DHT11/DHT22), OneWire y DallasTemperature (DS18B20),
  Keypad (teclado 4×4), MFRC522 (RFID), Adafruit_MPU6050, RTClib (DS3231), Adafruit_NeoPixel (WS2812),
  Adafruit_GFX y Adafruit_SSD1306 (OLED). Basta con su `#include`, como en el IDE.

¿Ya tienes el programa compilado en el Arduino IDE? Usa **Programa → Exportar binario
compilado** y carga en **Cargar .hex** el archivo que **no** termina en `with_bootloader`.

### Programar con bloques

En la pestaña **Programa** de un Arduino Uno, un Nano o un ATtiny85, pulsa **Bloques**. Se abre a
toda la ventana: a la izquierda arrastras bloques, como en Scratch, y a la derecha ves el código
Arduino que generan.

![Programar con bloques: a la derecha, el código que generan](img/bloques.png)

1. Lo que metas en **al encender la placa** se hace una vez (`setup()`); lo de **por siempre** se
   repite sin parar (`loop()`). Un bloque suelto, sin encajar, se ve apagado y no hace nada.
2. Pulsa **Probar en el circuito**: compila el programa y lo ejecuta con tus piezas.
3. **Volver al circuito** deja los bloques en el panel inferior, y **Ampliar los bloques** los
   vuelve a abrir. En **Ejemplo** hay ocho programas ya hechos.

- `pinMode`, `Serial.begin` y las bibliotecas se añaden solos según los bloques que uses.
- Las variables no necesitan tipo: se elige `bool`, `long` o `float` según lo que guardes en ellas.
- Si un pin se usa para dos cosas incompatibles, sale un aviso junto a los bloques.
- **Contar con…** cuenta hacia atrás solo si los dos límites son números escritos en el bloque.
- El engranaje de **si** añade casos, y el de una función, parámetros.
- Los bloques se guardan con el proyecto y van en los enlaces y las copias. Si dos personas editan a
  la vez los mismos bloques, queda el último cambio.

Con **Código** sigues a mano a partir de lo generado. Los bloques se conservan, pero el camino
contrario no existe: si cambias el código, al volver a **Bloques** se sustituye (antes te avisa).
**Depurar** va línea a línea por el código generado. El ATtiny85 no tiene los bloques de servo, DHT,
pantallas y puerto serie, y la Pico y el ESP32 se programan solo con MicroPython.

### ATtiny85, Raspberry Pi Pico y ESP32

Están también en la categoría Placas y se usan igual, con estas diferencias:

- **ATtiny85:** se programa en Arduino, pero es un chip suelto: aliméntalo entre **VCC** y **GND**
  (de 2,7 a 5,5 V). En el código los pines son 0 a 4 (PB0 a PB4). No tiene puerto serie; para
  enviar texto usa `SoftwareSerial`. Bibliotecas: SoftwareSerial y EEPROM.
- **Raspberry Pi Pico y ESP32:** se programan en **MicroPython**. Tu programa es `main.py` y se
  ejecuta al pulsar **Ejecutar**, sin compilar. Los errores y lo que escribas con `print` salen en
  **Monitor serie**. Módulos disponibles: `machine`, `neopixel`, `dht`, `onewire`, `ds18x20`,
  `lcd_i2c`, `ssd1306`, `mpu6050`, `ds3231`, `mfrc522` y `asyncio`. Sus pines trabajan a 3,3 V.

En la Pico y el ESP32 el intérprete de MicroPython es el real. El procesador no se emula, pero
cada instrucción tarda casi lo mismo que en la placa: lo normal es que un programa se desvíe un 10 o
un 20 %. El circuito mira los pines cada 20 µs, así que no verá bien pulsos más cortos hechos a mano;
el analizador lógico sí los muestra. No hay Bluetooth, y no se pueden cargar programas `.uf2` ni
sketches de Arduino en ellas.

### WiFi en el ESP32

El ESP32 se conecta a una red **simulada**, que vive dentro de la aplicación y no tiene salida a
Internet. Para probarla, carga uno de los ejemplos **WiFi** y pulsa **Ejecutar**. Todo se ve en la
pestaña **WiFi** del panel:

- **Red WiFi:** el nombre es `Laboratorio` y la clave, `electronica`. Es inventada: no pongas la de tu
  casa. Aquí ves la dirección de cada placa y lo que le va pasando. Desmarca **Router encendido** para
  comprobar si tu programa sabe reconectarse.
- **Navegador:** escribe la dirección de tu placa (por ejemplo, `192.168.1.50`) y pulsa **Abrir**. Los
  enlaces, los formularios y la recarga automática funcionan; el JavaScript de la página no se ejecuta.
- **MQTT:** muestra todos los mensajes que pasan por el broker y permite publicar otros. El filtro
  admite `+` (un nivel) y `#` (todos los siguientes).

En la red también hay dos servicios para tus programas:

- `http://api.lab`: datos de prueba en JSON (`/hora`, `/clima?ciudad=Lima` y `/eco`, que devuelve la
  petición que recibe). El tiempo es inventado.
- `broker.lab`, puerto 1883: broker MQTT sin usuario ni clave. Las direcciones `test.mosquitto.org`,
  `broker.hivemq.com` y `broker.emqx.io`, habituales en los tutoriales, llevan a este mismo broker.

Módulos: `network` (conectarse a una red o crear la propia), `socket` (TCP), `requests`,
`umqtt.simple`, `umqtt.robust` y los servidores de `asyncio`. Varias placas del mismo circuito
pueden hablar entre sí. No hay `https`, UDP ni `ntptime`.

Para pasar el programa a un ESP32 real, cambia el nombre y la clave por los de tu red y las
direcciones `.lab` por servidores que existan.

### Depurar paso a paso

1. En la pestaña **Programa**, haz clic en el margen junto a un número de línea (o pulsa **F9**) para
   poner un punto de parada.
2. Pulsa **Depurar**. Cuando el programa llega a esa línea, se detiene antes de ejecutarla, y con él
   todo el circuito.
3. Usa **Línea siguiente**, **Entrar** (en la función a la que llama), **Salir** (de la función
   actual) y **Continuar**. **Terminar** cierra el depurador.

A la izquierda se ven las variables de la función, las globales y la pila de llamadas; en rojo, las
que han cambiado desde la parada anterior. Al depurar un sketch se compila sin optimizar, así que
va algo más lento y ocupa más que el programa normal, que no se toca.

![Depurador detenido en una línea, con las variables a la vista](img/depurador.png)

### Analizador lógico

La pestaña **Analizador lógico U1** dibuja los niveles de los pines de la placa mientras está abierta.

- **Ventana** (o la rueda del ratón) cambia la escala y **Parar vista** congela el dibujo; arrastra
  para moverte por la captura.
- **Disparo** espera a que un pin suba o baje y deja la vista fija en ese momento; **Rearmar** espera
  otro.
- **Decodificar** traduce los pulsos: bytes de un puerto serie (**UART**, con la velocidad detectada
  sola), direcciones y datos **I2C**, o bytes **SPI**.
- **CSV** abre la captura en una hoja de cálculo y **VCD** en GTKWave o PulseView.

![Analizador lógico decodificando I2C](img/analizador-logico-i2c.png)

## 7. Electrónica digital

Monta el circuito con compuertas (AND, OR, NOT, NAND, NOR, XOR…), biestables (D, T, JK, SR),
el contador de 4 bits, multiplexores, decodificadores, el sumador de 4 bits, **Entradas lógicas**, **Relojes**, **Sondas lógicas** y el
**Visualizador hexadecimal**. Elige el análisis **Digital: cronograma y tabla de verdad** y
pulsa **Simular**.

![Compuerta AND con sus dos entradas a 1 y la tabla de verdad](img/digital-tabla-verdad.png)

- **Haz clic en una entrada lógica** del lienzo para cambiarla entre 0 y 1; la simulación se
  repite sola.
- Las sondas se iluminan cuando su señal vale 1.
- **Cronograma** dibuja cada señal en el tiempo; **Tabla de verdad** prueba todas las
  combinaciones de las entradas.
- El simulador usa cuatro valores: 0, 1, X (desconocido) y Z (alta impedancia).

## 8. Programas de PLC

Crea un proyecto de tipo **Programa de PLC** en el panel de proyectos. El editor de PLC tiene
tres lenguajes de la norma IEC 61131-3, cada uno en su pestaña:

![Arranque y paro de un motor en Ladder, con el PLC en RUN](img/plc-ladder.png)

- **Ladder (LD):** escalones con contactos NA `-| |-` y NC `-|/|-`, flancos `-|P|-` y `-|N|-`,
  bobinas `-( )-`, `-(/)-`, set `-(S)-` y reset `-(R)-`, temporizadores TON, TOF, TP y contadores
  CTU, CTD. Haz clic en una casilla y luego en un elemento de la barra para colocarlo. **Unir
  abajo** y **+ Rama** crean ramas en paralelo.
- **Bloques (FBD):** arrastra bloques (AND, OR, XOR, NOT, temporizadores, contadores, R_TRIG,
  F_TRIG, SR, RS, comparadores, aritmética, SEL) y cablea de una salida a una entrada.
- **Texto estructurado (ST):** código con resaltado y comprobación de errores.

![El mismo programa en bloques FBD](img/plc-fbd.png)

![El mismo programa en texto estructurado](img/plc-st.png)

Cada lenguaje guarda su propio programa; el PLC ejecuta el de la pestaña activa.

**Para probarlo:**

1. Elige un **Ejemplo** y pulsa **Cargar ejemplo**, y un **Proceso** para el panel derecho:
   *Arranque y paro de un motor*, *Semáforo con paso de peatones*, *Llenado de un depósito*,
   *Banda transportadora* o *Ascensor de 3 pisos*.
2. Ajusta el **Ciclo (ms)** del autómata si lo necesitas (10 ms por defecto).
3. Pulsa **RUN**. Acciona los mandos del proceso (por ejemplo **Marcha** y **Paro**) y observa
   las salidas, los pilotos y la animación.
4. **Valores en vivo** muestra cada variable mientras el PLC corre; los contactos y bobinas
   activos se dibujan en verde.
5. Pulsa **STOP** para parar. Si cambias el programa en marcha, el aviso te pide pulsar STOP y
   RUN para cargarlo.

La tabla **Variables** asigna a cada nombre su tipo y su dirección (`%IX0.0` entradas,
`%QX0.0` salidas).

## 9. Academia

![Lista de tutoriales de la Academia](img/academia-lista.png)

30 tutoriales en tres niveles:

- **Principiante:** introducción, tensión, corriente y resistencia, ley de Ohm, serie,
  paralelo, multímetro, protoboard y LED.
- **Intermedio:** condensadores, bobinas, diodos, transistores, electrónica digital, Arduino,
  sensores, actuadores, comunicación serie y de la tabla de verdad al circuito.
- **Avanzado:** electrónica analógica, amplificadores operacionales, ADC y DAC, PWM,
  I2C/SPI/UART, programación avanzada, PLC, Ladder, automatización industrial y sistemas de
  control.

![Lección de la ley de Ohm](img/academia-leccion.png)

Cada lección trae objetivo, materiales, diagrama, pasos, código (si lo hay), resultado
esperado y errores frecuentes. **Abrir en el simulador** crea una copia del circuito en tus
proyectos para que puedas cambiarla sin miedo. Los **ejercicios** se corrigen con los mismos
motores de simulación, y la **evaluación** final se aprueba con el 70 %. El progreso se guarda en
este navegador.

### Proyectos de práctica

![Lista de proyectos de práctica](img/practicas-lista.png)

La sección **Prácticas** (en la cabecera) reúne más de 50 proyectos completos en cinco niveles:
novato (pilas, resistencias y LEDs), básico (Arduino desde cero), intermedio (transistores,
fuentes, lógica, sensores y pantallas), avanzado (operacionales, osciladores, motores y PLC) y
experto (radio AM, amplificador clase AB, fuente conmutada, control PID, inversor SPWM,
ecualizador, ALU de 4 bits, semáforo de cruce y ascensor con PLC). Los botones de arriba filtran
por tipo: analógico, Arduino, digital o PLC.

Cada ficha explica cómo funciona el circuito, muestra el esquema y el código, dice qué hacer en
el simulador y qué resultado esperar, y propone cambios para experimentar. **Abrir en el
simulador** crea tu copia en Mis proyectos (**Empezar de nuevo** crea otra limpia), y
**Comprobar mi copia** la verifica con los mismos criterios que el original, por ejemplo después
de montarla tú mismo. Todos los resultados esperados se comprueban en CI con los motores de
simulación; los circuitos analógicos, siempre con ngspice, el motor por defecto del editor.

### Tareas y exámenes para el profesor

En **Prácticas → Modo profesor** creas una tarea a partir de una práctica, un reto o un proyecto
tuyo y obtienes un enlace para tus alumnos. Cada alumno la resuelve en su navegador y te devuelve
otro enlace con su entrega, que se corrige de nuevo cuando la abres.

![Un examen en marcha, con la cuenta atrás](img/examen.png)

Marca **Es un examen con tiempo límite** para ponerle una duración de 1 a 300 minutos:

- El enunciado no se ve hasta que el alumno escribe su nombre y pulsa **Empezar el examen**. La
  cuenta atrás aparece en la página del examen y en el editor, y no se para al recargar ni al
  cerrar la pestaña.
- El tutor, la comprobación automática y la edición a la vez con otra persona se desactivan, salvo
  que permitas las ayudas al crear el examen.
- Hay una sola entrega. Al acabarse el tiempo se cierra con lo que haya guardado.
- En la entrega ves la nota, el tiempo empleado y si se cerró por tiempo.

Como la aplicación no tiene servidor, las horas las pone el equipo del alumno: sirven para
organizar un examen en clase, pero no impiden que alguien cambie el reloj o use otro navegador.

### En inglés

Con el botón **EN** de la cabecera, los tutoriales, las prácticas, los retos y los mensajes de la
corrección también aparecen en inglés. El código de los ejemplos y lo que escriben en el monitor
serie o en el LCD siguen en español.

## 10. Paneles, modo foco y tema

En una ventana pequeña el editor empieza ya con la barra derecha y los resultados ocultos. Para
repartir el espacio a tu gusto:

- **Arrastra el borde** de un panel para cambiar su tamaño; doble clic en el borde lo devuelve al
  automático.
- **Pulsa la franja** de un panel lateral oculto para abrirlo encima del circuito, sin encogerlo. El
  de componentes se cierra al elegir una pieza; el de propiedades, con la X o Esc. La chincheta lo
  deja fijo.
- **Doble clic en una pieza** abre sus propiedades si la barra derecha está oculta.

También puedes ocultar y mostrar los paneles con el teclado:

| Acción | Atajo | Botón |
| --- | --- | --- |
| Ocultar o mostrar **Componentes** | Ctrl+B | Icono junto a «Componentes» |
| Ocultar o mostrar **Simulación** (resultados) | Ctrl+J | Icono a la derecha del panel de simulación |
| Ocultar o mostrar la **barra derecha** | Ctrl+Alt+B | Icono junto a «Propiedades» |
| **Modo foco** (todo el lienzo) | Ctrl+Mayús+F | Botón junto al zoom, sobre el lienzo |

![Modo foco: los paneles se reducen a una franja y el lienzo ocupa la pantalla](img/editor-modo-foco.png)

Con los resultados ocultos, la barra de análisis sigue a mano para simular. En la barra
derecha, **Propiedades** y **Netlist** se pliegan por separado haciendo clic en su título. La
disposición se recuerda la próxima vez que abras el editor.

El botón de tema alterna **claro → oscuro → sistema**:

![Editor con el tema oscuro](img/editor-oscuro.png)

## 11. Guardar, exportar e importar

- **Guardado automático:** cada cambio se guarda en el navegador. La barra superior muestra
  **Guardado en este navegador**. **Ctrl+S** fuerza el guardado al momento.
- **Exportar** (barra superior o tarjeta del proyecto) descarga un archivo `.elab.json` con el
  proyecto completo. Es la forma de pasar un proyecto a otro equipo; para guardarlos todos, usa la
  [copia de seguridad](#copia-de-seguridad).
- **Importar archivo .elab.json** (panel de proyectos) lo abre de nuevo, sin pérdidas.
- **Compartir enlace** crea una URL que lleva el proyecto comprimido dentro (tras el `#`, que
  el navegador nunca envía al servidor) y la copia al portapapeles. Quien la abra recibe su
  propia copia en su navegador; no se sube nada a ningún sitio. Los circuitos grandes dan
  enlaces largos: si un programa de mensajería los corta, envía el archivo exportado.
- **Guardar imagen** genera una **imagen PNG** de la vista actual o un **dibujo SVG** del
  esquema, para informes y presentaciones. También saca la **placa de circuito impreso**: PDF a
  tamaño real para calcar, Gerber para fabricarla, vista 3D y [proyecto de KiCad](#kicad).
- **Montar en protoboard, cable por cable** (en el mismo menú) te guía para armar el circuito de
  verdad. Ver [montaje en protoboard](#montaje-en-protoboard).
- **Diseñar la placa** (en el mismo menú) abre la ventana de diseño:
  - **Una o dos caras.** A dos caras, el autoenrutador traza las pistas con vías; el **plano de
    tierra** rellena la cara de abajo y une todas las tierras.
  - **Reglas (DRC).** Mide pistas finas, pistas demasiado juntas, cortocircuitos, agujeros, borde
    y redes sin unir según cómo la vayas a fabricar (fabricante, tóner o rotulador). Haz clic en
    un aviso para verlo en la placa.
  - **Materiales.** Agrupa las piezas iguales, suma su precio para las placas que quieras y se
    descarga en CSV. Los precios son orientativos (diciembre de 2026) y puedes poner los tuyos;
    cada línea enlaza a la búsqueda en Tayda, LCSC, DigiKey o Mouser.
- **Varias pestañas o ventanas del navegador.** Puedes abrir la aplicación en más de una
  pestaña del navegador a la vez. Si el mismo proyecto está abierto en dos y lo cambias en una,
  la otra muestra un aviso y **deja de guardar** para no borrar tus cambios: elige **Usar la otra
  versión** o **Conservar esta versión**. Si solo cambió el nombre, se actualiza sin preguntar.

### Montaje en protoboard

Elige **Guardar imagen → Montar en protoboard, cable por cable**. La aplicación reparte tu circuito
en una protoboard real de 400 u 830 puntos (o en varias, si es grande) y te da un paso por pieza y
por cable, con los agujeros exactos: «La patilla larga (+) en c5 y la corta en c6».

- El orden es el de un montaje a mano: integrados, cables cortos, piezas de la más baja a la más alta,
  módulos y Arduino, repaso sin tensión y, al final, la alimentación.
- Pulsa **Hecho, siguiente** o las flechas ← y → del teclado. El avance se guarda en el navegador,
  así que puedes dejarlo a medias; si cambias el circuito, los pasos empiezan de nuevo.
- **Acercar al paso** amplía la zona donde trabajas y **Ver terminado** enseña el montaje completo.
- Las compuertas, biestables y contadores se convierten en chips reales (74HC08, CD4013…) con su
  alimentación. Cada entrada lógica es un cable que cambias del raíl + al − para poner 1 o 0.
- La colocación es propia de la guía: usa las medidas de las piezas reales y no la posición del
  esquema, aunque hayas dibujado una protoboard en él.
- Relés, motores, sensores en módulo, pantallas y placas quedan fuera, unidos con cables.
- No montes nunca en una protoboard un circuito conectado a la red eléctrica. La guía avisa si alguna
  fuente pasa de 42 V.

### Informe de práctica en PDF

**Guardar imagen → Informe de práctica (PDF)** prepara un informe en hojas A4 listo para
entregar. A la izquierda se rellena y a la derecha se ve cada hoja tal como saldrá.

- **Qué lleva.** Autor, asignatura, profesor y fecha; objetivo; esquema y lista de materiales;
  procedimiento; programa de la placa, si hay; mediciones; gráficas; avisos de la simulación y
  conclusiones. Las secciones que dejes vacías no salen, salvo las conclusiones, que dejan
  renglones para escribirlas a mano.
- **Mediciones y gráficas.** Salen del último análisis del circuito tal como está. Si no hay, o si
  has cambiado el circuito, pulsa **Medir el circuito**. En un transitorio o una respuesta en
  frecuencia eliges qué señales aparecen; en digital van la tabla de verdad y el cronograma.
- **En tiempo real** se incluyen las lecturas de un instante: abre el informe con el circuito en
  marcha o en pausa, y pulsa **Tomar las lecturas de ahora** para actualizarlas. No lleva gráficas.
- **Dónde se guarda.** El objetivo, el procedimiento y las conclusiones van con el proyecto,
  también si lo compartes. Tu nombre, asignatura y profesor se quedan en este navegador.

### KiCad

[KiCad](https://www.kicad.org) es un programa libre y profesional para diseñar placas.

**Llevar un circuito a KiCad.** Elige **Guardar imagen → Proyecto de KiCad (esquema y placa en
ZIP)**, o pulsa **Proyecto de KiCad** en la ventana **Diseñar la placa** para llevarte la placa con
las caras y las reglas que hayas elegido ahí. Descomprime el ZIP y abre el archivo `.kicad_pro` con
KiCad 7 o posterior. Dentro van el esquema, la placa con sus pistas, y los símbolos y huellas que usan.

- Si la placa tiene plano de tierra, pulsa **B** en el editor de placas para rellenarlo.
- Los puentes de cable salen como huellas **JP**. KiCad marca sus extremos como sin conectar, porque
  los une un cable soldado y no una pista.

**Traer un proyecto de KiCad.** En el panel de proyectos pulsa **Importar de KiCad** y elige el ZIP de
la carpeta del proyecto. Si el esquema tiene una sola hoja, basta el `.kicad_sch`; si tiene varias,
selecciónalas todas a la vez. Añade el `.kicad_pcb` para traer también la placa. Sirven los archivos de KiCad 6 en adelante.

- Las piezas conocidas (resistencias, condensadores, diodos, transistores, operacionales, puertas
  74xx y 40xx, 555, reguladores, Arduino…) se pueden simular. Las demás conservan su dibujo y sus
  conexiones, pero no se simulan. Al importar se te dice cuáles son.
- Un transistor o un diodo que no esté en el catálogo usa otro modelo, y también se avisa.
- KiCad suele dibujar la alimentación solo como un nombre (`+5V`): para simular, conecta ahí una fuente.
- Las señales que pasan de una hoja a otra por un bus quedan sin unir.
- El código de Arduino y los ajustes de simulación no viajan a KiCad ni vuelven de él.

**La placa de KiCad.** Si el ZIP trae la placa, se guarda con el proyecto. **Diseñar la placa** la
enseña tal como la hiciste, con sus pistas, zonas y capas interiores, y de ella salen la vista 3D, el
PDF para calcar, los Gerber y el proyecto de KiCad.

- **Reglas** revisa si se puede fabricar y la compara con el circuito: dice qué piezas faltan en uno
  de los dos y qué conexiones no coinciden.
- **Actualizar desde KiCad** cambia la placa por otra versión del archivo. En un proyecto sin placa el
  botón es **Traer placa de KiCad**: une cada pieza por su referencia (`R1`, `U2`…).
- En **Placa** puedes elegir **Trazado automático** para ver la que hace la aplicación.
- Una placa sin esquema (`.kicad_pcb` solo) también se abre: el circuito se dibuja a partir de sus
  conexiones. Con muchas patillas se ponen etiquetas en vez de cables.
- La placa se ve, pero no se edita aquí: mueve las piezas y las pistas en KiCad.
- Si tiene zonas sin rellenar, pulsa **B** en KiCad y guárdala antes de traerla.
- Al volver a KiCad, ábrela con la misma versión con la que se hizo o con una posterior.
- Los enlaces para compartir no llevan la placa, porque ocupa demasiado. El archivo exportado sí.

### Copia de seguridad

Los proyectos viven solo en tu navegador: si borras sus datos, se pierden. En el panel de
proyectos, **Copia de seguridad** guarda en un solo archivo todos los proyectos con sus versiones,
tus piezas propias y tu progreso en la Academia. No incluye los ajustes de la aplicación (tema,
idioma, precios de materiales) ni los exámenes en curso.

- **Guardar copia en un archivo** crea un `.elab.gz`. Guárdalo fuera del equipo.
- **Copia automática en una carpeta** guarda una copia cada 10 minutos, mientras la aplicación esté
  abierta y si algo cambió. Quedan las 10 últimas y una por día de los 30 últimos días con cambios.
  Con una carpeta de OneDrive, Google Drive o Dropbox, la copia también sube a la nube. Funciona en
  Chrome, Edge y la aplicación de escritorio. El navegador puede pedir permiso otra vez al volver a
  abrirlo: pulsa **Reanudar** en el panel de proyectos.
- **Restaurar** abre una copia y muestra qué proyectos contiene y en qué se diferencian de los tuyos.
  Marca los que quieras recuperar. No se borra nada: si reemplazas un proyecto, lo que tenías queda
  en su historial de versiones.

### Versiones del proyecto

La aplicación conserva versiones anteriores de cada proyecto mientras trabajas. Ábrelas desde el
botón **Historial de cambios → Versiones del proyecto…** (en un PLC, el botón **Versiones del
proyecto**).

![Comparación de una versión con la actual](img/versiones.png)

- **Guardar versión** crea una con nombre, que no caduca. De las automáticas se conservan 40.
- La comparación pinta en el esquema lo **añadido** (verde), **borrado** (rojo), **modificado**
  (naranja) y **movido** (morado), superpuesto o lado a lado, y muestra las líneas de código que
  cambian. En **Comparar con** puedes elegir otra versión en vez de la actual.
- **Restaurar esta versión** guarda antes lo que tienes ahora. En un circuito, el esquema también
  vuelve con **Deshacer**.

### Editar con otra persona

Dos personas pueden editar el mismo proyecto a la vez, cada una en su navegador:

1. Quien invita abre **Compartir enlace → Editar a la vez con otra persona…**, pulsa **Crear
   invitación** y envía el enlace.
2. La otra persona lo abre, pulsa **Unirme** y devuelve el código que aparece.
3. Quien invita pega el código y pulsa **Conectar**.

![Dos personas en el mismo circuito](img/colaborar.png)

Se ven el cursor y la selección de la otra persona. **Deshacer** solo deshace lo tuyo. Cada una
guarda su propia copia, que conserva al terminar. La conexión es directa: si una de las redes la
bloquea (pasa en algunas empresas y datos móviles), prueben en la misma red. Si se corta, crea
otra invitación.

### Galería

En **Galería** hay circuitos compartidos por la comunidad para buscar y abrir como copia.
**Compartir mis circuitos** crea un enlace con uno o varios de tus proyectos, o abre una propuesta
en GitHub para añadir uno a la galería (hace falta cuenta de GitHub y la propuesta es pública).

![Galería de circuitos](img/galeria.png)

> Si borras los datos del navegador, también se borran tus proyectos. Exporta los importantes.

## 12. Uso sin conexión e instalación

La aplicación es una PWA: tras la primera visita queda guardada en el navegador y funciona sin
Internet, incluido el motor ngspice. Cuando aparece **Disponible sin conexión** en el panel de
proyectos ya puedes desconectarte.

Para instalarla como una aplicación más, usa el icono de instalar de la barra de direcciones
(Chrome, Edge) o **Compartir → Añadir a pantalla de inicio** (Safari en iPhone y iPad). Cuando
haya una versión nueva verás un aviso con **Actualizar ahora**.

### Versión y novedades

Junto al título del panel de proyectos está el número de versión: al pulsarlo se ven las novedades
de cada una. La aplicación de escritorio avisa cuando hay una versión nueva; **Actualizar y
reiniciar** la descarga, guarda tus proyectos y la instala. Con **Más tarde** el aviso no vuelve
hasta que abras de nuevo la aplicación o pulses **Buscar actualizaciones** en esa misma ventana.

## 13. Atajos de teclado

El panel de propiedades muestra una chuleta cuando no hay nada seleccionado.

| Atajo | Acción |
| --- | --- |
| Clic en un pin | Empezar un cable |
| Clic / doble clic en vacío | Codo / terminar el cable en vacío |
| W · L · V (o S) | Herramienta cable · etiqueta · selección |
| Esc | Cancelar el cable o la herramienta, quitar la selección |
| R · F · Supr | Girar · reflejar · borrar |
| Ctrl+Z · Ctrl+Y | Deshacer · rehacer |
| Ctrl+C · Ctrl+X · Ctrl+V · Ctrl+D | Copiar · cortar · pegar · duplicar |
| Ctrl+A | Seleccionar todo |
| Ctrl+G · Ctrl+Mayús+G | Agrupar · desagrupar |
| Ctrl+S | Guardar ya |
| Rueda, pellizco en el panel táctil, + y − | Acercar o alejar |
| Mayús + rueda | Desplazar en horizontal |
| Botón derecho o central + arrastrar, o Espacio + arrastrar | Mover la vista |
| Ctrl+B · Ctrl+J | Ocultar biblioteca · ocultar resultados |
| Ctrl+Alt+B | Ocultar la barra derecha |
| Ctrl+Mayús+F | Modo foco |
| F9 (en el editor de código) | Poner o quitar un punto de parada |

En macOS usa **Cmd** en lugar de Ctrl.

## 14. Preguntas frecuentes

**La simulación dice que hay un problema de conexión.** Mira el panel **Netlist**: indica el pin
o la red afectada. Lo más habitual es olvidar la **Tierra** o dejar un pin sin cable.

**El LED no se enciende.** Comprueba la polaridad (el **+** es el ánodo y va hacia la tensión
positiva) y que haya una resistencia en serie. En la pestaña **Lecturas** verás su corriente.

**El Arduino no arranca.** Elige el análisis **Tiempo real** y mira la pestaña **Programa**:
si el código no compila, allí se listan los errores con su línea.

**La velocidad baja de 1.00×.** El equipo no llega a simular en tiempo real; el resultado sigue
siendo correcto, solo va más lento. Cerrar otras pestañas ayuda.

**ngspice no carga.** Abre **Diagnóstico del motor de simulación** en el panel de proyectos. Mientras
tanto puedes usar el motor **MNA propio**.

**¿Dónde están mis proyectos?** En el almacenamiento de este navegador y de este equipo. Para
llevarlos a otro sitio, exporta e importa el archivo `.elab.json`.
