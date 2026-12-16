import type { InitOptions, InputValue, RunRequest, SimulationEvent } from './engine';
import type { Diagnostic } from '@elab/netlist';

/** Mensajes hilo principal -> Worker. */
export type EngineRequest =
  | { readonly id: number; readonly method: 'init'; readonly params: InitOptions }
  | { readonly id: number; readonly method: 'load'; readonly params: unknown }
  | { readonly id: number; readonly method: 'run'; readonly params: RunRequest }
  | { readonly id: number; readonly method: 'stop' }
  | { readonly id: number; readonly method: 'input'; readonly params: { readonly signal: string; readonly value: InputValue } }
  | { readonly id: number; readonly method: 'dispose' };

/** Mensajes Worker -> hilo principal. */
export type EngineResponse =
  | { readonly id: number; readonly kind: 'ok'; readonly value?: readonly Diagnostic[] }
  | { readonly id: number; readonly kind: 'fail'; readonly message: string }
  | { readonly id: number; readonly kind: 'event'; readonly event: SimulationEvent<unknown> }
  | { readonly id: number; readonly kind: 'end' };

export function isEngineResponse(value: unknown): value is EngineResponse {
  if (value === null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v['id'] === 'number' && (v['kind'] === 'ok' || v['kind'] === 'fail' || v['kind'] === 'event' || v['kind'] === 'end');
}
