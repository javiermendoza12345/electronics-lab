import type { Circuit, LibraryPart } from '@elab/schema';
import { Boxes } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BlockError, blockFromCircuit, blockPorts } from '../../../app/blocks';
import { boxSymbol, newTypeId, registerParts } from '../../../app/user-parts';
import { myParts } from '../../../storage';
import { Modal } from './Modal';

const field = 'w-full rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-800';

/**
 * Crear un bloque reutilizable con la selección: el circuito elegido se guarda en «Mi
 * biblioteca» y se coloca como una sola pieza con un pin por cada «Puerto de bloque».
 */
export function BlockDialog({ fragment, onClose, onCreated }: { readonly fragment: Circuit; readonly onClose: () => void; readonly onCreated: (part: LibraryPart) => void }) {
  const [name, setName] = useState('Mi bloque');
  const [refPrefix, setRefPrefix] = useState('X');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ports = useMemo(() => blockPorts(fragment), [fragment]);
  const parts = fragment.components.filter((c) => c.typeId !== 'custom.block-port').length;

  const create = async () => {
    try {
      const part = blockFromCircuit(fragment, { typeId: newTypeId(name), name: name.trim() || 'Bloque', refPrefix: refPrefix || 'X', description }, boxSymbol);
      await myParts.save(part);
      registerParts([part], { replace: true });
      onCreated(part);
      onClose();
    } catch (e) {
      setError(e instanceof BlockError || e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal
      title="Crear bloque con la selección"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-primary" disabled={ports.length === 0 || name.trim() === ''} onClick={() => void create()}>
            <Boxes size={15} /> Crear el bloque
          </button>
        </>
      }
    >
      <p className="mb-3 text-slate-600">
        El bloque guarda {parts === 1 ? '1 pieza' : `${parts} piezas`} con sus cables y se coloca como una sola, igual que «fuente de 5 V» o «filtro». Cada <strong>Puerto de bloque</strong> de la selección será uno de sus pines. Al simular, el bloque se sustituye por su circuito, con cualquier motor.
      </p>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <label className="block">
          <span className="mb-0.5 block text-xs font-medium text-slate-600">Nombre</span>
          <input aria-label="Nombre del bloque" className={field} value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-xs font-medium text-slate-600">Prefijo</span>
          <input aria-label="Prefijo del bloque" className={field} value={refPrefix} maxLength={4} onChange={(e) => setRefPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
        </label>
      </div>
      <label className="mt-2 block">
        <span className="mb-0.5 block text-xs font-medium text-slate-600">Descripción</span>
        <input aria-label="Descripción del bloque" className={field} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <p className="mt-3 text-xs text-slate-600">
        {ports.length > 0 ? (
          <>
            Pines: <span className="font-mono">{ports.join(', ')}</span>
          </>
        ) : (
          <span className="text-red-800">La selección no tiene ningún «Puerto de bloque». Colócalos (están en Mis piezas), dales nombre y conéctalos a las entradas y salidas.</span>
        )}
      </p>
      {error ? <p className="mt-2 text-xs text-red-800">{error}</p> : null}
    </Modal>
  );
}
