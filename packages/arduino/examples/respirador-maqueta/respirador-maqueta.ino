// MAQUETA DIDÁCTICA DE UN RESPIRADOR. NO ES UN EQUIPO MÉDICO: NO SE PUEDE USAR CON PERSONAS
// NI CON ANIMALES. Sirve para aprender cómo se controla la presión y cómo funcionan las alarmas.
//
// Cada respiración tiene dos fases: en la inspiración el aire entra hasta la presión de
// consigna (PIP) y en la espiración sale solo hasta una presión mínima (PEEP). Un servo mueve
// el brazo que aprieta la bolsa. El pulmón es un circuito RC: la tensión del condensador es la
// presión (0 a 5 V = 0 a 50 cmH2O); la resistencia, la vía aérea; y la capacidad, la elasticidad.
//
// Conexiones: presión en A0, frecuencia en A1, presión de consigna en A2, LCD en A4 y A5,
// aire (PWM) en 5, servo en 9, zumbador en 8, LED verde en 7, LED rojo en 4 y el pulsador que
// silencia la alarma entre 2 y GND.
#include <Wire.h>

const int PIN_PRESION = A0;
const int PIN_FRECUENCIA = A1;
const int PIN_CONSIGNA = A2;
const int PIN_SILENCIO = 2;
const int PIN_ROJO = 4;
const int PIN_AIRE = 5;
const int PIN_VERDE = 7;
const int PIN_ZUMBADOR = 8;
const int PIN_SERVO = 9;

const float FONDO = 50.0;             // cmH2O con 5 V en A0.
const float PEEP = 5.0;               // Presión que queda al final de la espiración.
const float PRESION_MAXIMA = 40.0;    // Por encima se corta el aire al instante.
const float KP = 10.0;                // PWM por cada cmH2O de error.
const unsigned long SILENCIO_MS = 20000;

enum Alarma { NINGUNA, PRESION_BAJA, PRESION_ALTA };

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

// ───────────── Servo ─────────────

// El Timer1 genera el pulso del servo en el pin 9 (cada 20 ms), igual que la biblioteca Servo.
void iniciarServo() {
  pinMode(PIN_SERVO, OUTPUT);
  TCCR1A = _BV(COM1A1) | _BV(WGM11);
  TCCR1B = _BV(WGM13) | _BV(WGM12) | _BV(CS11);  // PWM rápido, un tic cada 0,5 us.
  ICR1 = 39999;                                  // 20 ms.
}

void moverServo(int angulo) {
  OCR1A = 1088 + (unsigned long)angulo * 3712 / 180;  // 544 us = 0 grados, 2400 us = 180.
}

// ───────────── Respiración ─────────────

const int BRAZO_SUELTO = 10;
const int BRAZO_APRETADO = 90;

Alarma alarma = NINGUNA;
bool inspirando = true;
bool cortado = false;        // El aire se cortó por presión alta en este ciclo.
unsigned long inicioCiclo = 0;
unsigned long silencioDesde = 0;
bool silenciada = false;
float maxima = 0;            // Mayor presión del ciclo: la PIP medida.
int ciclo = 0;
int frecuencia = 15;
int consigna = 20;
int brazo = BRAZO_SUELTO;

float leerPresion() {
  return analogRead(PIN_PRESION) * FONDO / 1023.0;
}

// Posición de un mando, de 10 a 30 y redondeada (map() cortaría los decimales).
int leerMando(int pin) {
  return 10 + (analogRead(pin) * 20L + 511) / 1023;
}

void leerMandos() {
  frecuencia = leerMando(PIN_FRECUENCIA);  // Respiraciones por minuto.
  consigna = leerMando(PIN_CONSIGNA);      // cmH2O.
}

void cambiarAlarma(Alarma nueva) {
  if (nueva == alarma) return;
  alarma = nueva;
  silenciada = false;  // Una alarma nueva suena siempre.
  if (alarma == PRESION_BAJA) Serial.println(F("ALARMA: PRESION BAJA"));
  else if (alarma == PRESION_ALTA) Serial.println(F("ALARMA: PRESION ALTA"));
  else Serial.println(F("Alarma resuelta"));
}

