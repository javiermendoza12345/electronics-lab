import { LEVEL_LABELS } from '@elab/academy';
import { PRACTICE_DOMAIN_LABELS, PRACTICE_LEVEL_LABELS, PRACTICE_LEVEL_TEXT, badges } from '@elab/content/practice';
import { PLC_EXAMPLES, PROCESSES } from '@elab/plc';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';

const dict: Readonly<Record<string, string>> = en;

describe('rótulos que llegan de otros paquetes', () => {
  it('niveles, tipos e insignias están traducidos', () => {
    const texts = new Set<string>();
    for (const record of [LEVEL_LABELS, PRACTICE_LEVEL_LABELS, PRACTICE_LEVEL_TEXT, PRACTICE_DOMAIN_LABELS]) Object.values(record).forEach((s) => texts.add(s));
    badges({ practices: new Set(), challenges: new Set() }, (s) => {
      texts.add(s);
      return s;
    });
    expect([...texts].filter((s) => !(s in dict))).toEqual([]);
  });

  it('mandos, entradas y salidas de los procesos de PLC están traducidos', () => {
    const texts = [...PROCESSES.values()].flatMap((p) => [p.name, p.description, ...p.inputs.map((i) => i.label), ...p.outputs.map((o) => o.label)]);
    expect([...texts, ...PLC_EXAMPLES.map((e) => e.name)].filter((s) => !(s in dict))).toEqual([]);
  });
});
