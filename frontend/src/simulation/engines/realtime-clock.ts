/** Reloj de los motores en tiempo real (inyectable en las pruebas). */
export interface RealtimeClock {
  readonly now: () => number;
  /** Cede el control al bucle de eventos (para recibir entradas y la orden de parar). */
  readonly yieldNow: () => Promise<void>;
  readonly sleep: (ms: number) => Promise<void>;
}

/** Reloj del navegador: ceder con un MessageChannel es mucho más rápido que setTimeout(0). */
export function defaultClock(): RealtimeClock {
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return {
    now: () => performance.now(),
    yieldNow: () =>
      new Promise((resolve) => {
        waiting.push(resolve);
        channel.port2.postMessage(null);
      }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

