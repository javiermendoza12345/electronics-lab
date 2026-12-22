# Red WiFi simulada del ESP32

La red vive en el Worker de la simulación (`packages/arduino/src/network/`). No sale a Internet: la
política de seguridad de la aplicación no lo permite, y así un proyecto ajeno no puede enviar nada.

## Piezas

- `wifi.ts`: router, puntos de acceso, direcciones, DNS y conexiones. Una `Radio` por placa.
- `tcp.ts`: una conexión, con 2 ms de ida, unos 10 Mbit/s y la ventana de recepción del ESP32.
- `wifi-port.ts`: operaciones 40 a 58 de `_elab.host`, que usan `lib/network.py` y `lib/socket.py`.
- `mqtt-broker.ts`: MQTT 3.1.1 con comodines, retenidos, testamento, sesiones persistentes y QoS 0 y 1
  (un mensaje enviado con QoS 2 se acepta y se reparte con QoS 1).
- `http.ts` y `lab-api.ts`: el servidor `api.lab` y el cliente del navegador.

`requests` y `umqtt` son los de micropython-lib, sin cambios, así que ejercitan el `socket` de verdad.

## Tiempo

Todo ocurre en tiempo simulado: conectarse tarda 1,2 s y se reintenta cada 2 s, como hace el ESP32 por
su cuenta. Cada entrega se programa en el reloj de la placa que la recibe. El reloj de `/hora` es el
del equipo.

## Páginas de las placas

El HTML lo escribe el programa de un proyecto, que puede venir de otra persona. `web-page.ts` lo copia
a un shadow root solo con etiquetas y atributos conocidos, no ejecuta JavaScript y aplica los estilos
por CSSOM, que la CSP permite. Un `<iframe>` no sirve: heredaría la CSP sin estilos en línea o, con
origen propio, no abriría sin conexión.

## Límites

- Sin `https`, UDP, `ntptime`, websockets ni Bluetooth.
- El intérprete admite 24 archivos `.py` por placa (`port/main.c`); el ESP32 usa 22 contando `main.py`.
