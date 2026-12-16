import { describe, expect, it } from 'vitest';
import { parseDiagnostics } from './diagnostics.js';
import { prepareSketch, sketchIncludes } from './sketch.js';

describe('prepareSketch', () => {
  it('antepone Arduino.h y declara las funciones antes de la primera', () => {
    const src = `#include <Servo.h>
Servo s;
int pin = 9; // { no es un bloque

void setup() {
  s.attach(pin);
  mover(90);
}

void loop() {}

void mover(int grados) {
  s.write(grados);
}
`;
    const r = prepareSketch(src);
    expect(r.prototypes).toEqual(['void setup();', 'void loop();', 'void mover(int grados);']);
    expect(r.includes).toEqual(['Servo.h']);
    expect(r.cpp.startsWith('#include <Arduino.h>\n#line 1 "sketch.ino"\n#include <Servo.h>\n')).toBe(true);
    // Los prototipos y la primera función conservan su número de línea.
    expect(r.cpp).toContain('#line 5 "sketch.ino"\nvoid setup();\nvoid loop();\nvoid mover(int grados);\n#line 5 "sketch.ino"\nvoid setup() {');
  });

  it('no confunde estructuras, inicializadores, controles ni plantillas con funciones', () => {
    const src = `struct Punto { int x; int y; };
int tabla[] = {1, 2, 3};
template <typename T> T doble(T v) { return v * 2; }
class Led {
 public:
  void on() { if (x) { x = 0; } }
  int x;
};
unsigned long ahora(void)
{
  return millis();
}
const char *nombre(int i) { return i ? "a{" : "b}"; }
void setup() { for (int i = 0; i < 3; i++) { } }
void loop() { /* } */ }
`;
    expect(prepareSketch(src).prototypes).toEqual(['unsigned long ahora(void);', 'const char *nombre(int i);', 'void setup();', 'void loop();']);
  });

  it('omite funciones con argumentos por defecto y las de una clase definidas fuera', () => {
    const src = 'void a(int x = 1) {}\nvoid Led::on() {}\nvoid b() {}\n';
    expect(prepareSketch(src).prototypes).toEqual(['void b();']);
  });

  it('detecta las cabeceras fuera de comentarios', () => {
    expect(sketchIncludes('// #include <Nada.h>\n#include <Wire.h>\n#  include "LiquidCrystal_I2C.h"\n#include <Wire.h>\n')).toEqual(['Wire.h', 'LiquidCrystal_I2C.h']);
  });
});

describe('parseDiagnostics', () => {
  it('lee los errores del sketch y los explica', () => {
    const out = `sketch.ino: In function 'void loop()':
sketch.ino:7:3: error: expected ';' before 'delay'
   delay(100);
   ^~~~~
sketch.ino:9:11: error: 'ledd' was not declared in this scope
/work/sketch.ino.cpp:1:10: fatal error: Nada.h: No such file or directory
`;
    const d = parseDiagnostics(out);
    expect(d.map((x) => [x.line, x.column, x.severity])).toEqual([
      [7, 3, 'error'],
      [9, 11, 'error'],
      [0, 0, 'error'],
    ]);
    expect(d[0]?.hint).toMatch(/punto y coma/);
    expect(d[1]?.hint).toMatch(/«ledd»/);
    expect(d[2]?.hint).toMatch(/«Nada\.h»/);
  });

  it('lee los errores del enlazador', () => {
    const out = "/work/sketch.o: In function `loop':\n(.text.loop+0x2): undefined reference to `parpadear()'\n";
    expect(parseDiagnostics(out)).toEqual([
      { severity: 'error', line: 0, column: 0, message: "undefined reference to `parpadear()'", hint: 'Se usa «parpadear()», pero no está definida en ningún sitio.' },
    ]);
  });
});
