import { t } from '../app/i18n';
import { decodeShare, encodeShare } from '../app/share';

/**
 * Invitación y respuesta de una sesión. No hay servidor de señalización: los datos que dos
 * navegadores necesitan para encontrarse (SDP de WebRTC) viajan comprimidos en un enlace que
 * envía quien invita, y en un código que devuelve quien se une.
 */
export interface Signal {
  readonly kind: 'invite' | 'answer';
  readonly sdp: string;
  /** Nombre de quien lo envía. */
  readonly from: string;
  /** Nombre del proyecto (solo en la invitación). */
  readonly project: string;
  /** Une la respuesta con su invitación. */
  readonly room: string;
}

const FORMAT = 'electronics-lab/colaborar';
const MAX_CODE = 100_000;

export const encodeSignal = (signal: Signal): Promise<string> => encodeShare(JSON.stringify({ format: FORMAT, version: 1, ...signal }));

/** Admite el código solo o dentro de un enlace, con espacios o saltos de línea de más. */
export async function decodeSignal(input: string, kind: Signal['kind']): Promise<Signal> {
  const compact = input.replace(/\s+/g, '');
  const code = compact.slice(compact.lastIndexOf('/') + 1);
  let doc: unknown;
  try {
    if (code === '' || code.length > MAX_CODE) throw new Error('longitud');
    doc = JSON.parse(await decodeShare(code));
  } catch {
    throw new Error(t('El código está incompleto o dañado. Cópialo entero e inténtalo de nuevo.'));
  }
  const d = (typeof doc === 'object' && doc !== null ? doc : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);
  const sdp = text(d['sdp'], MAX_CODE);
  const room = text(d['room'], 64);
  if (d['format'] !== FORMAT || !sdp || !room) throw new Error(t('Eso no es un código de colaboración de Electronics Lab.'));
  if (d['version'] !== 1) throw new Error(t('La otra persona usa una versión distinta de la aplicación. Actualicen las dos.'));
  if (d['kind'] !== kind) throw new Error(kind === 'answer' ? t('Eso es tu propia invitación. Pega el código de respuesta que te envía la otra persona.') : t('Eso es un código de respuesta, no una invitación.'));
  return { kind, sdp, room, from: text(d['from'], 40) ?? '', project: text(d['project'], 200) ?? '' };
}
