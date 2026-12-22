import type { MqttMessage, NetworkEvent, NetworkReport, WebRequest, WebResponse } from '@elab/arduino';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/** Lo que la red simulada necesita de la ejecución en curso. */
export interface NetworkSession {
  setRouter(on: boolean): void;
  browse(request: WebRequest): void;
  publishMqtt(message: { readonly topic: string; readonly payload: string; readonly retain: boolean }): void;
}

export interface NumberedMessage extends MqttMessage {
  readonly id: number;
}

/** Página que enseña el navegador del panel WiFi. */
export interface Page {
  readonly url: string;
  readonly response: WebResponse;
}

interface NetworkState {
  readonly session: NetworkSession | null;
  readonly status: Pick<NetworkReport, 'router' | 'boards' | 'mqttClients'> | null;
  readonly events: readonly (NetworkEvent & { readonly id: number })[];
  readonly messages: readonly NumberedMessage[];
  readonly address: string;
  readonly page: Page | null;
  /** Petición en marcha. */
  readonly loading: { readonly id: number; readonly url: string; readonly redirects: number } | null;
  /** Direcciones visitadas antes de la actual. */
  readonly back: readonly string[];
}

const MAX_KEPT = 200;
const MAX_REDIRECTS = 5;

const EMPTY = { status: null, events: [], messages: [], address: '', page: null, loading: null, back: [] } as const;

export const networkStore = createStore<NetworkState>()(() => ({ session: null, ...EMPTY }));

let nextId = 0;

/** Una ejecución empieza (con la red como nueva) o termina (y se conserva lo que pasó). */
export function attachNetwork(session: NetworkSession | null): void {
  networkStore.setState(session ? { session, ...EMPTY } : { session: null, loading: null });
}

const append = <T extends object>(kept: readonly (T & { readonly id: number })[], news: readonly T[]) =>
  news.length === 0 ? kept : [...kept, ...news.map((x) => ({ ...x, id: ++nextId }))].slice(-MAX_KEPT);

export function receiveNetwork(report: NetworkReport): void {
  const s = networkStore.getState();
  const { router, boards, mqttClients } = report;
  // El informe llega en cada fotograma: si nada cambió, no se vuelve a dibujar.
  const status = { router, boards, mqttClients };
  networkStore.setState({
    status: JSON.stringify(status) === JSON.stringify(s.status) ? s.status : status,
    events: append(s.events, report.events),
    messages: append(s.messages, report.messages),
  });
  for (const r of report.responses) receivePage(r);
}

function receivePage(response: WebResponse): void {
  const { loading } = networkStore.getState();
  if (loading?.id !== response.id) return;
  const { url } = loading;
  if (response.location !== null && response.status >= 300 && response.status < 400 && loading.redirects < MAX_REDIRECTS) {
    request('GET', resolveUrl(response.location, url), undefined, loading.redirects + 1);
    return;
  }
  networkStore.setState({ loading: null, page: { url, response } });
}

/** Dirección completa de un enlace de la página `base`. */
export function resolveUrl(link: string, base: string): string {
  try {
    return new URL(link, base).href;
  } catch {
    return link;
  }
}

/** Lo que se escribe en la barra de direcciones: se puede omitir `http://`. */
export const typedUrl = (text: string): string => (/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : `http://${text.trim()}`);

function request(method: 'GET' | 'POST', url: string, body: string | undefined, redirects: number): void {
  const { session } = networkStore.getState();
  if (!session) return;
  const id = ++nextId;
  networkStore.setState({ address: url, loading: { id, url, redirects } });
  session.browse({ id, method, url, ...(body === undefined ? {} : { body }) });
}

/** Abre una dirección, por un enlace, un formulario o la barra. */
export function navigate(url: string, options: { readonly method?: 'GET' | 'POST'; readonly body?: string; readonly keepHistory?: boolean } = {}): void {
  const { session, page, back } = networkStore.getState();
  if (!session) return;
  if (page && page.url !== url && !options.keepHistory) networkStore.setState({ back: [...back, page.url].slice(-MAX_KEPT) });
  request(options.method ?? 'GET', url, options.body, 0);
}

export function goBack(): void {
  const { back } = networkStore.getState();
  const url = back.at(-1);
  if (url === undefined) return;
  networkStore.setState({ back: back.slice(0, -1) });
  navigate(url, { keepHistory: true });
}

export function setRouter(on: boolean): void {
  const { session, status } = networkStore.getState();
  if (!session || !status) return;
  session.setRouter(on);
  // Se marca ya, sin esperar al siguiente informe.
  networkStore.setState({ status: { ...status, router: on } });
}

export function clearMessages(): void {
  networkStore.setState({ messages: [] });
}

export function useNetwork<T>(select: (state: NetworkState) => T): T {
  return useStore(networkStore, select);
}
