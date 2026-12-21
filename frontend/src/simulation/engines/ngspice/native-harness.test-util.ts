import type { RawVector } from '@elab/analog';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRaw, type NativeSpice } from './native';

/** Ejecutable que prepara `engines-build/ngspice/native.sh`; no está en el repositorio. */
const PROGRAM = fileURLToPath(new URL('../../../../../desktop/src-tauri/ngspice/ngspice', import.meta.url));

/** El ngspice nativo lanzado desde Node, para las pruebas; null si no está compilado. */
export const nodeSpice: NativeSpice | null = existsSync(PROGRAM)
  ? {
      available: () => Promise.resolve(true),
      run: (netlist) => {
        const dir = mkdtempSync(join(tmpdir(), 'elab-ngspice-'));
        try {
          writeFileSync(join(dir, 'c.cir'), netlist);
          execFileSync(PROGRAM, ['-n', '-b', '-r', 'c.raw', 'c.cir'], { cwd: dir, stdio: 'ignore' });
          const bytes = readFileSync(join(dir, 'c.raw'));
          return Promise.resolve<Readonly<Record<string, RawVector>>>(parseRaw(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
      stop: () => undefined,
    }
  : null;
