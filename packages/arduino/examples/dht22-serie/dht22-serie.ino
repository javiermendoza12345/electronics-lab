// Lee la humedad y la temperatura de un DHT22 cada dos segundos con la biblioteca DHT de
// Adafruit y las envía por el puerto serie, con un decimal y también bajo cero.
// Conexiones: DATA al pin 2, VCC a 5V y GND a GND (el módulo ya lleva la resistencia de pull-up).
#include <DHT.h>

DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float humedad = dht.readHumidity();
  float temperatura = dht.readTemperature();
  if (isnan(humedad) || isnan(temperatura)) {
    Serial.println("Error de lectura");
  } else {
    Serial.print("Humedad: ");
    Serial.print(humedad, 1);
    Serial.print(" %  Temperatura: ");
    Serial.print(temperatura, 1);
    Serial.println(" C");
  }
  // El DHT22 necesita 2 s entre lecturas; la biblioteca repite la última si se le pide antes.
  delay(2000);
}
