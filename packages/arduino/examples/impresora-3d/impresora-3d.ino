// Impresora 3D: un firmware mínimo que entiende G-code, como Marlin pero muy resumido. Mueve
// los ejes X, Y y Z y el extrusor, calienta la boquilla y la cama e imprime un cuadrado de
// 20 mm con una diagonal, en 3 capas. Al terminar acepta órdenes por el monitor serie:
// por ejemplo, G1 X10 Y5 F1800, M104 S200 o M114.
//
// Pines (los de la placa CNC Shield): STEP de X, Y, Z y E en 2, 3, 4 y 12; DIR en 5, 6, 7 y
// 13; EN de los cuatro drivers en 8; finales de carrera en 9, 10 y 11 (a GND). Boquilla:
// sensor en A0 y calefactor en A2. Cama: termistor en A1 y calefactor en A3. LCD en A4 y A5.
//
// La boquilla es un circuito RC que se calienta al cargarse: 0 a 5 V en A0 = 25 a 300 °C.
// En una impresora de verdad ahí va un termistor, como el de la cama.
#include <Wire.h>
#include <math.h>

enum Eje { X, Y, Z, E, EJES };

const uint8_t PIN_STEP[EJES] = {2, 3, 4, 12};
const uint8_t PIN_DIR[EJES] = {5, 6, 7, 13};
const uint8_t PIN_FIN[3] = {9, 10, 11};
const uint8_t PIN_EN = 8;
// Pasos por milímetro a paso completo (200 pasos por vuelta): correa GT2 con polea de 20
// dientes en X e Y (40 mm por vuelta), husillo de 8 mm en Z y rueda dentada en el extrusor.
const float PASOS_MM[EJES] = {5, 5, 25, 6};
const int PASOS_ORIGEN = 200;  // Recorrido máximo al buscar el final de carrera.

// Las estructuras van antes de la primera función: el IDE escribe ahí los prototipos.
struct Calefactor {
  uint8_t sensor;
  uint8_t salida;
  int objetivo;             // °C; 0 = apagado.
  float temperatura;
  float referencia;         // Temperatura al empezar a vigilar.
  unsigned long vigilancia; // Desde cuándo se espera que suba.
};

// ───────────── Pantalla ─────────────

const uint8_t LCD_ADDR = 0x27;
// Bits del PCF8574: P0 = RS, P1 = RW, P2 = EN, P3 = luz de fondo, P4–P7 = D4–D7.
const uint8_t RS = 0x01;
const uint8_t EN = 0x04;
const uint8_t LUZ = 0x08;

void escribirPuerto(uint8_t valor) {
  Wire.beginTransmission(LCD_ADDR);
  Wire.write(valor | LUZ);
  Wire.endTransmission();
}

void nibble(uint8_t valor) {
  escribirPuerto(valor | EN);
  delayMicroseconds(1);
  escribirPuerto(valor & ~EN);
  delayMicroseconds(50);
}

void enviar(uint8_t dato, uint8_t modo) {
  nibble((dato & 0xF0) | modo);
  nibble(((dato << 4) & 0xF0) | modo);
}

void comando(uint8_t c) {
  enviar(c, 0);
  if (c <= 0x03) delay(2);  // Borrar y volver al inicio son lentos.
}

// Escribe una línea completa: rellena con espacios para borrar el texto anterior.
void linea(uint8_t fila, const char *s) {
  comando(0x80 | (fila ? 0x40 : 0x00));
  for (uint8_t i = 0; i < 16; i++) enviar(*s ? *s++ : ' ', RS);
}

// Secuencia de arranque en 4 bits de la hoja de datos del HD44780.
void iniciarLcd() {
  Wire.begin();
  delay(50);
  nibble(0x30);
  delay(5);
  nibble(0x30);
  delayMicroseconds(150);
  nibble(0x30);
  nibble(0x20);
  comando(0x28);  // 4 bits, 2 líneas, 5x8.
  comando(0x0C);  // Pantalla encendida, sin cursor.
  comando(0x01);  // Borrar.
  comando(0x06);  // Avanzar a la derecha.
}

