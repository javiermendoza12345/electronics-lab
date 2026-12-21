import { Download, RefreshCw, Usb } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../../app/i18n';
import { DesktopSerialLink, listSystemPorts, requestWebSerialLink, serialSupport, type SystemPort } from '../../hardware/serial-link';
import { flashImage, uploadStk500, UploadError, type UploadProgress } from '../../hardware/stk500';
import { downloadText } from '../../storage';
import { compileBoard } from '../../stores/compile';
import { boardProgram, programIsStale } from '../../stores/programs';
import { useEditor, useEditorStore } from './editor-context';

type Status =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy'; readonly text: string }
  | { readonly kind: 'done'; readonly text: string }
  | { readonly kind: 'error'; readonly text: string };

const STATUS_CLASS: Record<Status['kind'], string> = {
  idle: '',
  busy: 'text-slate-600',
  done: 'text-emerald-800',
  error: 'rounded bg-red-50 px-2 py-1 text-red-800',
};

const kb = (bytes: number) => (bytes / 1024).toFixed(1);

function progressText(p: UploadProgress): string {
  if (p.stage === 'connecting') return t('Buscando la placa…');
  if (p.stage === 'writing') return t('Escribiendo {0} de {1} KB…', { 0: kb(p.done), 1: kb(p.total) });
  if (p.stage === 'verifying') return t('Verificando {0} de {1} KB…', { 0: kb(p.done), 1: kb(p.total) });
  return t('Listo.');
}

/**
 * Subir el programa de la placa del esquema a un Arduino Uno o Nano de verdad, por USB.
 * Si el código cambió desde la última compilación, compila antes.
 */
export function BoardUpload({ boardId, boardRef }: { readonly boardId: string; readonly boardRef: string }) {
  const store = useEditorStore();
  const project = useEditor((s) => s.project);
  const program = boardProgram(project, boardId);
  const support = serialSupport();
  const [ports, setPorts] = useState<readonly SystemPort[]>([]);
  const [port, setPort] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const busy = status.kind === 'busy';

  const showPorts = (found: readonly SystemPort[]) => {
    setPorts(found);
    setPort((cur) => (found.some((p) => p.path === cur) ? cur : (found.find((p) => p.likelyArduino) ?? found[0])?.path ?? ''));
  };
  const portsFailed = (e: unknown) => setStatus({ kind: 'error', text: t('No se pudo usar el puerto: {0}', { 0: String(e) }) });
  const refresh = () => void listSystemPorts().then(showPorts, portsFailed);
  useEffect(() => {
    if (support === 'desktop') void listSystemPorts().then(showPorts, portsFailed);
    // Solo al montar: después, el botón de buscar de nuevo.
  }, [support]);

  const upload = async () => {
    try {
      // El selector del navegador tiene que abrirse dentro del clic, antes de compilar.
      const link = support === 'desktop' ? new DesktopSerialLink(port) : await requestWebSerialLink();
      let hex = program.hex;
      if (hex === null || programIsStale(program)) {
        setStatus({ kind: 'busy', text: t('Compilando…') });
        const result = await compileBoard(store, boardId);
        if (!result?.ok) {
          setStatus({ kind: 'error', text: t('El código no compila: corrige los errores antes de subirlo.') });
          return;
        }
        hex = result.hex;
      }
      const image = flashImage(hex);
      await uploadStk500(link, image, { onProgress: (p) => setStatus({ kind: 'busy', text: progressText(p) }) });
      setStatus({ kind: 'done', text: t('Programa subido a la placa real ({0} KB). Ya está funcionando.', { 0: kb(image.length) }) });
    } catch (e) {
      // Cerrar el selector del navegador sin elegir puerto no es un error.
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        setStatus({ kind: 'idle' });
        return;
      }
      setStatus({ kind: 'error', text: e instanceof UploadError ? e.message : t('No se pudo usar el puerto: {0}', { 0: e instanceof Error ? e.message : String(e) }) });
    }
  };

  return (
    <section aria-label={t('Placa real por USB')} className="flex flex-col gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2">
      <p className="flex items-center gap-1 font-semibold text-slate-700">
        <Usb size={13} /> {t('Placa real por USB')}
      </p>
      {support === 'none' ? (
        <p className="text-slate-500">{t('Para subir el programa a un Arduino Uno o Nano conectado por USB usa Chrome o Edge, o la versión de escritorio. Aquí puedes descargar el .hex y subirlo con el IDE de Arduino.')}</p>
      ) : null}
      {support === 'desktop' ? (
        <div className="flex items-center gap-1">
          <select value={port} onChange={(e) => setPort(e.target.value)} aria-label={t('Puerto USB de la placa')} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-surface px-1 py-1 text-sm">
            {ports.length === 0 ? <option value="">{t('No hay puertos: conecta la placa')}</option> : null}
            {ports.map((p) => (
              <option key={p.path} value={p.path}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={refresh} title={t('Buscar puertos de nuevo')} aria-label={t('Buscar puertos de nuevo')} className="tool-btn">
            <RefreshCw size={13} />
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {support !== 'none' ? (
          <button
            type="button"
            disabled={busy || (support === 'desktop' && port === '')}
            onClick={() => void upload()}
            className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-sm"
            title={t('Compila si hace falta y graba el programa en un Arduino Uno o Nano conectado por USB')}
          >
            <Usb size={12} /> {t('Subir a la placa por USB')}
          </button>
        ) : null}
        <button
          type="button"
          disabled={program.hex === null}
          onClick={() => program.hex !== null && downloadText(`${boardRef}.hex`, program.hex, 'text/plain')}
          className="flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download size={12} /> {t('Descargar .hex')}
        </button>
      </div>
      {status.kind === 'error' ? (
        <p role="alert" className={STATUS_CLASS.error}>
          {status.text}
        </p>
      ) : null}
      {status.kind === 'busy' || status.kind === 'done' ? <output className={`block ${STATUS_CLASS[status.kind]}`}>{status.text}</output> : null}
    </section>
  );
}
