# Pide datos en JSON a un servidor web y los escribe en la consola.
import network
import requests
import time

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect(RED, CLAVE)
while not wlan.isconnected():
    time.sleep_ms(200)
print("Conectado:", wlan.ifconfig()[0])

while True:
    respuesta = requests.get(SERVIDOR + "/clima?ciudad=Lima")
    clima = respuesta.json()
    print("%s: %d °C, %s" % (clima["ciudad"], clima["temperatura"], clima["cielo"]))
    respuesta = requests.get(SERVIDOR + "/hora")
    print("Son las", respuesta.json()["hora"])
    time.sleep(5)
