import { lowerToAnalog } from '@elab/analog';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, BOARDS, parseIntelHex } from '../index.js';
import { EmscriptenToolHost, type EmscriptenFactory } from './emscripten-host.js';
import { Sysroot, compileSketch } from './toolchain.js';

/**
 * El compilador que usa el navegador (frontend/public/engines/avr-gcc: avr-gcc 7.3.0 en
 * WebAssembly, ver engines-build/avr-gcc) compila los ejemplos y sketches con bibliotecas, y
 * lo compilado funciona en el simulador.
 */

const DIST = new URL('../../../../frontend/public/engines/avr-gcc/', import.meta.url);
const host = new EmscriptenToolHost(async (tool) => {
  const mod = (await import(new URL(`${tool}.mjs`, DIST).href)) as { default: EmscriptenFactory };
  const wasm = await WebAssembly.compile(gunzipSync(readFileSync(new URL(`${tool}.wasm.gzip`, DIST))));
  return { factory: mod.default, wasm };
});
const sysroot = Sysroot.fromTar(gunzipSync(readFileSync(new URL('sysroot.tar.gzip', DIST))));
const EXAMPLES = new URL('../../examples/', import.meta.url);
const UNO = BOARDS['uno']!;

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
type Part = [string, string, Record<string, number | string | boolean>?];
type Wire = [string, string, string, string];

