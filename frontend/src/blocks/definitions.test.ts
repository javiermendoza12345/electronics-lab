import { BOARDS, type BoardSpec } from '@elab/arduino';
import * as Blockly from 'blockly/core';
import * as es from 'blockly/msg/es';
import { describe, expect, it } from 'vitest';
import { defineBlocks, setBoard } from './definitions';
import { blocksExamples } from './examples';
import { generateSketch } from './generate';
import { EMPTY_WORKSPACE, type BlockState, type WorkspaceState } from './state';
import { toolboxBlocks } from './toolbox';

/** Lo que escriben a mano los ejemplos y el cajón tiene que ser lo que Blockly entiende y guarda. */

Blockly.setLocale(es as unknown as Record<string, string>);
defineBlocks();

const BOARDS_WITH_BLOCKS = [BOARDS['uno'], BOARDS['nano'], BOARDS['attiny85']] as readonly BoardSpec[];

function roundTrip(state: WorkspaceState, board: BoardSpec): WorkspaceState {
  const workspace = new Blockly.Workspace();
  setBoard(workspace, board);
  Blockly.serialization.workspaces.load(state as Record<string, unknown>, workspace);
  const saved = Blockly.serialization.workspaces.save(workspace) as WorkspaceState;
  workspace.dispose();
  return saved;
}

/** Tipos y campos de los bloques, sin lo que Blockly añade (identificadores, posiciones). */
function fieldsOf(b: BlockState): unknown {
  const links = Object.entries(b.inputs ?? {}).map(([k, l]) => [k, l?.block ? fieldsOf(l.block) : l?.shadow ? fieldsOf(l.shadow) : null]);
  const fields = Object.fromEntries(Object.entries(b.fields ?? {}).map(([k, v]) => [k, typeof v === 'object' && v !== null ? { id: (v as { id: string }).id } : v]));
  return { type: b.type, fields, inputs: Object.fromEntries(links), next: b.next?.block ? fieldsOf(b.next.block) : null };
}

describe('bloques de Blockly', () => {
  it('el programa nuevo y los ejemplos se abren y se guardan igual', () => {
    for (const board of BOARDS_WITH_BLOCKS) {
      for (const state of [EMPTY_WORKSPACE, ...blocksExamples(board).map((e) => e.workspace)]) {
        const saved = roundTrip(state, board);
        expect(saved.blocks?.blocks?.map(fieldsOf)).toEqual(state.blocks?.blocks?.map(fieldsOf));
        expect(generateSketch(saved)).toEqual(generateSketch(state));
      }
    }
  });

  it('cada bloque del cajón existe y conserva sus campos, con los pines de cada placa', () => {
    for (const board of BOARDS_WITH_BLOCKS) {
      for (const block of toolboxBlocks(board)) {
        const [saved] = roundTrip({ blocks: { languageVersion: 0, blocks: [block] } }, board).blocks?.blocks ?? [];
        expect(fieldsOf({ ...saved!, inputs: {} }), block.type).toMatchObject({ type: block.type, fields: block.fields ?? {} });
        expect(Object.keys(saved?.inputs ?? {}), block.type).toEqual(Object.keys(block.inputs ?? {}));
      }
    }
  });
});
