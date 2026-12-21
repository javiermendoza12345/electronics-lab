import { t } from '../../../app/i18n';

/** Cómo se va a hacer la placa: decide las medidas de las pistas y las reglas que se comprueban. */
export type PcbProcess = 'fab' | 'toner' | 'marker';

/** Medidas en mm. Las `min…` son las que comprueba la revisión (DRC); el resto, las que usa el enrutador. */
export interface PcbRules {
  readonly minTrace: number;
  readonly minGap: number;
  readonly minDrill: number;
  /** Corona mínima de cobre alrededor del agujero. */
  readonly minRing: number;
  /** Separación mínima entre los bordes de dos agujeros. */
  readonly minHoleGap: number;
  readonly minEdge: number;
  readonly trace: number;
  readonly gap: number;
  readonly via: number;
  readonly viaDrill: number;
}

/**
 * «fab» deja margen sobre lo que admite un fabricante económico (JLCPCB, 2 capas y 1 oz: pistas
 * y separación de 0,10 mm, corona de 0,18 mm, 0,45 mm entre agujeros y 0,2 mm al borde). Las
 * caseras son las que se logran con cuidado planchando tóner o repasando con rotulador.
 */
export const PCB_RULES: Readonly<Record<PcbProcess, PcbRules>> = {
  fab: { minTrace: 0.15, minGap: 0.15, minDrill: 0.3, minRing: 0.18, minHoleGap: 0.45, minEdge: 0.3, trace: 0.5, gap: 0.25, via: 1.2, viaDrill: 0.6 },
  toner: { minTrace: 0.4, minGap: 0.3, minDrill: 0.8, minRing: 0.35, minHoleGap: 0.6, minEdge: 0.5, trace: 0.6, gap: 0.35, via: 1.7, viaDrill: 0.8 },
  marker: { minTrace: 0.8, minGap: 0.45, minDrill: 0.8, minRing: 0.35, minHoleGap: 0.6, minEdge: 1, trace: 0.8, gap: 0.45, via: 1.7, viaDrill: 0.8 },
};

export const processLabel = (p: PcbProcess): string => ({ fab: t('Fabricante (JLCPCB, PCBWay…)'), toner: t('En casa, con tóner planchado'), marker: t('En casa, con rotulador') })[p];

/**
 * Corriente que aguanta una pista exterior de cobre de 1 oz (35 µm) calentándose 10 °C,
 * según la fórmula de IPC-2221: I = 0,048 · ΔT^0,44 · A^0,725, con A en milésimas de pulgada².
 */
export function traceAmps(widthMm: number): number {
  const area = (widthMm / 0.0254) * (0.035 / 0.0254);
  return 0.048 * 10 ** 0.44 * area ** 0.725;
}