// ───────────── Temperaturas ─────────────

Calefactor boquilla = {A0, A2, 0, 25, 25, 0};
Calefactor cama = {A1, A3, 0, 25, 25, 0};
bool parada = false;

const float R_FIJA = 4700.0;     // Resistencia entre el termistor y 5 V.
const float R25 = 100000.0;      // Termistor de 100 kilohmios a 25 °C, el habitual.
const float BETA = 3950.0;
const float MARGEN = 1.0;        // Histéresis del control todo/nada, °C.
const unsigned long VIGILANCIA_MS = 10000;  // Un calefactor real tarda más: Marlin espera más tiempo.

float leerBoquilla() {
  return 25.0 + analogRead(A0) * 275.0 / 1023.0;
}

float leerCama() {
  float lectura = constrain(analogRead(A1), 1, 1022);
  float r = R_FIJA * lectura / (1023.0 - lectura);
  return 1.0 / (1.0 / 298.15 + log(r / R25) / BETA) - 273.15;
}

// Parada de emergencia: calefactores y motores apagados hasta reiniciar la placa.
void detener(const __FlashStringHelper *motivo) {
  parada = true;
  digitalWrite(boquilla.salida, LOW);
  digitalWrite(cama.salida, LOW);
  digitalWrite(PIN_EN, HIGH);
  Serial.print(F("Error: "));
  Serial.println(motivo);
  linea(0, "PARADA");
  linea(1, "FALLO DE CALOR");
}

void controlar(Calefactor &c, float t, const __FlashStringHelper *fallo) {
  c.temperatura = t;
  if (t < c.objetivo - MARGEN) digitalWrite(c.salida, HIGH);
  if (t >= c.objetivo) digitalWrite(c.salida, LOW);
  // Protección térmica: si calienta y la temperatura no sube, el sensor se ha soltado o el
  // calefactor está roto. Seguir calentando podría provocar un incendio.
  if (t >= c.objetivo - 4 || t > c.referencia + 2) {
    c.referencia = t;
    c.vigilancia = millis();
  } else if (millis() - c.vigilancia > VIGILANCIA_MS) {
    detener(fallo);
  }
}

unsigned long ultimoControl = 0;

void controlarCalor() {
  if (parada || millis() - ultimoControl < 100) return;
  ultimoControl = millis();
  controlar(boquilla, leerBoquilla(), F("la boquilla no calienta"));
  if (!parada) controlar(cama, leerCama(), F("la cama no calienta"));
}

void fijar(Calefactor &c, int grados) {
  if (grados == c.objetivo) return;  // Repetir la orden no reinicia la vigilancia.
  c.objetivo = grados;
  c.referencia = c.temperatura;
  c.vigilancia = millis();
}

void mostrar() {
  char texto[17];
  snprintf(texto, sizeof texto, "Boq %d/%d", (int)boquilla.temperatura, boquilla.objetivo);
  linea(0, texto);
  snprintf(texto, sizeof texto, "Cama %d/%d", (int)cama.temperatura, cama.objetivo);
  linea(1, texto);
}

void esperar(Calefactor &c, const __FlashStringHelper *nombre) {
  unsigned long informe = millis() - 500;
  while (!parada && c.temperatura < c.objetivo - 2) {
    controlarCalor();
    if (!parada && millis() - informe >= 500) {
      informe = millis();
      Serial.print(nombre);
      Serial.println(c.temperatura, 1);
      mostrar();
    }
  }
}

// ───────────── Movimiento ─────────────

long pasos[EJES] = {0, 0, 0, 0};      // Posición de cada motor, en pasos.
float destino[EJES] = {0, 0, 0, 0};   // Última posición pedida, en mm.
float avance = 1800;                  // mm/min (parámetro F).

void paso(uint8_t eje) {
  digitalWrite(PIN_STEP[eje], HIGH);
  delayMicroseconds(5);
  digitalWrite(PIN_STEP[eje], LOW);
}

