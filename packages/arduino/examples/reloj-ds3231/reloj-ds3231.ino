// Muestra cada segundo la fecha, la hora y la temperatura de un reloj DS3231. Si perdió la
// hora (pila nueva o agotada), lo pone en hora.
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Wire.h>
#include <RTClib.h>

RTC_DS3231 reloj;
int anterior = -1;

void dosCifras(int n) {
  if (n < 10) Serial.print('0');
  Serial.print(n);
}

void setup() {
  Serial.begin(9600);
  if (!reloj.begin()) {
    Serial.println("No se encuentra el DS3231");
    while (true) {}
  }
  if (reloj.lostPower()) {
    Serial.println("Reloj sin hora: se pone en hora");
    reloj.adjust(DateTime(2026, 1, 1, 12, 0, 0));
  }
}

void loop() {
  DateTime t = reloj.now();
  if (t.second() != anterior) {
    anterior = t.second();
    dosCifras(t.day());
    Serial.print('/');
    dosCifras(t.month());
    Serial.print('/');
    Serial.print(t.year());
    Serial.print(' ');
    dosCifras(t.hour());
    Serial.print(':');
    dosCifras(t.minute());
    Serial.print(':');
    dosCifras(t.second());
    Serial.print("  ");
    Serial.print(reloj.getTemperature(), 2);
    Serial.println(" C");
  }
  delay(20);
}
