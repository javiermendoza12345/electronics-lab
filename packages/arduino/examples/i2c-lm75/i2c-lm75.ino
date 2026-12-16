// Lee un sensor de temperatura LM75 por I2C y muestra la temperatura por el puerto serie.
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Wire.h>

const uint8_t LM75_ADDR = 0x48;  // A0, A1 y A2 del sensor a GND

void setup() {
  Serial.begin(9600);
  Wire.begin();
}

void loop() {
  // Apunta al registro de temperatura (0x00).
  Wire.beginTransmission(LM75_ADDR);
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) {
    Serial.println("Sin respuesta del sensor");
    delay(500);
    return;
  }
  // Dos bytes: entero con signo de 9 bits alineado a la izquierda, en pasos de 0,5 C.
  Wire.requestFrom(LM75_ADDR, (uint8_t)2);
  int16_t alto = Wire.read();
  int16_t bajo = Wire.read();
  int16_t crudo = (int16_t)((alto << 8) | bajo);
  float grados = (crudo >> 7) * 0.5;
  Serial.print("Temperatura: ");
  Serial.print(grados, 1);
  Serial.println(" C");
  delay(500);
}
