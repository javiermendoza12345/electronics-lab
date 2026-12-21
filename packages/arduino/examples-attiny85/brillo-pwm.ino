// Potenciómetro en A1 (PB2) y LED con PWM en el pin 0 (PB0).
const int LED = 0;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  int valor = analogRead(A1);
  analogWrite(LED, valor / 4);
  delay(10);
}
