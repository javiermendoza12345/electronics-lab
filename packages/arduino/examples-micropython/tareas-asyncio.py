# Dos tareas a la vez con asyncio: un LED que parpadea y un contador.
from machine import Pin
import asyncio

led = Pin(LED, Pin.OUT)


async def parpadear(ms):
    while True:
        led.toggle()
        await asyncio.sleep_ms(ms)


async def contar():
    n = 0
    while True:
        print("Cuenta:", n)
        n += 1
        await asyncio.sleep(1)


async def principal():
    asyncio.create_task(parpadear(150))
    await contar()


asyncio.run(principal())
