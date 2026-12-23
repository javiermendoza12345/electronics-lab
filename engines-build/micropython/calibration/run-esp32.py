"""Ejecuta un programa en el firmware oficial del ESP32 con el QEMU de Espressif y muestra lo que escribe.

Dentro de la imagen espressif/idf:v5.4.2: run-esp32.py < programa.py, con el firmware (4 MB) en
medidas/flash.bin.
Con -icount shift=3 cada instrucción dura 8 ns simulados.
"""
import glob
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

flash = Path(__file__).resolve().parent.parent / "medidas/flash.bin"
qemu = glob.glob("/opt/esp/tools/qemu-xtensa/*/qemu/bin/qemu-system-xtensa")[0]
p = subprocess.Popen([qemu, "-nographic", "-machine", "esp32", "-icount", "shift=3", "-drive", f"file={flash},if=mtd,format=raw",
                      "-serial", "stdio", "-monitor", "none"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
buf = b""


def reader():
    global buf
    while chunk := os.read(p.stdout.fileno(), 4096):
        buf += chunk


def wait(done, seconds):
    end = time.time() + seconds
    while not done() and time.time() < end and p.poll() is None:
        time.sleep(0.02)
    if not done():
        p.kill()
        sys.exit("Sin respuesta: " + buf[-500:].decode("latin1"))


def send(data):
    p.stdin.write(data)
    p.stdin.flush()


threading.Thread(target=reader, daemon=True).start()
wait(lambda: b">>>" in buf, 60)
send(b"\x01")
wait(lambda: b"exit" in buf, 20)
time.sleep(0.2)
buf = b""
while part := sys.stdin.buffer.read(64):
    send(part)
    time.sleep(0.02)
send(b"\x04")
wait(lambda: buf.count(b"\x04") >= 2, 120)
print(buf.replace(b"\x04", b"\n").decode("latin1"))
p.kill()
