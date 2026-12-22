# Publica por MQTT la tensión de IO34 cada 2 s y enciende el LED con las órdenes "on" y "off".
from machine import ADC, Pin
from umqtt.simple import MQTTClient
import network
import time

led = Pin(LED, Pin.OUT)
entrada = ADC(Pin(ENTRADA), atten=ADC.ATTN_11DB)

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
wlan.connect(RED, CLAVE)


def al_recibir(tema, mensaje):
    print(tema.decode(), "->", mensaje.decode())
    led.value(mensaje == b"on")


cliente = MQTTClient("esp32", BROKER, keepalive=30)
cliente.set_callback(al_recibir)
cliente.set_last_will("casa/estado", "desconectado", retain=True)


def conectar():
    while not wlan.isconnected():
        time.sleep_ms(200)
    cliente.connect()
    cliente.publish("casa/estado", "conectado", retain=True)
    cliente.subscribe("casa/led")
    print("Conectado:", wlan.ifconfig()[0])
    print("Publica on u off en casa/led")


conectar()
anterior = time.ticks_ms()
while True:
    try:
        cliente.check_msg()
        if time.ticks_diff(time.ticks_ms(), anterior) >= 2000:
            anterior = time.ticks_ms()
            cliente.publish("casa/voltios", "%.2f" % (entrada.read_u16() * 3.3 / 65535))
    except OSError:
        print("Se perdió la conexión: vuelvo a conectar")
        conectar()
    time.sleep_ms(50)
