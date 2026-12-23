# Programar con bloques

Los bloques son otra forma de escribir el sketch de una placa Arduino (Uno, Nano o ATtiny85). El
simulador no sabe nada de ellos: se traducen a C++ y siguen el camino de siempre (avr-gcc en el
navegador y emulador).

## Piezas

| Archivo | Qué hace |
| --- | --- |
| `frontend/src/blocks/state.ts` | Formato guardado |
| `frontend/src/blocks/generate.ts` | Traduce los bloques a un sketch y da avisos. No usa Blockly |
| `frontend/src/blocks/definitions.ts`, `toolbox.ts` | Bloques propios y cajón por categorías |
| `frontend/src/blocks/examples.ts` | Programas de ejemplo |
| `frontend/src/blocks/csp-styles.ts` | Estilos de Blockly compatibles con la CSP |
| `frontend/src/components/BlocksEditor.tsx` | Área de trabajo; se descarga al usarla |

## Guardado

`bloques.json`, junto a `sketch.ino` en la unidad de código de la placa. No cambia el esquema del
proyecto, así que enlaces, copias, versiones y edición a la vez funcionan sin más. Contiene el JSON
de Blockly, si los bloques están activos y la huella del sketch que generaron: si el sketch ya no
coincide, se cambió a mano, y volver a los bloques pide confirmación. En la edición a la vez el
archivo entero es una sola entrada: gana el último cambio.

## Tipos

Los bloques no tienen tipos. El generador deduce `bool`, `long` o `float` para cada variable,
parámetro y función a partir de lo que se guarda en ellos, repitiendo la pasada hasta que nada
cambia. Un `int` tiene 16 bits en estas placas, así que sigue también el rango de cada cuenta y la
hace en 32 bits si no cabe (`analogRead(A0) * 5000L`). La división siempre da decimales.

## Estilos y CSP

Blockly inserta etiquetas `<style>`, que `style-src 'self'` bloquea. Con `css: false` y un
renderizador propio que redefine `injectCSS_`, el mismo CSS se carga en `adoptedStyleSheets`. El CSS
común se obtiene pidiéndole a Blockly que lo inserte en un árbol que no está en la página.

## Añadir un bloque

1. Definición en `definitions.ts` (textos con `t()`) y su sitio en `toolbox.ts`.
2. Traducción a C++ en `generate.ts`.
3. Texto en inglés en `frontend/src/app/locales/en/`.

Las pruebas compilan con el avr-gcc de verdad todos los bloques del cajón y todos los ejemplos, para
el Uno y para el ATtiny85.
