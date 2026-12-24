import type { ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { Circle, Group, Line, Rect, Text } from 'react-konva';
import { componentBounds } from '../../stores/circuit/geometry';
import { t } from '../../app/i18n';

/**
 * Mandos que se manejan directamente sobre el lienzo: el cursor de un potenciómetro o de
 * un condensador variable (sintonía, volumen) y el estado de un interruptor. Así el
 * diagrama de una radio muestra su dial y su volumen sin abrir el panel de propiedades.
 */
export type TuneSpec = { readonly kind: 'knob'; readonly prop: 'position' } | { readonly kind: 'switch'; readonly prop: 'closed' };

const TUNABLE: Readonly<Record<string, TuneSpec>> = {
  'passive.potentiometer': { kind: 'knob', prop: 'position' },
  'passive.slide-potentiometer': { kind: 'knob', prop: 'position' },
  'passive.capacitor-variable': { kind: 'knob', prop: 'position' },
  'electromechanical.switch-spst': { kind: 'switch', prop: 'closed' },
};

export const tunableSpec = (typeId: string): TuneSpec | undefined => TUNABLE[typeId];

/** Paso del mando: 1 % con la rueda o por cada 4 px de arrastre; 0,1 % con Mayús. */
export const knobStep = (fine: boolean): number => (fine ? 0.1 : 1);

/** Posición del mando acotada a 0–100 % y redondeada a 0,1 %. */
export function clampPosition(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

/** Texto del mando: «68,5 %». */
export const formatPosition = (value: number): string => `${clampPosition(value).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`;

const KNOB_R = 11;
/** Ángulo del indicador (grados, 0 = arriba): de −135° a +135°, como un mando real. */
export const knobAngle = (position: number): number => -135 + (clampPosition(position) / 100) * 270;

export interface TuneColors {
  readonly ink: string;
  readonly accent: string;
  readonly fill: string;
  readonly text: string;
}

interface TuneControlsProps {
  readonly circuit: Circuit;
  readonly resolve: (typeId: string) => ComponentDefinition | undefined;
  readonly gridPx: number;
  readonly colors: TuneColors;
  /** Valores momentáneos (tiempo real) que mandan sobre las propiedades guardadas. */
  readonly overrides: ReadonlyMap<string, number | boolean>;
  readonly onTune: (componentId: string, prop: TuneSpec['prop'], value: number | boolean) => void;
}

/** Dónde va el mando: a la izquierda de una pieza vertical, debajo de una horizontal. */
function anchor(inst: ComponentInstance, def: ComponentDefinition, gridPx: number): { x: number; y: number } {
  const b = componentBounds(inst, def);
  if (b.height > b.width) return { x: b.x * gridPx - KNOB_R - 8, y: (b.y + b.height / 2) * gridPx };
  return { x: (b.x + b.width / 2) * gridPx, y: (b.y + b.height) * gridPx + 30 };
}

export function TuneControls({ circuit, resolve, gridPx, colors, overrides, onTune }: TuneControlsProps) {
  return (
    <>
      {circuit.components.map((inst) => {
        const spec = tunableSpec(inst.typeId);
        const def = spec ? resolve(inst.typeId) : undefined;
        if (!spec || !def) return null;
        const at = anchor(inst, def, gridPx);
        const override = overrides.get(inst.id);
        if (spec.kind === 'switch') {
          const closed = typeof override === 'boolean' ? override : inst.props['closed'] === true;
          return <SwitchToggle key={inst.id} inst={inst} x={at.x} y={at.y} closed={closed} colors={colors} onToggle={() => onTune(inst.id, 'closed', !closed)} />;
        }
        const stored = inst.props['position'];
        const position = typeof override === 'number' ? override : typeof stored === 'number' ? stored : 50;
        return <Knob key={inst.id} inst={inst} x={at.x} y={at.y} position={position} colors={colors} onChange={(v) => onTune(inst.id, 'position', v)} />;
      })}
    </>
  );
}

/** Que el lienzo no empiece su propio gesto; con el dedo, evita además el clic repetido. */
function stop(e: Konva.KonvaEventObject<MouseEvent | WheelEvent | TouchEvent>): void {
  e.cancelBubble = true;
  if (e.evt.cancelable) e.evt.preventDefault();
}

function setCursor(e: Konva.KonvaEventObject<MouseEvent>, cursor: string): void {
  const container = e.target.getStage()?.container();
  if (container) container.style.cursor = cursor;
}

interface KnobProps {
  readonly inst: ComponentInstance;
  readonly x: number;
  readonly y: number;
  readonly position: number;
  readonly colors: TuneColors;
  readonly onChange: (position: number) => void;
}

/** Mando giratorio: se arrastra arriba/abajo o se gira con la rueda del ratón. */
function Knob({ inst, x, y, position, colors, onChange }: KnobProps) {
  const [preview, setPreview] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  const shown = preview ?? position;

  /** Arrastre vertical con el ratón o con el dedo (los eventos de puntero cubren los dos). */
  const beginDrag = (startY: number) => {
    cleanup.current?.();
    const start = position;
    let last = start;
    const move = (ev: PointerEvent) => {
      last = clampPosition(start + ((startY - ev.clientY) / 4) * knobStep(ev.shiftKey));
      setPreview(last);
    };
    const up = () => {
      cleanup.current?.();
      setPreview(null);
      if (last !== start) onChange(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    cleanup.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      cleanup.current = null;
    };
  };
  const onMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0) return;
    stop(e);
    beginDrag(e.evt.clientY);
  };
  const onTouchStart = (e: Konva.KonvaEventObject<TouchEvent>) => {
    const t = e.evt.touches[0];
    if (!t || e.evt.touches.length > 1) return;
    stop(e);
    beginDrag(t.clientY);
  };
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    // Ctrl+rueda (y el pellizco del panel táctil) amplía el lienzo también sobre un mando.
    if (e.evt.ctrlKey || e.evt.metaKey) return;
    stop(e);
    const dir = e.evt.deltaY < 0 ? 1 : -1;
    const next = clampPosition(position + dir * knobStep(e.evt.shiftKey));
    if (next !== position) onChange(next);
  };
  const rad = (knobAngle(shown) * Math.PI) / 180;
  const active = hover || preview !== null;
  return (
    <Group
      name={`tune:${inst.id}`}
      x={x}
      y={y}
      onMouseDown={onMouseDown}
      onTouchStart={onTouchStart}
      onWheel={onWheel}
      onMouseEnter={(e) => {
        setHover(true);
        setCursor(e, 'ns-resize');
      }}
      onMouseLeave={(e) => {
        setHover(false);
        setCursor(e, 'default');
      }}
    >
      <Circle radius={KNOB_R + 3} fill={colors.fill} stroke={active ? colors.accent : colors.ink} strokeWidth={active ? 2 : 1} />
      <Circle radius={KNOB_R - 2} fill={colors.ink} opacity={0.85} />
      <Line points={[0, 0, Math.sin(rad) * (KNOB_R - 1), -Math.cos(rad) * (KNOB_R - 1)]} stroke={colors.accent} strokeWidth={2.5} lineCap="round" />
      <Text x={-22} y={KNOB_R + 5} width={44} align="center" text={formatPosition(shown)} fontSize={10} fontStyle="bold" fill={colors.text} />
      {active ? <Text x={-60} y={-KNOB_R - 17} width={120} align="center" text={t('↕ arrastra o usa la rueda')} fontSize={9} fill={colors.text} listening={false} /> : null}
    </Group>
  );
}

