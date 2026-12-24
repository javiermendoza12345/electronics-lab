# Editor de circuitos (Fase 2)

## Coordenadas

- Todo se guarda en unidades de rejilla enteras. El lienzo dibuja 10 px por unidad con zoom 1.
- Un componente tiene `position` (origen del símbolo), `rotation` (0, 90, 180, 270, horario) y `flipped` (espejo horizontal, aplicado antes del giro). Los pines de cada definición están en coordenadas enteras, así que siguen en la rejilla en cualquier orientación.
- Los cables se dibujan ortogonales: entre dos vértices no alineados se inserta un codo, primero horizontal. Al crear un cable se guardan los vértices canónicos (codos incluidos).

## Interacción

| Acción | Resultado |
| --- | --- |
| Clic en la biblioteca y clic en el lienzo, o arrastrar | Coloca un componente (Mayús para varios) |
| Clic en un pin | Empieza un cable |
| Clic en vacío durante un trazo | Añade un codo |
| Clic en pin, unión o cable | Termina el trazo; sobre un cable crea una unión en T |
| Doble clic en vacío | Termina el cable en una unión libre |
| W, L, V | Herramientas cable, etiqueta, selección |
| R, F, Supr | Girar, reflejar, borrar (borra en cascada cables y etiquetas dependientes) |
| Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+A, Ctrl+S | Historial, portapapeles interno, seleccionar todo, guardar ya |
| Arrastrar en vacío | Selección por rectángulo (Mayús suma) |
| Rueda (con o sin Ctrl), +, − | Zoom |
| Mayús+rueda; Espacio, botón derecho o botón central + arrastrar | Mover la vista |

## Catálogo

12 componentes analógicos básicos en `packages/catalog`: resistencia, potenciómetro, condensador, condensador electrolítico, bobina, diodo, LED, interruptor, fuentes de tensión continua y alterna, fuente de corriente y tierra. Todavía no declaran modelo de simulación: se añaden en la Fase 3 con sus pruebas de precisión.

## Criterios de salida

- Netlist correcta en circuitos de prueba trazados con las operaciones del editor (`frontend/src/stores/circuit/operations.test.ts`) y con el ratón en el navegador (`e2e/editor.spec.ts`).
- Exportar e importar sin pérdida: proyecto idéntico, misma netlist y mismo archivo (`frontend/src/storage/projects.test.ts` y E2E entre dos contextos de navegador).
- Uso sin conexión tras la primera carga, incluido el motor ngspice (E2E).

## Circuitos grandes (lienzo)

- **Zona dibujada** (`visible-region.ts`): las piezas y cables lejos de lo visible siguen en el árbol de Konva con `visible={false}`. Exportar a PNG los muestra un instante.
- **Repintado:** `ComponentNode`, `WireNode`, `TerminalLabel` y `GridDots` van con `memo`. react-konva repinta la capa entera si un atributo cambia de identidad (una lista nueva basta), así que todo lo que se añada a esa capa debe ir también con `memo`.
- **Gestos:** al desplazar o ampliar con 100 piezas o más se mueve una foto del dibujo (`Snapshot`), y al parar se vuelve a dibujar nítido.
