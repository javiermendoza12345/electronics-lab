import type { ComponentDefinition } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Group, Layer, Stage } from 'react-konva';
import { artBounds, hasRealisticArt, RealisticArt } from './RealisticArt';

/**
 * Miniaturas realistas para la biblioteca. Se dibujan una sola vez con el mismo arte del
 * lienzo en un Stage de Konva fuera del documento (no añade <canvas> a la página) y se
 * guardan como imágenes PNG en data: URL, que la CSP permite (img-src data:).
 */

/** Lado de cada miniatura en píxeles CSS. */
export const ICON_PX = 44;
/** Encuadre: el dibujo ocupa algo más que la celda y se recortan las puntas de las patillas. */
const ZOOM = 1.2;

const cache = new Map<string, string>();
let pending: Promise<void> | null = null;

function sampleInstance(def: ComponentDefinition): ComponentInstance {
  return { id: 'icon', typeId: def.typeId, typeVersion: def.version, ref: def.refPrefix, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: {} };
}

function IconSheet({ defs, onReady }: { readonly defs: readonly ComponentDefinition[]; readonly onReady: (stage: Konva.Stage) => void }) {
  const stage = useRef<Konva.Stage>(null);
  useEffect(() => {
    if (stage.current) onReady(stage.current);
  }, [onReady]);
  return (
    <Stage ref={stage} width={ICON_PX} height={ICON_PX * defs.length} listening={false}>
      <Layer listening={false}>
        {defs.map((def, i) => {
          const [bx, by, bw, bh] = artBounds(def.typeId) ?? [0, 0, 1, 1];
          const u = (ICON_PX * Math.min(ZOOM, 1 + Math.abs(bw - bh) / Math.max(bw, bh))) / Math.max(bw, bh);
          return (
            <Group key={def.typeId} clipX={0} clipY={i * ICON_PX} clipWidth={ICON_PX} clipHeight={ICON_PX}>
              <Group x={ICON_PX / 2 - (bx + bw / 2) * u} y={i * ICON_PX + ICON_PX / 2 - (by + bh / 2) * u}>
                <RealisticArt inst={sampleInstance(def)} def={def} u={u} />
              </Group>
            </Group>
          );
        })}
      </Layer>
    </Stage>
  );
}

/** Dibuja las miniaturas que falten; si el navegador no tiene canvas, no hace nada. */
function renderIcons(defs: readonly ComponentDefinition[]): Promise<void> {
  const todo = defs.filter((d) => hasRealisticArt(d.typeId) && !cache.has(d.typeId));
  if (todo.length === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const done = () => {
      setTimeout(() => root.unmount(), 0);
      resolve();
    };
    const onReady = (stage: Konva.Stage) => {
      try {
        const pixelRatio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
        todo.forEach((def, i) => {
          cache.set(def.typeId, stage.toDataURL({ x: 0, y: i * ICON_PX, width: ICON_PX, height: ICON_PX, pixelRatio }));
        });
      } catch {
        // Sin canvas (p. ej. jsdom): se queda el símbolo esquemático.
      }
      done();
    };
    try {
      flushSync(() => root.render(<IconSheet defs={todo} onReady={onReady} />));
    } catch {
      done();
    }
  });
}

/** Mapa typeId → imagen de la miniatura realista (vacío mientras se dibujan). */
export function useRealisticIcons(defs: readonly ComponentDefinition[]): ReadonlyMap<string, string> {
  const [icons, setIcons] = useState<ReadonlyMap<string, string>>(() => new Map(cache));
  useEffect(() => {
    let alive = true;
    pending = (pending ?? Promise.resolve()).then(() => renderIcons(defs));
    void pending.then(() => {
      if (alive) setIcons(new Map(cache));
    });
    return () => {
      alive = false;
    };
  }, [defs]);
  return icons;
}
