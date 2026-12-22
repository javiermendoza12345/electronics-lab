# El ESP32 sirve una página web que enciende el LED y muestra la tensión de IO34.
from machine import ADC, Pin
import network
import socket
import time

led = Pin(LED, Pin.OUT)
entrada = ADC(Pin(ENTRADA), atten=ADC.ATTN_11DB)

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect(RED, CLAVE)
print("Conectando a", RED)
while not wlan.isconnected():
    time.sleep_ms(200)
print("Abre http://%s en la pestaña WiFi" % wlan.ifconfig()[0])

PAGINA = """<!DOCTYPE html>
<html><head><title>Mi ESP32</title>
<meta name="viewport" content="width=device-width">
<style>
body { font-family: sans-serif; text-align: center; background: #f1f5f9; }
.boton { display: inline-block; padding: 10px 24px; margin: 4px; border-radius: 8px;
  color: white; text-decoration: none; background: #16a34a; }
.apagar { background: #dc2626; }
</style></head><body>
<h2>Mi ESP32</h2>
<p>El LED está <b>%s</b></p>
<p><a class="boton" href="/encender">Encender</a> <a class="boton apagar" href="/apagar">Apagar</a></p>
<p>Entrada analógica: %.2f V</p>
</body></html>"""

servidor = socket.socket()
servidor.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
servidor.bind(("", 80))
servidor.listen(5)

while True:
    cliente, direccion = servidor.accept()
    peticion = cliente.recv(1024).decode()
    ruta = peticion.split(" ")[1] if " " in peticion else "/"
    print(direccion[0], "pide", ruta)
    if ruta == "/encender":
        led.on()
    elif ruta == "/apagar":
        led.off()
    voltios = entrada.read_u16() * 3.3 / 65535
    cliente.send("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n")
    cliente.sendall(PAGINA % ("encendido" if led.value() else "apagado", voltios))
    cliente.close()
