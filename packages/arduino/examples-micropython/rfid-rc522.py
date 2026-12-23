# Lee el identificador (UID) de una tarjeta con un lector RFID RC522 y cuenta sus visitas en la
# propia tarjeta. El módulo se alimenta a 3,3 V.
from machine import Pin, SPI
from mfrc522 import MFRC522
import time

BLOQUE = 4  # Primer bloque de datos del sector 1.
lector = MFRC522(SPI(BUS, baudrate=1000000), cs=Pin(CS), rst=Pin(RST))
print("Acerca una tarjeta")

while True:
    uid = lector.read_uid()
    if uid:
        print("UID:", " ".join("%02X" % b for b in uid))
        if lector.auth(BLOQUE, uid):
            datos = bytearray(lector.read(BLOQUE))
            datos[0] = (datos[0] + 1) % 256
            if lector.write(BLOQUE, datos):
                print("Visitas:", datos[0])
        lector.halt()  # No se vuelve a leer hasta que se retire y se acerque otra vez.
    time.sleep_ms(100)
