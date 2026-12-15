/**
 * Adapta un iterador síncrono a AsyncIterable. Lo usan los motores que calculan de
 * forma síncrona (como ngspice en WASM) para cumplir el contrato asíncrono sin
 * funciones `async` vacías. Una excepción del iterador se convierte en rechazo.
 */
export function toAsyncIterable<T>(iterator: Iterator<T>): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () => {
        try {
          return Promise.resolve(iterator.next());
        } catch (e) {
          return Promise.reject(e instanceof Error ? e : new Error(String(e)));
        }
      },
      return: (value?: unknown) => Promise.resolve(iterator.return?.(value) ?? { done: true as const, value: undefined as T }),
    }),
  };
}
