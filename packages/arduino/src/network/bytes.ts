const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const encodeText = (text: string): Uint8Array => encoder.encode(text);
export const decodeText = (bytes: Uint8Array): string => decoder.decode(bytes);

const NEWLINE = 10;

/** Cola de bytes: entran en trozos y salen en la cantidad que pida quien los lee. */
export class ByteQueue {
  #data = new Uint8Array(0);

  get length(): number {
    return this.#data.length;
  }

  push(bytes: Uint8Array): void {
    const joined = new Uint8Array(this.#data.length + bytes.length);
    joined.set(this.#data);
    joined.set(bytes, this.#data.length);
    this.#data = joined;
  }

  /** Copia en `out` los primeros bytes y los quita de la cola; con `line`, hasta el fin de línea incluido. */
  read(out: Uint8Array, line = false): number {
    let n = Math.min(out.length, this.#data.length);
    if (line) {
      const end = this.#data.indexOf(NEWLINE);
      if (end >= 0) n = Math.min(n, end + 1);
    }
    out.set(this.#data.subarray(0, n));
    this.#data = this.#data.slice(n);
    return n;
  }

  /** Todo lo que hay, sin sacarlo. */
  peek(): Uint8Array {
    return this.#data;
  }

  skip(count: number): void {
    this.#data = this.#data.slice(count);
  }
}
