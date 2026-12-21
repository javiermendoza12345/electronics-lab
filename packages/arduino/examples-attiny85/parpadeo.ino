// LED en el pin 1 (PB1), con su resistencia a GND. Alimenta el chip por VCC y GND.
const int LED = 1;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
}
