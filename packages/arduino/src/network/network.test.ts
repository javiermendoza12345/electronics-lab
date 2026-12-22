import { describe, expect, it } from 'vitest';
import type { ArduinoSimulation } from '../cosim.js';
import { python, serialText } from '../test-kit.js';
import type { WebResponse } from './wifi.js';

const JOIN = `import network, time
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect("Laboratorio", "electronica")
while not wlan.isconnected():
    time.sleep_ms(50)
`;

/** Avanza hasta que llegue la respuesta a una petición del navegador. */
function browse(sim: ArduinoSimulation, url: string, body?: string): WebResponse {
  sim.network!.browse({ id: 1, method: body === undefined ? 'GET' : 'POST', url, ...(body === undefined ? {} : { body }) });
  for (let i = 0; i < 1200; i++) {
    sim.run(0.01);
    const [response] = sim.network!.report().responses;
    if (response) return response;
  }
  throw new Error('sin respuesta');
}

describe('WiFi simulado del ESP32', () => {
  it('se conecta a la red, da su dirección y busca redes', async () => {
    const sim = await python('esp32', `${JOIN}print(wlan.ifconfig(), wlan.status() == network.STAT_GOT_IP, wlan.status("rssi"))\nprint([n[0] for n in wlan.scan()])\nprint(wlan.config("mac"))\n`);
    sim.run(3.2);
    const text = serialText(sim);
    expect(text).toContain("('192.168.1.50', '255.255.255.0', '192.168.1.1', '192.168.1.1') True -52");
    expect(text).toContain("[b'Laboratorio', b'Vecino']");
    expect(sim.network!.report().events).toMatchObject([{ kind: 'connected', args: ['Laboratorio'], componentId: 'u' }]);
  });

  it('una clave mala o una red que no existe dan su estado, sin repetir el aviso', async () => {
    const source = (ssid: string, key: string) => `import network, time\nw = network.WLAN(network.STA_IF)\nw.active(True)\nw.connect("${ssid}", "${key}")\ntime.sleep(8)\nprint(w.isconnected(), w.status())\n`;
    const wrong = await python('esp32', source('Laboratorio', 'otra'));
    wrong.run(8.1);
    expect(serialText(wrong)).toContain('False 202');
    expect(wrong.network!.report().events.map((e) => e.kind)).toEqual(['wrong-key']);
    const missing = await python('esp32', source('MiCasa', ''));
    missing.run(8.1);
    expect(serialText(missing)).toContain('False 201');
  });

  it('la Pico normal no tiene WiFi', async () => {
    const sim = await python('pico', 'import network\nnetwork.WLAN(0)\n');
    sim.run(0.1);
    expect(serialText(sim)).toContain('esta placa no tiene WiFi');
    expect(sim.network).toBeNull();
  });

  it('sirve una página web que enciende el LED', async () => {
    const sim = await python(
      'esp32',
      `${JOIN}import socket
from machine import Pin
led = Pin(2, Pin.OUT)
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
s.bind(("", 80))
s.listen(5)
while True:
    conn, addr = s.accept()
    request = str(conn.recv(1024))
    print(addr[0], request[:20])
    if "/?led=on" in request:
        led.on()
    conn.send("HTTP/1.1 200 OK\\n")
    conn.send("Content-Type: text/html\\n")
    conn.send("Connection: close\\n\\n")
    conn.sendall("<h1>LED %d</h1>" % led.value() + "x" * 20000)
    conn.close()
`,
    );
    sim.run(1.5);
    expect(sim.network!.report().boards).toMatchObject([{ station: { state: 'connected', ip: '192.168.1.50' }, ports: [80] }]);
    const page = browse(sim, 'http://192.168.1.50/?led=on');
    expect(page).toMatchObject({ status: 200, type: 'text/html', error: null });
    expect(page.body.startsWith('<h1>LED 1</h1>xxx')).toBe(true);
    expect(page.body).toHaveLength(20014);
    expect(sim.snapshot().pins['u:IO2']).toBe('high');
    expect(serialText(sim)).toContain("192.168.1.2 b'GET /?led=on HTTP");
    expect(browse(sim, 'http://mpy-esp32.local/').status).toBe(200);
    expect(browse(sim, 'http://192.168.1.50:81/').error).toBe('refused');
    expect(browse(sim, 'http://google.com/').error).toBe('unknown-host');
    expect(browse(sim, 'https://192.168.1.50/').error).toBe('bad-url');
    expect(JSON.parse(browse(sim, 'http://api.lab/eco', 'a=1').body)).toMatchObject({ metodo: 'POST', cuerpo: 'a=1' });
  });

  it('pide datos con requests, con y sin cuerpo, y explica lo que no puede hacer', async () => {
    const sim = await python(
      'esp32',
      `${JOIN}import requests, urequests
r = requests.get("http://api.lab/clima?ciudad=Lima")
print(r.status_code, r.json()["ciudad"])
print(urequests.post("http://api.lab/eco", json={"t": 21}).json()["cuerpo"])
for url in ("https://api.lab/", "http://google.com/", "http://192.168.1.1/", "http://192.168.1.77/"):
    try:
        requests.get(url)
    except OSError as e:
        print(repr(e))
`,
    );
    sim.run(6);
    const text = serialText(sim);
    expect(text).toContain('200 Lima\r\n{"t": 21}\r\n');
    expect(text).toContain('usa http://');
    expect(text).toContain('OSError(-202,)\r\nOSError(104,)\r\nOSError(113,)');
    expect(sim.network!.report().events.map((e) => e.kind)).toEqual(['connected', 'unknown-host', 'refused', 'unreachable']);
  });

  it('MQTT: publica, recibe, retiene, y avisa con el testamento', async () => {
    const sim = await python(
      'esp32',
      `${JOIN}from umqtt.simple import MQTTClient
def cb(topic, msg):
    print("llega", topic, msg)
c = MQTTClient("placa", "test.mosquitto.org", keepalive=5)
c.set_callback(cb)
c.set_last_will("casa/estado", "caido")
c.connect()
c.subscribe("casa/+/orden")
c.publish("casa/temp", "21.5", retain=True, qos=1)
print("listo")
for i in range(20):
    c.check_msg()
    time.sleep_ms(50)
c.wait_msg()
print("fin")
time.sleep(20)
`,
    );
    sim.run(1.6);
    expect(serialText(sim)).toContain('listo');
    let report = sim.network!.report();
    expect(report.mqttClients).toEqual(['placa']);
    expect(report.messages).toMatchObject([{ from: 'placa', topic: 'casa/temp', payload: '21.5', retain: true }]);
    sim.network!.publish('casa/led/orden', 'on', false);
    sim.network!.publish('casa/led', 'no', false);
    sim.run(0.2);
    expect(serialText(sim)).toBe("llega b'casa/led/orden' b'on'\r\n");
    sim.run(1);
    sim.network!.publish('casa/x/orden', 'ñ', false);
    sim.run(0.1);
    expect(serialText(sim)).toContain('fin');
    // Deja de dar señales: a los 7,5 s el broker publica su testamento.
    sim.run(8);
    report = sim.network!.report();
    expect(report.messages.at(-1)).toMatchObject({ topic: 'casa/estado', payload: 'caido' });
    expect(report.mqttClients).toEqual([]);
  });

  it('asyncio: un servidor atiende varias páginas a la vez', async () => {
    const sim = await python(
      'esp32',
      `${JOIN}import asyncio
async def serve(reader, writer):
    line = await reader.readline()
    while await reader.readline() != b"\\r\\n":
        pass
    if b"/lento" in line:
        await asyncio.sleep(1)
    writer.write(b"HTTP/1.0 200 OK\\r\\n\\r\\n" + line.split()[1])
    await writer.drain()
    writer.close()
    await writer.wait_closed()
async def main():
    await asyncio.start_server(serve, "0.0.0.0", 80)
    r, w = await asyncio.open_connection("api.lab", 80)
    w.write(b"GET /hora HTTP/1.0\\r\\n\\r\\n")
    await w.drain()
    print(await r.readline())
    while True:
        await asyncio.sleep(10)
asyncio.run(main())
`,
    );
    sim.run(1.5);
    expect(serialText(sim)).toContain('200 OK');
    sim.network!.browse({ id: 1, method: 'GET', url: 'http://192.168.1.50/lento' });
    sim.network!.browse({ id: 2, method: 'GET', url: 'http://192.168.1.50/rapido' });
    sim.run(1.2);
    expect(sim.network!.report().responses.map((r) => [r.id, r.body])).toEqual([[2, '/rapido'], [1, '/lento']]);
  });

  it('sin router se cortan las conexiones, y al volver la placa se conecta sola', async () => {
    const sim = await python(
      'esp32',
      `${JOIN}import socket
s = socket.socket()
s.connect(("192.168.1.30", 1883))
try:
    s.recv(10)
except OSError as e:
    print("corte", e.errno, wlan.isconnected())
while not wlan.isconnected():
    time.sleep_ms(100)
print("de vuelta")
s = socket.socket()
s.settimeout(0.5)
s.connect(("192.168.1.30", 1883))
try:
    s.recv(10)
except OSError as e:
    print(repr(e))
`,
    );
    sim.run(1.4);
    sim.network!.setRouter(false);
    sim.run(2);
    expect(serialText(sim)).toContain('corte 104 False');
    sim.network!.setRouter(true);
    sim.run(5);
    expect(serialText(sim)).toContain('de vuelta\r\nOSError(110,)');
    expect(sim.network!.report().events.map((e) => e.kind)).toEqual(['connected', 'lost', 'no-network', 'connected']);
  });

  it('punto de acceso propio, visible desde el navegador', async () => {
    const sim = await python(
      'esp32',
      `import network, socket
ap = network.WLAN(network.AP_IF)
ap.config(essid="MiPlaca", password="12345678")
ap.active(True)
print(ap.ifconfig()[0])
s = socket.socket()
s.bind(socket.getaddrinfo("0.0.0.0", 80)[0][-1])
s.listen(1)
while True:
    c, a = s.accept()
    f = c.makefile("rwb", 0)
    while True:
        l = f.readline()
        if not l or l == b"\\r\\n":
            break
    c.send("hola sin cabeceras")
    c.close()
`,
    );
    sim.run(0.2);
    expect(serialText(sim)).toContain('192.168.4.1');
    expect(sim.network!.report().boards[0]!.accessPoint).toEqual({ ssid: 'MiPlaca', ip: '192.168.4.1', stations: 0 });
    expect(browse(sim, 'http://192.168.4.1/').body).toBe('hola sin cabeceras');
  });
});
