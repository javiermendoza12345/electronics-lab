// Dibuja en una pantalla OLED de 128x64 (SSD1306, dirección 0x3C) un marco, los segundos en
// grande y una barra que se llena cada 10 segundos, con las bibliotecas de Adafruit.
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 pantalla(128, 64, &Wire, -1);

void setup() {
  Serial.begin(9600);
  // La imagen ocupa 1 KB de los 2 KB de RAM del Arduino: si no cabe, begin() devuelve false.
  if (!pantalla.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("Sin memoria para la pantalla");
    while (true) {}
  }
  pantalla.setTextColor(SSD1306_WHITE);
}

void loop() {
  unsigned long ms = millis();
  pantalla.clearDisplay();
  pantalla.drawRoundRect(0, 0, 128, 64, 6, SSD1306_WHITE);
  pantalla.setTextSize(1);
  pantalla.setCursor(10, 8);
  pantalla.print("Electronics Lab");
  pantalla.setTextSize(3);
  pantalla.setCursor(10, 22);
  pantalla.print(ms / 1000);
  pantalla.print(" s");
  pantalla.fillRect(10, 52, (ms % 10000) * 108 / 10000, 5, SSD1306_WHITE);
  // Todo lo anterior se dibuja en la RAM: aparece en la pantalla con display().
  pantalla.display();
  delay(50);
}