// Línea recta con los cuatro ejes a la vez (algoritmo de Bresenham): el eje que más pasos
// da marca el ritmo y los demás reparten los suyos para llegar todos juntos.
void moverA(const float mm[EJES]) {
  long delta[EJES];
  long resto[EJES];
  long mayor = 0;
  float distancia = 0;
  for (uint8_t i = 0; i < EJES; i++) {
    long meta = lround(mm[i] * PASOS_MM[i]);
    long d = meta - pasos[i];
    digitalWrite(PIN_DIR[i], d >= 0 ? HIGH : LOW);
    delta[i] = labs(d);
    if (delta[i] > mayor) mayor = delta[i];
    if (i != E) distancia += sq(d / PASOS_MM[i]);
    pasos[i] = meta;
  }
  if (mayor == 0) return;
  distancia = sqrt(distancia);
  if (distancia == 0) distancia = delta[E] / PASOS_MM[E];
  // Tiempo total = distancia / velocidad, repartido entre los pasos del eje mayor.
  unsigned long espera = distancia * 60000000.0 / avance / mayor;
  if (espera < 2000) espera = 2000;  // Más deprisa, un motor real perdería pasos.
  for (uint8_t i = 0; i < EJES; i++) resto[i] = mayor / 2;
  unsigned long siguiente = micros();
  digitalWrite(PIN_EN, LOW);
  for (long n = 0; n < mayor && !parada; n++) {
    for (uint8_t i = 0; i < EJES; i++) {
      resto[i] -= delta[i];
      if (resto[i] < 0) {
        resto[i] += mayor;
        paso(i);
      }
    }
    controlarCalor();
    siguiente += espera;
    while ((long)(micros() - siguiente) < 0) {}
  }
}

// G28: cada eje retrocede hasta tocar su final de carrera; ahí está el cero.
void buscarOrigen() {
  digitalWrite(PIN_EN, LOW);
  for (uint8_t i = X; i <= Z && !parada; i++) {
    digitalWrite(PIN_DIR[i], LOW);
    int n = 0;
    while (digitalRead(PIN_FIN[i]) == HIGH && n < PASOS_ORIGEN && !parada) {
      paso(i);
      n++;
      controlarCalor();
      delay(4);
    }
    pasos[i] = 0;
    destino[i] = 0;
    Serial.print(F("Origen de "));
    Serial.print("XYZ"[i]);
    // Una impresora de verdad se pararía con un error si no encuentra el final de carrera.
    Serial.println(n < PASOS_ORIGEN ? F(": final de carrera") : F(": sin final de carrera"));
  }
}

// ───────────── G-code ─────────────

// Valor que sigue a una letra («X20.5» → 20.5), o el valor por defecto si no aparece.
float valor(const char *orden, char letra, float defecto) {
  const char *p = strchr(orden, letra);
  return p ? atof(p + 1) : defecto;
}

