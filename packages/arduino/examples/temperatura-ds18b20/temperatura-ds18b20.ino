// Lee todos los termómetros DS18B20 conectados a un mismo pin.
// Conexiones: DATA de todos a 2, VCC a 5V y GND a GND, y una resistencia de 4,7 kohmios entre
// DATA y 5V: sin ella la línea nunca sube y no se encuentra ningún sensor.
#include <OneWire.h>
#include <DallasTemperature.h>

OneWire bus(2);
DallasTemperature sensores(&bus);

void setup() {
  Serial.begin(9600);
  sensores.begin();
  Serial.print("Sensores encontrados: ");
  Serial.println(sensores.getDeviceCount());
}

void loop() {
  sensores.requestTemperatures();  // Espera a que terminen de medir: 750 ms a 12 bits.
  for (int i = 0; i < sensores.getDeviceCount(); i++) {
    Serial.print("Sensor ");
    Serial.print(i + 1);
    Serial.print(": ");
    Serial.print(sensores.getTempCByIndex(i), 2);
    Serial.println(" C");
  }
  delay(250);
}
