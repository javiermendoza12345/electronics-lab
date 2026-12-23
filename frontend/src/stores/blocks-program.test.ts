import { BOARDS, type BoardSpec } from '@elab/arduino';
import type { CodeUnit, Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { blocksExamples } from '../blocks/examples';
import { EMPTY_WORKSPACE, parseBlocks } from '../blocks/state';
import { blocksUnit, blocksWouldReplaceCode, leaveBlocksUnit, savedWorkspace } from './blocks-program';
import { boardProgram, compiledUnit, exampleUnit, hexFileUnit, needsCompile, sketchUnit, type BoardProgram } from './programs';

const read = (unit?: CodeUnit): BoardProgram => boardProgram({ code: unit ? [unit] : [] } as unknown as Project, 'u');
const blink = blocksExamples(BOARDS['uno'] as BoardSpec)[0]!.workspace;

describe('programa de una placa con bloques', () => {
  it('escribe el sketch y guarda los bloques con él', () => {
    const p = read(blocksUnit('u', read(), blink));
    expect(p.sketch).toContain('digitalWrite(13, HIGH);');
    expect(parseBlocks(p.blocks)).toMatchObject({ active: true, workspace: blink });
    expect(needsCompile(p)).toBe(true);
  });

  it('compilar, cargar otro programa o cambiar el código no borra los bloques', () => {
    const p = read(blocksUnit('u', read(), blink));
    expect(read(compiledUnit('u', p.sketch, p.sketch, ':00', p.blocks)).blocks).toBe(p.blocks);
    expect(read(hexFileUnit('u', p, 'x.hex', ':00')).blocks).toBe(p.blocks);
    expect(read(sketchUnit('u', p, 'void setup() {}')).blocks).toBe(p.blocks);
    expect(read(exampleUnit('u', { name: 'x', sketch: '' }, 'arduino', p.blocks)).blocks).toBe(p.blocks);
  });

  it('solo avisa si al pasar a bloques se perdería código escrito a mano', () => {
    expect(blocksWouldReplaceCode(read())).toBe(false);
    const written = read(sketchUnit('u', read(), 'void setup() { pinMode(3, OUTPUT); }\nvoid loop() {}'));
    expect(blocksWouldReplaceCode(written)).toBe(true);
    expect(savedWorkspace(written)).toBe(EMPTY_WORKSPACE);

    const left = read(leaveBlocksUnit('u', read(blocksUnit('u', read(), blink))));
    expect(parseBlocks(left.blocks)?.active).toBe(false);
    expect(blocksWouldReplaceCode(left)).toBe(false);
    expect(savedWorkspace(left)).toEqual(blink);
    expect(blocksWouldReplaceCode(read(sketchUnit('u', left, `${left.sketch}// mío`)))).toBe(true);
  });
});
