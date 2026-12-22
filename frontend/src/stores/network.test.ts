import type { NetworkReport, WebRequest, WebResponse } from '@elab/arduino';
import { beforeEach, describe, expect, it } from 'vitest';
import { attachNetwork, goBack, navigate, networkStore, receiveNetwork, typedUrl } from './network';

const report = (responses: readonly WebResponse[] = [], messages: NetworkReport['messages'] = []): NetworkReport => ({ router: true, boards: [], mqttClients: [], events: [], messages, responses });
const response = (id: number, extra: Partial<WebResponse> = {}): WebResponse => ({ id, status: 200, type: 'text/html', location: null, body: '', ms: 1, error: null, ...extra });

describe('navegador y mensajes de la red simulada', () => {
  let asked: WebRequest[] = [];
  const last = (): WebRequest => asked.at(-1)!;
  beforeEach(() => {
    asked = [];
    attachNetwork({ setRouter: () => undefined, browse: (r) => asked.push(r), publishMqtt: () => undefined });
  });

  it('sigue las redirecciones, vuelve atrás e ignora las respuestas atrasadas', () => {
    navigate('http://1.1.1.1/a');
    const first = last().id;
    navigate('http://1.1.1.1/b');
    receiveNetwork(report([response(first, { body: 'tarde' })]));
    expect(networkStore.getState().page).toBeNull();
    receiveNetwork(report([response(last().id, { status: 303, location: '/c' })]));
    expect(last()).toMatchObject({ method: 'GET', url: 'http://1.1.1.1/c' });
    receiveNetwork(report([response(last().id, { body: 'c' })]));
    expect(networkStore.getState().page).toMatchObject({ url: 'http://1.1.1.1/c', response: { body: 'c' } });
    navigate('http://1.1.1.1/d', { method: 'POST', body: 'x=1' });
    expect(last()).toMatchObject({ method: 'POST', body: 'x=1' });
    receiveNetwork(report([response(last().id)]));
    goBack();
    expect(last().url).toBe('http://1.1.1.1/c');
    expect(networkStore.getState().back).toEqual([]);
  });

  it('una redirección sin fin se detiene', () => {
    navigate('http://1.1.1.1/');
    for (let i = 0; i < 10; i++) receiveNetwork(report([response(last().id, { status: 302, location: '/' })]));
    expect(asked).toHaveLength(6);
    expect(networkStore.getState().loading).toBeNull();
  });

  it('guarda solo los últimos mensajes y se vacía al volver a ejecutar', () => {
    const message = (n: number) => ({ time: n, from: 'x', topic: 't', payload: String(n), retain: false });
    receiveNetwork(report([], Array.from({ length: 150 }, (_, i) => message(i))));
    receiveNetwork(report([], Array.from({ length: 150 }, (_, i) => message(150 + i))));
    expect(networkStore.getState().messages).toHaveLength(200);
    expect(networkStore.getState().messages.at(-1)?.payload).toBe('299');
    attachNetwork(null);
    expect(networkStore.getState().messages).toHaveLength(200);
    attachNetwork({ setRouter: () => undefined, browse: () => undefined, publishMqtt: () => undefined });
    expect(networkStore.getState().messages).toHaveLength(0);
  });

  it('completa la dirección escrita', () => {
    expect(typedUrl(' 192.168.1.50/x ')).toBe('http://192.168.1.50/x');
    expect(typedUrl('https://a')).toBe('https://a');
  });
});
