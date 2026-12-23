import { describe, expect, it } from 'vitest';
import { python, serialText, type Wire } from '../test-kit.js';
import { micropythonExample, micropythonExamples } from './examples.js';

/** El intérprete real de MicroPython (WebAssembly) mueve los pines de un circuito simulado. */
describe('MicroPython en la Raspberry Pi Pico y el ESP32', () => {
  it('parpadea el LED de la placa a su hora y escribe por la consola', async () => {
    const sim = await python('pico', 'from machine import Pin\nimport time\nled = Pin("LED", Pin.OUT)\nfor i in range(3):\n    led.toggle()\n    print("vuelta", i)\n    time.sleep(0.5)\n');
    const states: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      sim.run(0.25);
      states.push(sim.snapshot().pins['u:LED']);
      sim.run(0.25);
    }
    expect(states).toEqual(['high', 'low', 'high', 'high']);
    // Al terminar main.py queda la consola interactiva, como en la placa real.
    expect(serialText(sim)).toMatch(/^vuelta 0\r\nvuelta 1\r\nvuelta 2\r\nMicroPython v1\.26\.1 .*>>> $/s);
    sim.serialWrite('u', new TextEncoder().encode('6 * 7\r'));
    sim.run(0.05);
    expect(serialText(sim)).toContain('42');
  });

  it('avisa de los errores con su línea y sigue vivo', async () => {
    const sim = await python('esp32', 'import machine\nx = 1\nprint(x / 0)\n');
    sim.run(0.1);
    expect(serialText(sim)).toMatch(/File "main\.py", line 3, in <module>\r\nZeroDivisionError/);
    sim.serialWrite('u', new TextEncoder().encode('machine.Pin(99)\r'));
    sim.run(0.1);
    expect(serialText(sim)).toContain('invalid pin');
  });

  it('lee un pulsador con pull-up interna y una tensión con el conversor', async () => {
    const source = 'from machine import Pin, ADC\nimport time\nb = Pin(15, Pin.IN, Pin.PULL_UP)\na = ADC(26)\nwhile True:\n    print(b.value(), round(a.read_u16() * 3.3 / 65535, 2))\n    time.sleep_ms(20)\n';
    const wires: Wire[] = [
      ['u', 'GP15', 's', '1'],
      ['s', '2', 'u', 'GND'],
      ['u', '3V3', 'p', '1'],
      ['p', 'W', 'u', 'GP26'],
      ['p', '2', 'u', 'GND2'],
    ];
    const sim = await python('pico', source, [['s', 'electromechanical.pushbutton'], ['p', 'passive.potentiometer']], wires);
    sim.run(0.03);
    expect(serialText(sim)).toBe('1 1.65\r\n1 1.65\r\n');
    sim.setClosed('s', true);
    sim.setPosition('p', 0.25);
    sim.run(0.03);
    expect(serialText(sim)).toMatch(/0 (0\.82|0\.83|2\.47|2\.48)\r\n$/);
  });

  it('el PWM rápido da su valor medio y el lento, sus flancos (servo a 90°)', async () => {
    const source = 'from machine import Pin, PWM, DAC\nled = PWM(Pin(5), freq=5000, duty_u16=16384)\ns = PWM(Pin(18), freq=50)\ns.duty_ns(1472000)\nDAC(Pin(25)).write(128)\n';
    const wires: Wire[] = [
      ['u', 'IO18', 's', 'SIG'],
      ['s', 'VCC', 'u', 'VIN'],
      ['s', 'GND', 'u', 'GND'],
      ['u', 'IO5', 'v', '+'],
      ['v', '-', 'u', 'GND'],
      ['u', 'IO25', 'w', '+'],
      ['w', '-', 'u', 'GND'],
    ];
    const sim = await python('esp32', source, [['s', 'actuator.servo'], ['v', 'instrument.voltmeter'], ['w', 'instrument.voltmeter']], wires);
    sim.run(0.05);
    const shot = sim.snapshot();
    expect(shot.devices['s']?.angle).toBeCloseTo(90, 0);
    sim.run(0.02);
    const [led = 0, dac = 0] = sim.snapshot().probes;
    expect(led).toBeCloseTo(3.3 / 4, 2);
    expect(dac).toBeCloseTo((3.3 * 128) / 255, 2);
  });

  it('interrupciones de pin, temporizadores y asyncio', async () => {
    const source = `from machine import Pin, Timer
import asyncio, time
n = 0
def pulsado(p):
    global n
    n += 1
    print("irq", p, n)
Pin(14, Pin.IN, Pin.PULL_UP).irq(pulsado, Pin.IRQ_FALLING)
Timer(period=100, mode=Timer.PERIODIC, callback=lambda t: print("tic", time.ticks_ms() // 100))
async def tarea(nombre, ms):
    while True:
        await asyncio.sleep_ms(ms)
        print(nombre)
async def main():
    asyncio.create_task(tarea("a", 150))
    await tarea("b", 220)
asyncio.run(main())
`;
    const sim = await python('pico', source, [['s', 'electromechanical.pushbutton']], [['u', 'GP14', 's', '1'], ['s', '2', 'u', 'GND']]);
    sim.run(0.25);
    expect(serialText(sim)).toBe('tic 1\r\na\r\ntic 2\r\nb\r\n');
    sim.setClosed('s', true);
    sim.run(0.03);
    expect(serialText(sim)).toBe('irq Pin(GPIO14) 1\r\n');
  });

  it('LM75 y LCD por I2C, y la lista de direcciones del bus', async () => {
    const source = `from machine import Pin, I2C
from lcd_i2c import LCD
i2c = I2C(0, sda=Pin(4), scl=Pin(5), freq=400000)
print([hex(a) for a in i2c.scan()])
d = i2c.readfrom_mem(0x48, 0, 2)
t = ((d[0] << 8 | d[1]) >> 7) / 2
lcd = LCD(i2c, 0x27)
lcd.putstr("Pico")
lcd.move_to(0, 1)
lcd.putstr("%.1f C" % t)
`;
    const bus = (id: string): Wire[] => [
      ['u', 'GP4', id, 'SDA'],
      ['u', 'GP5', id, 'SCL'],
      ['u', 'VBUS', id, 'VCC'],
      ['u', 'GND', id, 'GND'],
    ];
    const sim = await python('pico', source, [['t', 'sensor.lm75', { temperature: 24.5 }], ['l', 'display.lcd-i2c']], [...bus('t'), ...bus('l')]);
    sim.run(0.3);
    expect(serialText(sim)).toContain("['0x27', '0x48']\r\n");
    expect(sim.snapshot().devices['l']?.lines).toEqual(['Pico            ', '24.5 C          ']);
  });

  it('sensor de distancia, DHT11 y tira de LED direccionables', async () => {
    const source = `from machine import Pin, time_pulse_us
from dht import DHT11
from neopixel import NeoPixel
import time
trig = Pin(5, Pin.OUT, value=0)
echo = Pin(18, Pin.IN)
np = NeoPixel(Pin(4), 8)
np[0] = (255, 0, 16)
np[7] = (0, 32, 0)
np.write()
trig.on(); time.sleep_us(10); trig.off()
print(round(time_pulse_us(echo, 1, 30000) / 58.3, 1))
d = DHT11(Pin(15))
d.measure()
print(d.temperature(), d.humidity())
print(time_pulse_us(echo, 1, 1000))
`;
    const wires: Wire[] = [
      ['u', 'IO5', 'd', 'TRIG'],
      ['u', 'IO18', 'd', 'ECHO'],
      ['u', 'VIN', 'd', 'VCC'],
      ['u', 'GND', 'd', 'GND'],
      ['u', 'IO15', 'h', 'DATA'],
      ['u', 'VIN', 'h', 'VCC'],
      ['u', 'GND', 'h', 'GND'],
      ['u', 'IO4', 'n', 'DIN'],
      ['u', 'VIN', 'n', 'VCC'],
      ['u', 'GND', 'n', 'GND'],
    ];
    const sim = await python('esp32', source, [['d', 'sensor.ultrasonic', { distance: 75 }], ['h', 'sensor.dht11', { temperature: 23, humidity: 61 }], ['n', 'display.ws2812-strip']], wires);
    // El DHT11 descansa 250 ms antes de cada lectura, como en la placa.
    sim.run(0.4);
    expect(serialText(sim)).toMatch(/^75\.0\r\n23 61\r\n-2\r\n/);
    const pixels = sim.snapshot().devices['n']?.pixels;
    expect([pixels?.[0], pixels?.[1], pixels?.[7]]).toEqual(['#ff0010', '#000000', '#002000']);
  });

  it('DHT22 bajo cero, OLED y NEMA 17 con A4988', async () => {
    const source = `from machine import I2C, Pin
from dht import DHT22
from ssd1306 import SSD1306_I2C
d = DHT22(Pin(15))
d.measure()
print("%.1f %.1f" % (d.temperature(), d.humidity()))
oled = SSD1306_I2C(128, 64, I2C(0, sda=Pin(21), scl=Pin(22), freq=400000))
oled.fill_rect(120, 60, 8, 4, 1)
oled.show()
sentido = Pin(18, Pin.OUT, value=0)
paso = Pin(5, Pin.OUT, value=0)
for i in range(50):
    paso.on()
    paso.off()
`;
    const wires: Wire[] = [
      ...['h', 'o', 'm'].flatMap((id): Wire[] => [['u', 'VIN', id, 'VCC'], ['u', 'GND', id, 'GND']]),
      ['u', 'IO15', 'h', 'DATA'],
      ['u', 'IO21', 'o', 'SDA'],
      ['u', 'IO22', 'o', 'SCL'],
      ['u', 'IO5', 'm', 'STEP'],
      ['u', 'IO18', 'm', 'DIR'],
      ['v', '+', 'm', 'VMOT'],
      ['v', '-', 'u', 'GND'],
    ];
    const sim = await python('esp32', source, [['h', 'sensor.dht22', { temperature: -7.3, humidity: 45.6 }], ['o', 'display.oled-ssd1306'], ['m', 'actuator.stepper-a4988'], ['v', 'power.dc-voltage', { voltage: 12 }]], wires);
    sim.run(0.6);
    expect(serialText(sim)).toMatch(/^-7\.3 45\.6\r\n/);
    const { devices } = sim.snapshot();
    const bits = [...(devices['o']?.screen?.bits ?? [])];
    expect(bits.flatMap((b, i) => (b === 0 ? [] : [[i, b]]))).toEqual([60, 61, 62, 63].map((y) => [y * 16 + 15, 0xff]));
    expect(devices['m']?.angle).toBeCloseTo(-90, 6);
  });

  it('L298N, encoder, teclado y 74HC595', async () => {
    const plus = (id: string): Wire[] => [
      ['u', '3V3', id, 'VCC'],
      ['u', 'GND', id, 'GND'],
    ];
    const motor = await python('pico', micropythonExample('motor-l298n', 'pico'), [['l', 'actuator.motor-driver-l298n'], ['m', 'actuator.dc-motor'], ['b', 'power.dc-voltage', { voltage: 12 }]], [['u', 'GP15', 'l', 'ENA'], ['u', 'GP14', 'l', 'IN1'], ['u', 'GP13', 'l', 'IN2'], ['u', 'GND', 'l', 'GND'], ['b', '+', 'l', 'VS'], ['b', '-', 'l', 'GND'], ['l', 'OUT1', 'm', '+'], ['l', 'OUT2', 'm', '-']]);
    motor.run(0.4);
    expect(motor.snapshot().devices['l']?.bridges).toEqual(['forward', 'brake']);
    motor.run(0.1);
    expect(motor.snapshot().indicators['m']).toBeGreaterThan(500);

    const encoder = await python('esp32', micropythonExample('encoder-rotativo', 'esp32'), [['e', 'sensor.rotary-encoder']], [...plus('e'), ['u', 'IO32', 'e', 'CLK'], ['u', 'IO33', 'e', 'DT'], ['u', 'IO25', 'e', 'SW']]);
    encoder.run(0.05);
    encoder.setSensor('e:turn', -3);
    encoder.run(0.1);
    expect(serialText(encoder)).toMatch(/Posición: -3\r\n$/);

    const rows: Wire[] = ['F1', 'F2', 'F3', 'F4', 'C1', 'C2', 'C3', 'C4'].map((pin, i): Wire => ['u', `GP${6 + i}`, 'k', pin]);
    const keypad = await python('pico', micropythonExample('teclado-4x4', 'pico'), [['k', 'electromechanical.keypad-4x4']], rows);
    keypad.run(0.05);
    for (const key of ['3-2', '4-3']) {
      keypad.setClosed(`k:${key}`, true);
      keypad.run(0.05);
      keypad.setClosed(`k:${key}`, false);
      keypad.run(0.05);
    }
    expect(serialText(keypad)).toBe('Pulsa una tecla\r\nTecla: 8\r\nTecla: #\r\n');

    const shift: Wire[] = [...plus('r'), ['r', 'OE', 'r', 'GND'], ['r', 'SRCLR', 'r', 'VCC'], ['u', 'GP19', 'r', 'SER'], ['u', 'GP18', 'r', 'SRCLK'], ['u', 'GP17', 'r', 'RCLK']];
    // También por SPI, con el hardware de la placa.
    const spi = 'from machine import Pin, SPI\nSPI(0, sck=Pin(18), mosi=Pin(19), miso=Pin(16)).write(b"\\xa5")\nPin(17, Pin.OUT, value=0)\nPin(17).on()\n';
    const register = await python('pico', spi, [['r', 'digital.shift-register-74hc595']], shift);
    register.run(0.05);
    expect(register.snapshot().devices['r']?.outputs?.map(Number)).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
  });

  it('DS18B20, MPU6050, DS3231 y RFID RC522', async () => {
    const plus = (id: string): Wire[] => [
      ['u', '3V3', id, 'VCC'],
      ['u', 'GND', id, 'GND'],
    ];
    const i2c = (id: string): Wire[] => [...plus(id), ['u', 'GP4', id, 'SDA'], ['u', 'GP5', id, 'SCL']];
    const heat: Wire[] = [...plus('a'), ...plus('b'), ['u', 'GP2', 'a', 'DATA'], ['u', 'GP2', 'b', 'DATA'], ['r', '1', 'u', '3V3'], ['r', '2', 'u', 'GP2']];
    const ds = await python('pico', micropythonExample('temperatura-ds18b20', 'pico'), [['a', 'sensor.ds18b20', { temperature: 21.5 }], ['b', 'sensor.ds18b20', { temperature: -7.25 }], ['r', 'passive.resistor', { resistance: 4700 }]], heat);
    ds.run(1);
    const text = serialText(ds);
    expect(text).toContain('Sensores encontrados: 2');
    expect(text).toMatch(/Sensor \d: 21\.50 °C/);
    expect(text).toMatch(/Sensor \d: -7\.25 °C/);

    const imu = await python('pico', micropythonExample('inclinacion-mpu6050', 'pico'), [['i', 'sensor.mpu6050', { roll: 45, pitch: 10 }]], i2c('i'));
    imu.run(0.1);
    expect(serialText(imu)).toBe('X: 45.0  Y: 10.0  Giro X: 0\r\n');

    const clock = await python('pico', micropythonExample('reloj-ds3231', 'pico'), [['c', 'sensor.rtc-ds3231', { start: 'sin poner en hora', temperature: -3.5 }]], i2c('c'));
    clock.run(1.2);
    expect(serialText(clock)).toBe('Reloj sin hora: se pone en hora\r\n2026-01-01 12:00:00  -3.50 °C\r\n2026-01-01 12:00:01  -3.50 °C\r\n');

    const rfid = await python('esp32', micropythonExample('rfid-rc522', 'esp32'), [['n', 'sensor.rfid-rc522', { present: 'llavero' }]], [...plus('n'), ['u', 'IO18', 'n', 'SCK'], ['u', 'IO23', 'n', 'MOSI'], ['u', 'IO19', 'n', 'MISO'], ['u', 'IO5', 'n', 'SDA'], ['u', 'IO4', 'n', 'RST']]);
    rfid.run(0.4);
    expect(serialText(rfid)).toBe('Acerca una tarjeta\r\nUID: A3 5F 21 9C\r\nVisitas: 1\r\n');
  });

  it('puerto serie y SPI en bucle', async () => {
    const source = `from machine import UART, SPI, Pin
import time
u = UART(1, 9600, tx=Pin(8), rx=Pin(9))
u.write("hola\\n")
time.sleep_ms(10)
print(u.readline())
s = SPI(0, 1000000, sck=Pin(18), mosi=Pin(19), miso=Pin(16))
r = bytearray(3)
s.write_readinto(b"abc", r)
print(r)
`;
    const sim = await python('pico', source, [], [['u', 'GP8', 'u', 'GP9'], ['u', 'GP19', 'u', 'GP16']]);
    sim.run(0.03);
    expect(serialText(sim)).toContain("b'hola\\n'\r\nbytearray(b'abc')\r\n");
  });

  it('se depura paso a paso: puntos de parada, variables y pila de llamadas', async () => {
    const source = `import time
def suma(a, b):
    c = a + b
    return c
total = 0
for i in range(5):
    total = suma(total, i)
    time.sleep_ms(1)
print("fin", total)
`;
    const sim = await python('pico', source, [], [], { debug: new Map([['u', true]]) });
    sim.setBreakpoints('u', [7]);
    sim.run(0.1);
    expect(sim.paused).toMatchObject({ componentId: 'u', line: 7, locals: expect.anything() });
    const stopped = sim.time;
    sim.run(0.1);
    expect(sim.time).toBe(stopped);
    const step = (command: 'into' | 'over' | 'out' | 'continue'): void => {
      sim.debugCommand('u', command);
      sim.run(0.05);
    };
    step('into');
    expect(sim.paused).toMatchObject({ line: 3, stack: [{ name: 'suma', line: 3 }, { name: '<module>', line: 7 }] });
    expect(sim.paused?.locals).toEqual([{ name: 'a', type: 'int', value: '0' }, { name: 'b', type: 'int', value: '0' }]);
    step('over');
    expect(sim.paused?.line).toBe(4);
    step('out');
    expect(sim.paused?.line).toBe(8);
    step('continue');
    expect(sim.paused?.line).toBe(7);
    step('over');
    step('over');
    expect(sim.paused?.line).toBe(6);
    expect(sim.paused?.globals).toContainEqual({ name: 'total', type: 'int', value: '1' });
    sim.setBreakpoints('u', []);
    step('continue');
    expect(sim.paused).toBeNull();
    expect(serialText(sim)).toContain('fin 10');
  });

  it('todos los ejemplos arrancan en las dos placas', async () => {
    for (const board of ['pico', 'esp32'] as const) {
      for (const id of micropythonExamples(board)) {
        const sim = await python(board, micropythonExample(id, board));
        // Los de WiFi tardan algo más de un segundo en conectarse.
        sim.run(id.startsWith('wifi-') ? 2 : 0.3);
        const text = serialText(sim);
        // Sin el dispositivo conectado, los ejemplos de I2C terminan con el error de la placa real.
        if (['oled-ssd1306', 'inclinacion-mpu6050', 'reloj-ds3231'].includes(id)) expect(text).toContain(board === 'pico' ? 'OSError: [Errno 5] EIO' : 'OSError: [Errno 19] ENODEV');
        else if (id === 'lcd-i2c') expect(text).toContain('Direcciones I2C: []\r\nTraceback');
        else expect(text, `${board}/${id}`).not.toMatch(/Traceback|>>>/);
      }
    }
  });
});
