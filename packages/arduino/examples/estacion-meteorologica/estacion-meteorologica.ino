// Estación meteorológica: temperatura y humedad (DHT11 en el pin 2) y luz ambiente (LDR en
// un divisor 5V - LDR - A0 - 10k - GND). Lo muestra en una LCD 16x2 I2C y lo envía por
// serie cada 2 s. Avisa en la pantalla si hace calor (30 °C o más) o si es de noche.
// Conexiones de la LCD: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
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

const int PIN_DHT = 2;

uint16_t esperar(uint8_t nivel) {
  uint16_t vueltas = 0;
  while (digitalRead(PIN_DHT) == nivel) {
    if (++vueltas >= 2000) return 0;
  }
  return vueltas;
}

bool leerDht(uint8_t datos[5]) {
  pinMode(PIN_DHT, OUTPUT);
  digitalWrite(PIN_DHT, LOW);
  delay(18);
  noInterrupts();
  pinMode(PIN_DHT, INPUT_PULLUP);
  delayMicroseconds(40);
  if (esperar(LOW) == 0 || esperar(HIGH) == 0) {
    interrupts();
    return false;
  }
  uint16_t bajo[40];
  uint16_t alto[40];
  for (int i = 0; i < 40; i++) {
    bajo[i] = esperar(LOW);
    alto[i] = esperar(HIGH);
  }
  interrupts();
  for (int i = 0; i < 5; i++) datos[i] = 0;
  for (int i = 0; i < 40; i++) {
    if (bajo[i] == 0 || alto[i] == 0) return false;
    datos[i / 8] = (datos[i / 8] << 1) | (alto[i] > bajo[i] ? 1 : 0);
  }
  return datos[4] == (uint8_t)(datos[0] + datos[1] + datos[2] + datos[3]);
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_DHT, INPUT_PULLUP);
  iniciarLcd();
  cursor(0, 0);
  texto("Estacion meteo");
}

void loop() {
  uint8_t datos[5];
  int luz = (long)analogRead(A0) * 100 / 1023;
  char linea[17];
  if (leerDht(datos)) {
    int humedad = datos[0];
    int t = datos[2];
    snprintf(linea, sizeof linea, "T:%2dC  H:%2d%%   ", t, humedad);
    cursor(0, 0);
    texto(linea);
    const char *aviso = t >= 30 ? "CALOR" : (luz < 20 ? "NOCHE" : "     ");
    snprintf(linea, sizeof linea, "Luz:%3d%%  %s", luz, aviso);
    cursor(0, 1);
    texto(linea);
    Serial.print("Temperatura: ");
    Serial.print(t);
    Serial.print(" C  Humedad: ");
    Serial.print(humedad);
    Serial.print(" %  Luz (%): ");
    Serial.println(luz);
  } else {
    Serial.println("Error del DHT11");
  }
  delay(2000);
}
