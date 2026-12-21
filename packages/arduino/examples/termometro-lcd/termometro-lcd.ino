// Termómetro: mide la temperatura con un termistor NTC de 10 kilohmios (beta 3950) y la
// muestra en una pantalla LCD 16x2 I2C y en el monitor serie, dos veces por segundo.
// El NTC forma un divisor con una resistencia fija de 10 kilohmios: 5V - 10k - A0 - NTC - GND.
// La LCD se maneja como en el ejemplo «Pantalla LCD I2C» (PCF8574 en la dirección 0x27).
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Wire.h>
#include <math.h>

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

void texto(const char *s) {
  while (*s) enviar(*s++, RS);
}

void cursor(uint8_t columna, uint8_t fila) {
  comando(0x80 | (columna + (fila ? 0x40 : 0x00)));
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

const float BETA = 3950.0;
const float R_FIJA = 10000.0;
const float R25 = 10000.0;

float temperatura() {
  int lectura = analogRead(A0);
  if (lectura <= 0 || lectura >= 1023) return NAN;
  // Divisor: V(A0) = 5 V * R_ntc / (R_fija + R_ntc).
  float rNtc = R_FIJA * lectura / (1023.0 - lectura);
  // Ecuación beta: 1/T = 1/T25 + ln(R/R25)/B, con T en kelvin.
  float kelvin = 1.0 / (1.0 / 298.15 + log(rNtc / R25) / BETA);
  return kelvin - 273.15;
}

void setup() {
  Serial.begin(9600);
  iniciarLcd();
  cursor(0, 0);
  texto("Termometro NTC");
}

void loop() {
  float t = temperatura();
  char linea[17];
  // snprintf de AVR no formatea float: se separan la parte entera y la décima.
  int decimas = (int)lround(t * 10);
  snprintf(linea, sizeof linea, "T = %d.%d C    ", decimas / 10, abs(decimas % 10));
  cursor(0, 1);
  texto(linea);
  Serial.print("Temperatura (C): ");
  Serial.println(t, 1);
  delay(500);
}