void ejecutar(const char *orden) {
  if (parada || !*orden) return;
  if (orden[0] == ';') {  // Comentario: nombre de la capa.
    Serial.println(orden + 1);
    mostrar();
    linea(1, orden + 1);
    return;
  }
  int n = atoi(orden + 1);
  int s = (int)valor(orden, 'S', 0);
  if (orden[0] == 'G' && (n == 0 || n == 1)) {
    avance = max(valor(orden, 'F', avance), 60.0);
    float filamento = valor(orden, 'E', 0);  // Relativo: milímetros que empuja esta línea.
    if (filamento > 0 && boquilla.temperatura < 170) {
      Serial.println(F("Extrusion en frio impedida"));
      filamento = 0;
    }
    destino[X] = constrain(valor(orden, 'X', destino[X]), 0, 200);
    destino[Y] = constrain(valor(orden, 'Y', destino[Y]), 0, 200);
    destino[Z] = constrain(valor(orden, 'Z', destino[Z]), 0, 180);
    destino[E] += filamento;
    moverA(destino);
  } else if (orden[0] == 'G' && n == 28) {
    buscarOrigen();
  } else if (orden[0] == 'M' && (n == 104 || n == 109)) {
    fijar(boquilla, constrain(s, 0, 250));
    if (n == 109) esperar(boquilla, F("Boquilla (C): "));
  } else if (orden[0] == 'M' && (n == 140 || n == 190)) {
    fijar(cama, constrain(s, 0, 100));
    if (n == 190) esperar(cama, F("Cama (C): "));
  } else if (orden[0] == 'M' && n == 84) {
    digitalWrite(PIN_EN, HIGH);  // Suelta los motores.
  } else if (orden[0] == 'M' && n == 114) {
    for (uint8_t i = 0; i < EJES; i++) {
      Serial.print("XYZE"[i]);
      Serial.print(':');
      Serial.print(pasos[i] / PASOS_MM[i], 2);
      Serial.print(' ');
    }
    Serial.println();
  } else {
    Serial.print(F("Orden desconocida: "));
    Serial.println(orden);
    return;
  }
  if (!parada) Serial.println(F("ok"));
}

// La pieza: lo que un laminador (Cura, PrusaSlicer) genera a partir del modelo 3D.
// E: 20 mm de línea de 0,4 x 0,2 mm gastan 0,67 mm de filamento de 1,75 mm.
const char PIEZA[] PROGMEM =
    "M140 S60\nM104 S200\nG28\nM190 S60\nM109 S200\n"
    ";Capa 1 de 3\nG1 Z0.2 F300\n"
    "G1 X20 Y0 E0.67 F1800\nG1 X20 Y20 E0.67\nG1 X0 Y20 E0.67\nG1 X0 Y0 E0.67\nG1 X20 Y20 E0.94\n"
    ";Capa 2 de 3\nG1 Z0.4 F300\n"
    "G1 X0 Y20 E0.67 F1800\nG1 X0 Y0 E0.67\nG1 X20 Y0 E0.67\nG1 X20 Y20 E0.67\nG1 X0 Y0 E0.94\n"
    ";Capa 3 de 3\nG1 Z0.6 F300\n"
    "G1 X20 Y0 E0.67 F1800\nG1 X20 Y20 E0.67\nG1 X0 Y20 E0.67\nG1 X0 Y0 E0.67\nG1 X20 Y20 E0.94\n"
    ";Pieza terminada\nM104 S0\nM140 S0\nG1 Z10 F600\nM114\nM84\n";

char orden[48];
uint8_t largo = 0;

// Junta los caracteres de una línea y la ejecuta al llegar el final.
void recibir(char c) {
  if (c != '\n' && c != '\r') {
    if (largo < sizeof orden - 1) orden[largo++] = c;
    return;
  }
  orden[largo] = '\0';
  largo = 0;
  ejecutar(orden);
}

void setup() {
  // EN en alto antes de nada: los motores arrancan sueltos.
  digitalWrite(PIN_EN, HIGH);
  pinMode(PIN_EN, OUTPUT);
  for (uint8_t i = 0; i < EJES; i++) {
    pinMode(PIN_STEP[i], OUTPUT);
    pinMode(PIN_DIR[i], OUTPUT);
  }
  for (uint8_t i = 0; i < 3; i++) pinMode(PIN_FIN[i], INPUT_PULLUP);
  pinMode(boquilla.salida, OUTPUT);
  pinMode(cama.salida, OUTPUT);
  Serial.begin(9600);
  iniciarLcd();
  linea(0, "Impresora 3D");
  boquilla.temperatura = leerBoquilla();
  cama.temperatura = leerCama();
  for (const char *p = PIEZA; pgm_read_byte(p); p++) recibir(pgm_read_byte(p));
}

unsigned long ultimaPantalla = 0;

void loop() {
  controlarCalor();
  while (Serial.available()) recibir(Serial.read());
  if (!parada && millis() - ultimaPantalla >= 1000) {
    ultimaPantalla = millis();
    mostrar();
  }
}
