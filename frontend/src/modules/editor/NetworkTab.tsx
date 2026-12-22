import { DEFAULT_WIFI, topicMatches, type NetworkBoard, type NetworkEvent } from '@elab/arduino';
import { Wifi, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { t } from '../../app/i18n';
import { clearMessages, networkStore, setRouter, useNetwork } from '../../stores/network';
import { useEditor } from './editor-context';
import { MiniBrowser } from './MiniBrowser';

const HEADING = 'mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500';
const FIELD = 'min-w-0 rounded-md border border-slate-300 px-2 py-1 font-mono';
const BUTTON = 'rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50';

/** Red WiFi simulada: estado de las placas, navegador y mensajes MQTT. */
export function NetworkTab() {
  return (
    <div className="flex h-full min-h-0 gap-3 text-xs">
      <StatusColumn />
      <MiniBrowser />
      <MqttColumn />
    </div>
  );
}

function useRefs(): (id: string) => string {
  const components = useEditor((s) => s.history.present.components);
  return (id) => components.find((c) => c.id === id)?.ref ?? id;
}

function StatusColumn() {
  const status = useNetwork((s) => s.status);
  const running = useNetwork((s) => s.session !== null);
  const events = useNetwork((s) => s.events);
  const refOf = useRefs();
  const on = status?.router ?? true;
  return (
    <section aria-label={t('Red WiFi')} className="flex w-48 shrink-0 flex-col gap-2 overflow-y-auto pr-1">
      <div>
        <h3 className={HEADING}>{t('Red WiFi')}</h3>
        <p>
          {t('Nombre')}: <code className="select-all font-semibold">{DEFAULT_WIFI.ssid}</code>
        </p>
        <p>
          {t('Clave')}: <code className="select-all font-semibold">{DEFAULT_WIFI.password}</code>
        </p>
        <label className="mt-1 flex items-center gap-1.5">
          <input type="checkbox" checked={on} disabled={!running} onChange={(e) => setRouter(e.target.checked)} />
          {on ? <Wifi size={12} /> : <WifiOff size={12} />} {t('Router encendido')}
        </label>
        <p className="mt-1 text-slate-500">{t('Es una red simulada, sin salida a Internet. En ella están tus placas, el servidor web api.lab y el broker MQTT broker.lab.')}</p>
      </div>
      {status ? (
        <ul className="space-y-1">
          {status.boards.map((b) => (
            <li key={b.componentId} data-wifi={refOf(b.componentId)}>
              <span className="font-semibold">{refOf(b.componentId)}</span> {boardState(b)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-slate-500">{t('Pulsa Ejecutar para poner la red en marcha.')}</p>
      )}
      {events.length > 0 ? (
        <div>
          <h3 className={HEADING}>{t('Qué ha pasado')}</h3>
          <ol className="space-y-0.5" data-testid="wifi-events">
            {events
              .map((e) => (
                <li key={e.id}>
                  <span className="font-mono text-slate-500">{e.time.toFixed(1)} s</span> {refOf(e.componentId)}: {eventText(e)}
                </li>
              ))
              .reverse()}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

function boardState({ station, accessPoint, ports }: NetworkBoard): string {
  const parts: string[] = [];
  if (station) {
    if (station.state === 'connected') parts.push(t('conectada, {0}', { 0: station.ip ?? '' }));
    else if (station.state === 'connecting') parts.push(t('conectando a «{0}»…', { 0: station.ssid }));
    else if (station.state === 'wrong-key') parts.push(t('clave incorrecta'));
    else if (station.state === 'no-network') parts.push(t('no encuentra «{0}»', { 0: station.ssid }));
    else parts.push(t('sin conectar'));
  }
  if (accessPoint) parts.push(t('punto de acceso «{0}», {1}', { 0: accessPoint.ssid, 1: accessPoint.ip }));
  if (parts.length === 0) parts.push(t('WiFi apagado'));
  if (ports.length > 0) parts.push(t('escucha en el puerto {0}', { 0: ports.join(', ') }));
  return parts.join(' · ');
}

function eventText({ kind, args }: NetworkEvent): string {
  const [a = '', b = ''] = args;
  switch (kind) {
    case 'connected':
      return t('conectada a «{0}»', { 0: a });
    case 'lost':
      return t('perdió la red «{0}»', { 0: a });
    case 'wrong-key':
      return t('la clave de «{0}» no es correcta', { 0: a });
    case 'no-network':
      return t('no hay ninguna red «{0}». La del laboratorio es «{1}»', { 0: a, 1: DEFAULT_WIFI.ssid });
    case 'ap':
      return t('creó la red «{0}» en {1}', { 0: a, 1: b });
    case 'listening':
      return t('espera conexiones en el puerto {0}', { 0: a });
    case 'unknown-host':
      return t('«{0}» no existe en la red simulada, que no tiene salida a Internet', { 0: a });
    case 'refused':
      return t('{0} rechazó la conexión', { 0: a });
    default:
      return t('nadie responde en {0}', { 0: a });
  }
}

function MqttColumn() {
  const running = useNetwork((s) => s.session !== null);
  const clients = useNetwork((s) => s.status?.mqttClients);
  const messages = useNetwork((s) => s.messages);
  const [filter, setFilter] = useState('#');
  const [topic, setTopic] = useState('casa/led');
  const [payload, setPayload] = useState('on');
  const [retain, setRetain] = useState(false);
  const shown = messages.filter((m) => topicMatches(filter.trim() || '#', m.topic));
  const validTopic = topic.trim() !== '' && !/[+#]/.test(topic);

  const publish = (e: FormEvent) => {
    e.preventDefault();
    if (validTopic) networkStore.getState().session?.publishMqtt({ topic: topic.trim(), payload, retain });
  };

  return (
    <section aria-label={t('MQTT')} className="flex min-h-0 w-72 shrink-0 flex-col gap-1">
      <div className="flex items-center gap-1">
        <h3 className="font-semibold uppercase tracking-wide text-slate-500">{t('MQTT')}</h3>
        <span className="min-w-0 flex-1 truncate text-slate-500">{clients && clients.length > 0 ? t('Conectados: {0}', { 0: clients.join(', ') }) : t('Sin clientes')}</span>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('Filtrar por tema')} title={t('Filtrar por tema: + vale por un nivel y # por todos los siguientes')} className={`${FIELD} w-14`} />
        <button type="button" onClick={clearMessages} className={BUTTON}>
          {t('Limpiar')}
        </button>
      </div>
      <ol
        ref={(el) => {
          if (el) el.scrollTop = el.scrollHeight;
        }}
        data-testid="mqtt-messages"
        className="min-h-0 flex-1 overflow-auto rounded bg-console p-2 font-mono text-emerald-400"
      >
        {shown.map((m) => (
          <li key={m.id} title={t('De {0}, a los {1} s', { 0: m.from, 1: m.time.toFixed(2) })}>
            <span className="opacity-70">{m.topic}</span> {m.payload}
            {m.retain ? <span className="opacity-70"> {t('(retenido)')}</span> : null}
          </li>
        ))}
      </ol>
      <form onSubmit={publish} className="flex items-center gap-1">
        <input value={topic} onChange={(e) => setTopic(e.target.value)} aria-label={t('Tema')} aria-invalid={!validTopic} spellCheck={false} className={`${FIELD} w-16 flex-1`} />
        <input value={payload} onChange={(e) => setPayload(e.target.value)} aria-label={t('Mensaje')} spellCheck={false} className={`${FIELD} w-12`} />
        <label className="flex items-center gap-1" title={t('El broker lo guarda y se lo da a quien se suscriba después')}>
          <input type="checkbox" checked={retain} onChange={(e) => setRetain(e.target.checked)} /> {t('Retener')}
        </label>
        <button type="submit" disabled={!running || !validTopic} className={BUTTON}>
          {t('Publicar')}
        </button>
      </form>
    </section>
  );
}