void avisar() {
  if (alarma != NINGUNA && digitalRead(PIN_SILENCIO) == LOW) {
    silenciada = true;
    silencioDesde = millis();
  }
  // El silencio caduca: si el problema sigue, la alarma vuelve a sonar.
  if (silenciada && millis() - silencioDesde >= SILENCIO_MS) silenciada = false;
  bool tono = (millis() / 250) % 2 == 0;
  digitalWrite(PIN_ZUMBADOR, alarma != NINGUNA && !silenciada && tono ? HIGH : LOW);
  digitalWrite(PIN_ROJO, alarma != NINGUNA ? HIGH : LOW);
  digitalWrite(PIN_VERDE, alarma == NINGUNA && inspirando ? HIGH : LOW);
}

// Potencia del aire: la que mantiene la presión pedida más una corrección por el error.
void soplar(float pedida, float presion) {
  float potencia = pedida * 255.0 / FONDO + KP * (pedida - presion);
  analogWrite(PIN_AIRE, (int)constrain(potencia, 0, 255));
}

void nuevoCiclo(float presion) {
  if (ciclo > 0) {
    Serial.print(F("Ciclo "));
    Serial.print(ciclo);
    Serial.print(F(": PIP "));
    Serial.print(maxima, 1);
    Serial.print(F(" y PEEP "));
    Serial.println(presion, 1);
  }
  ciclo++;
  maxima = 0;
  cortado = false;
  inspirando = true;
  inicioCiclo = millis();
  leerMandos();
}

void terminarInspiracion(float presion) {
  inspirando = false;
  if (cortado) return;
  // Si el aire no llega a hacer presión, se escapa: manguera suelta o rota.
  cambiarAlarma(presion < consigna * 0.6 ? PRESION_BAJA : NINGUNA);
}

void mostrar(float presion) {
  char texto[17];
  if (alarma == PRESION_BAJA) linea(0, "ALARMA: FUGA");
  else if (alarma == PRESION_ALTA) linea(0, "ALARMA: P. ALTA");
  else {
    snprintf(texto, sizeof texto, "%d/min  PIP %d", frecuencia, consigna);
    linea(0, texto);
  }
  snprintf(texto, sizeof texto, "%s P=%d cmH2O", inspirando ? "IN" : "EX", (int)(presion + 0.5));
  linea(1, texto);
}

void setup() {
  pinMode(PIN_SILENCIO, INPUT_PULLUP);
  pinMode(PIN_ROJO, OUTPUT);
  pinMode(PIN_AIRE, OUTPUT);
  pinMode(PIN_VERDE, OUTPUT);
  pinMode(PIN_ZUMBADOR, OUTPUT);
  Serial.begin(9600);
  iniciarServo();
  moverServo(BRAZO_SUELTO);
  iniciarLcd();
  linea(0, "SOLO MAQUETA");
  linea(1, "NO USO MEDICO");
  Serial.println(F("MAQUETA DIDACTICA: NO USAR CON PERSONAS"));
  delay(1500);
  nuevoCiclo(0);
}

unsigned long ultimaPantalla = 0;

void loop() {
  float presion = leerPresion();
  unsigned long periodo = 60000UL / frecuencia;
  unsigned long transcurrido = millis() - inicioCiclo;
  if (presion > maxima) maxima = presion;

  // La protección va primero y no depende de la fase.
  if (presion > PRESION_MAXIMA) {
    cortado = true;
    inspirando = false;
    cambiarAlarma(PRESION_ALTA);
  }
  // Un tercio del tiempo para inspirar y dos tercios para espirar (relación 1:2).
  if (inspirando && transcurrido >= periodo / 3) terminarInspiracion(presion);
  if (transcurrido >= periodo) nuevoCiclo(presion);

  if (cortado) analogWrite(PIN_AIRE, 0);
  else soplar(inspirando ? consigna : PEEP, presion);

  // El brazo se mueve poco a poco, 3 grados cada vez, como un servo real.
  int destino = inspirando ? BRAZO_APRETADO : BRAZO_SUELTO;
  brazo += constrain(destino - brazo, -3, 3);
  moverServo(brazo);
  avisar();

  if (millis() - ultimaPantalla >= 250) {
    ultimaPantalla = millis();
    mostrar(presion);
    Serial.print(F("Presion (cmH2O): "));
    Serial.println(presion, 1);
  }
  delay(15);
}