interface SwitchToggleProps {
  readonly inst: ComponentInstance;
  readonly x: number;
  readonly y: number;
  readonly closed: boolean;
  readonly colors: TuneColors;
  readonly onToggle: () => void;
}

/** Botón «ON/OFF» al lado del interruptor: un clic lo abre o lo cierra. */
function SwitchToggle({ inst, x, y, closed, colors, onToggle }: SwitchToggleProps) {
  const w = 34;
  const h = 16;
  return (
    <Group
      name={`tune:${inst.id}`}
      x={x}
      y={y}
      onMouseDown={(e) => {
        if (e.evt.button !== 0) return;
        stop(e);
        onToggle();
      }}
      onTouchStart={(e) => {
        stop(e);
        onToggle();
      }}
      onMouseEnter={(e) => setCursor(e, 'pointer')}
      onMouseLeave={(e) => setCursor(e, 'default')}
    >
      <Rect x={-w / 2} y={-h / 2} width={w} height={h} cornerRadius={h / 2} fill={closed ? colors.accent : colors.fill} stroke={colors.ink} strokeWidth={1} />
      <Circle x={closed ? w / 2 - h / 2 : -w / 2 + h / 2} radius={h / 2 - 2.5} fill={closed ? colors.fill : colors.ink} />
      <Text x={-w} y={h / 2 + 3} width={w * 2} align="center" text={closed ? t('ON') : t('OFF')} fontSize={10} fontStyle="bold" fill={colors.text} />
    </Group>
  );
}
