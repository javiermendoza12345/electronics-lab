import { ByteQueue, decodeText, encodeText } from './bytes.js';
import type { TcpEnd } from './tcp.js';

/** Tamaño máximo de una página o de un mensaje de la red simulada. */
const MAX_BODY = 512 * 1024;

export interface HttpHead {
  /** Primera línea: `GET / HTTP/1.1` o `HTTP/1.1 200 OK`. */
  readonly start: string;
  /** Cabeceras con el nombre en minúsculas. */
  readonly headers: Readonly<Record<string, string>>;
}

/** Final de las cabeceras: muchos programas de placas terminan las líneas solo con \n. */
function headEnd(bytes: Uint8Array): { readonly head: number; readonly body: number } | null {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 10) continue;
    if (bytes[i + 1] === 10) return { head: i, body: i + 2 };
    if (bytes[i + 1] === 13 && bytes[i + 2] === 10) return { head: i, body: i + 3 };
  }
  return null;
}

function parseHead(text: string): HttpHead {
  const [start = '', ...lines] = text.split(/\r?\n/);
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { start: start.trim(), headers };
}

/** Quita el troceado (`Transfer-Encoding: chunked`); null si aún faltan trozos. */
function unchunk(bytes: Uint8Array): Uint8Array | null {
  const out = new ByteQueue();
  let at = 0;
  for (;;) {
    const end = bytes.indexOf(10, at);
    if (end < 0) return null;
    const size = Number.parseInt(decodeText(bytes.subarray(at, end)), 16);
    if (!Number.isFinite(size) || size === 0) return out.peek();
    if (end + 1 + size > bytes.length) return null;
    out.push(bytes.subarray(end + 1, end + 1 + size));
    const next = bytes.indexOf(10, end + 1 + size);
    if (next < 0) return null;
    at = next + 1;
  }
}

/** Reúne un mensaje HTTP que llega a trozos por una conexión. */
export class HttpReader {
  readonly #bytes = new ByteQueue();
  #head: HttpHead | null = null;
  readonly #response: boolean;

  /** Una respuesta sin tamaño acaba al cerrarse la conexión; una petición sin tamaño no lleva cuerpo. */
  constructor(kind: 'request' | 'response') {
    this.#response = kind === 'response';
  }

  /** Añade bytes; devuelve el mensaje cuando está completo. */
  push(bytes: Uint8Array): { readonly head: HttpHead; readonly body: Uint8Array } | null {
    this.#bytes.push(bytes);
    if (!this.#head) {
      const end = headEnd(this.#bytes.peek());
      if (!end || (this.#response && !this.#isHttp())) return null;
      this.#head = parseHead(decodeText(this.#bytes.peek().subarray(0, end.head)));
      this.#bytes.skip(end.body);
    }
    const head = this.#head;
    const data = this.#bytes.peek();
    if (data.length > MAX_BODY) return { head, body: data.slice(0, MAX_BODY) };
    if (/chunked/i.test(head.headers['transfer-encoding'] ?? '')) {
      const body = unchunk(data);
      return body && { head, body };
    }
    const length = head.headers['content-length'];
    if (length === undefined) return this.#response ? null : { head, body: new Uint8Array(0) };
    return data.length >= Number(length) ? { head, body: data.slice(0, Number(length)) } : null;
  }

  #isHttp(): boolean {
    return decodeText(this.#bytes.peek().subarray(0, 5)) === 'HTTP/';
  }

  /** La conexión se cerró: lo recibido es la respuesta, aunque el programa no enviara cabeceras. */
  end(): { readonly head: HttpHead; readonly body: Uint8Array } | null {
    const data = this.#bytes.peek().slice();
    if (this.#head) return { head: this.#head, body: data };
    if (data.length === 0) return null;
    if (!this.#isHttp()) return { head: { start: 'HTTP/0.9 200 OK', headers: { 'content-type': 'text/html' } }, body: data };
    return { head: parseHead(decodeText(data)), body: new Uint8Array(0) };
  }
}

export interface HttpRequest {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HttpReply {
  readonly status: number;
  readonly type: string;
  readonly body: string;
}

const REASONS: Readonly<Record<number, string>> = { 200: 'OK', 404: 'Not Found', 405: 'Method Not Allowed' };

/** Atiende una conexión con un servidor web de la red simulada: una petición y se cierra. */
export function serveHttp(end: TcpEnd, handle: (request: HttpRequest) => HttpReply): void {
  const reader = new HttpReader('request');
  let done = false;
  end.onData = (bytes) => {
    const message = done ? null : reader.push(bytes);
    if (!message) return;
    done = true;
    const [method = '', target = '/'] = message.head.start.split(' ');
    const [path = '/', query = ''] = target.split('?');
    const reply = handle({ method, path, query: new URLSearchParams(query), headers: message.head.headers, body: decodeText(message.body) });
    const body = encodeText(reply.body);
    end.send(encodeText(`HTTP/1.1 ${reply.status} ${REASONS[reply.status] ?? 'OK'}\r\nContent-Type: ${reply.type}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`));
    end.send(body);
    end.close();
  };
  end.onClose = () => end.close();
}