function simulate(parts: Part[], wires: Wire[], hex: string): ArduinoSimulation {
  const components: ComponentInstance[] = parts.map(([id, typeId, props], i) => ({
    id,
    typeId,
    typeVersion: 1,
    ref: `${resolve(typeId)!.refPrefix}${i + 1}`,
    position: { x: 0, y: 0 },
    rotation: 0,
    flipped: false,
    props: props ?? {},
  }));
  const end = (c: string, p: string): WireEnd => ({ componentId: c, pinId: p });
  const circuit: Circuit = { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
  const lowered = lowerToAnalog(buildNetlist(circuit, { resolve }), resolve, { realtime: true });
  expect(lowered.diagnostics).toEqual([]);
  return new ArduinoSimulation(lowered.circuit, new Map([['u', parseIntelHex(hex, UNO.flashBytes)]]));
}

async function build(source: string): Promise<string> {
  const r = await compileSketch(source, host, sysroot);
  if (!r.ok) throw new Error(r.log);
  return r.hex;
}

describe('compilador de Arduino en WebAssembly', () => {
  it('compila todos los ejemplos', { timeout: 120_000 }, async () => {
    for (const name of readdirSync(EXAMPLES)) {
      const r = await compileSketch(readFileSync(new URL(`${name}/${name}.ino`, EXAMPLES), 'utf8'), host, sysroot);
      expect(r.ok, `${name}: ${r.ok ? '' : r.log}`).toBe(true);
      if (r.ok) expect(r.size.flash).toBeLessThan(UNO.flashBytes - 512);
    }
  });

  it('el parpadeo compilado cambia D13 cada 500 ms', { timeout: 30_000 }, async () => {
    const sim = simulate([['u', 'board.arduino-uno']], [], await build(readFileSync(new URL('parpadeo/parpadeo.ino', EXAMPLES), 'utf8')));
    const states: string[] = [];
    for (const t of [0.25, 0.75, 1.25, 1.75]) {
      sim.run(t - sim.time);
      states.push(sim.snapshot().pins['u:D13'] ?? '?');
    }
    expect(states).toEqual(['high', 'low', 'high', 'low']);
  });

  it('declara solas las funciones definidas más abajo y usa Serial', { timeout: 30_000 }, async () => {
    const hex = await build(`void setup() {
  Serial.begin(9600);
  Serial.println(doble(21));
}
void loop() {}
int doble(int x) { return 2 * x; }
`);
    const sim = simulate([['u', 'board.arduino-uno']], [], hex);
    sim.run(0.2);
    expect(new TextDecoder().decode(sim.takeSerial().get('u'))).toBe('42\r\n');
  });

  it('biblioteca Servo: el servo va al ángulo pedido', { timeout: 30_000 }, async () => {
    const hex = await build(`#include <Servo.h>
Servo s;
void setup() { s.attach(9); s.write(45); }
void loop() {}
`);
    const sim = simulate([['u', 'board.arduino-uno'], ['m', 'actuator.servo']], [['u', '5V', 'm', 'VCC'], ['u', 'GND', 'm', 'GND'], ['u', 'D9', 'm', 'SIG']], hex);
    sim.run(0.5);
    expect(sim.snapshot().devices['m']?.angle).toBeCloseTo(45, -1);
  });

  it('biblioteca LiquidCrystal_I2C: la pantalla muestra el texto', { timeout: 30_000 }, async () => {
    const hex = await build(`#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  lcd.init();
  lcd.backlight();
  lcd.print("Hola");
  lcd.setCursor(0, 1);
  lcd.print(12.5, 1);
}
void loop() {}
`);
    const wires: Wire[] = [['u', '5V', 'l', 'VCC'], ['u', 'GND', 'l', 'GND'], ['u', 'A4', 'l', 'SDA'], ['u', 'A5', 'l', 'SCL']];
    const sim = simulate([['u', 'board.arduino-uno'], ['l', 'display.lcd-i2c']], wires, hex);
    sim.run(1.5);
    const d = sim.snapshot().devices['l'];
    expect(d?.backlight).toBe(true);
    expect(d?.lines).toEqual(['Hola            ', '12.5            ']);
  });

  it('compila con cada biblioteca disponible', { timeout: 60_000 }, async () => {
    const sketches: Record<string, string> = {
      Stepper: '#include <Stepper.h>\nStepper m(2048, 8, 10, 9, 11);\nvoid setup() { m.setSpeed(10); }\nvoid loop() { m.step(100); }\n',
      DHT: '#include <DHT.h>\nDHT dht(2, DHT11);\nvoid setup() { Serial.begin(9600); dht.begin(); }\nvoid loop() { Serial.println(dht.readTemperature()); delay(2000); }\n',
      OneWire: '#include <OneWire.h>\nOneWire bus(2);\nvoid setup() { byte rom[8]; if (bus.search(rom)) bus.reset(); }\nvoid loop() {}\n',
      DallasTemperature: '#include <OneWire.h>\n#include <DallasTemperature.h>\nOneWire bus(2);\nDallasTemperature s(&bus);\nvoid setup() { s.begin(); }\nvoid loop() { s.requestTemperatures(); s.getTempCByIndex(0); }\n',
      Keypad: "#include <Keypad.h>\nchar k[2][2] = {{'1', '2'}, {'3', '4'}};\nbyte f[2] = {9, 8}, c[2] = {7, 6};\nKeypad t = Keypad(makeKeymap(k), f, c, 2, 2);\nvoid setup() {}\nvoid loop() { t.getKey(); }\n",
      MFRC522: '#include <SPI.h>\n#include <MFRC522.h>\nMFRC522 r(10, 9);\nvoid setup() { SPI.begin(); r.PCD_Init(); }\nvoid loop() { r.PICC_IsNewCardPresent(); }\n',
      Adafruit_MPU6050: '#include <Adafruit_MPU6050.h>\nAdafruit_MPU6050 m;\nvoid setup() { m.begin(); }\nvoid loop() { sensors_event_t a, g, t; m.getEvent(&a, &g, &t); }\n',
      RTClib: '#include <RTClib.h>\nRTC_DS3231 r;\nvoid setup() { r.begin(); r.adjust(DateTime(F(__DATE__), F(__TIME__))); }\nvoid loop() {}\n',
      Adafruit_NeoPixel: '#include <Adafruit_NeoPixel.h>\nAdafruit_NeoPixel tira(8, 6, NEO_GRB + NEO_KHZ800);\nvoid setup() { tira.begin(); tira.setPixelColor(0, tira.Color(255, 0, 0)); tira.show(); }\nvoid loop() {}\n',
      Adafruit_SSD1306: '#include <Adafruit_SSD1306.h>\n#include <Fonts/FreeSans9pt7b.h>\nAdafruit_SSD1306 d(128, 64, &Wire, -1);\nvoid setup() { d.begin(SSD1306_SWITCHCAPVCC, 0x3C); d.setFont(&FreeSans9pt7b); d.print("hola"); d.display(); }\nvoid loop() {}\n',
      LiquidCrystal: '#include <LiquidCrystal.h>\nLiquidCrystal lcd(12, 11, 5, 4, 3, 2);\nvoid setup() { lcd.begin(16, 2); lcd.print("hola"); }\nvoid loop() {}\n',
      SoftwareSerial: '#include <SoftwareSerial.h>\nSoftwareSerial bt(10, 11);\nvoid setup() { bt.begin(9600); bt.println("hola"); }\nvoid loop() {}\n',
      EEPROM: '#include <EEPROM.h>\nvoid setup() { EEPROM.write(0, EEPROM.read(0) + 1); }\nvoid loop() {}\n',
      SPI: '#include <SPI.h>\nvoid setup() { SPI.begin(); SPI.transfer(0x42); }\nvoid loop() {}\n',
    };
    for (const [lib, src] of Object.entries(sketches)) {
      const r = await compileSketch(src, host, sysroot);
      expect(r.ok, `${lib}: ${r.ok ? '' : r.log}`).toBe(true);
      if (r.ok) expect(r.libraries).toContain(lib);
    }
  });

  it('informa de los errores con su línea y una explicación', { timeout: 30_000 }, async () => {
    const r = await compileSketch('void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {\n  digitalWrite(led, HIGH);\n}\n', host, sysroot);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.stage).toBe('compile');
    const errors = r.diagnostics.filter((d) => d.severity === 'error');
    expect(errors.map((d) => d.line)).toEqual([3, 5]);
    expect(errors[0]?.hint).toMatch(/punto y coma/);
    expect(errors[1]?.hint).toMatch(/«led»/);
  });

  it('informa de bibliotecas que no existen y de funciones sin definir', { timeout: 30_000 }, async () => {
    const missing = await compileSketch('#include <NoExiste.h>\nvoid setup() {}\nvoid loop() {}\n', host, sysroot);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.diagnostics[0]).toMatchObject({ line: 1, hint: expect.stringMatching(/«NoExiste\.h»/) as unknown });
    const undef = await compileSketch('void parpadear();\nvoid setup() {}\nvoid loop() { parpadear(); }\n', host, sysroot);
    expect(undef.ok).toBe(false);
    if (!undef.ok) {
      expect(undef.stage).toBe('link');
      expect(undef.diagnostics[0]?.hint).toMatch(/«parpadear\(\)»/);
    }
  });
});
