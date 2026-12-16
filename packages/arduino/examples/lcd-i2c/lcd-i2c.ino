// Escribe en una pantalla LCD 16x2 con adaptador I2C (PCF8574, dirección 0x27) un saludo en
// la primera línea y un contador de segundos en la segunda. Habla con el HD44780 en modo de
// 4 bits a través del PCF8574, como LiquidCrystal_I2C: con esa biblioteca bastaría
// lcd.init(), lcd.backlight() y lcd.print().
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Wire.h>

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

void setup() {
  Wire.begin();
  delay(50);
  // Secuencia de arranque en 4 bits de la hoja de datos del HD44780.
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
  cursor(0, 0);
  texto("Hola, mundo!");
}

void loop() {
  char linea[17];
  snprintf(linea, sizeof linea, "Segundos: %lu", millis() / 1000);
  cursor(0, 1);
  texto(linea);
  delay(200);
}
