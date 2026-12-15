// Pulsador y LED: el LED del pin 13 se enciende mientras el pulsador del pin 2 está
// pulsado. El pulsador va del pin 2 a GND y usa la resistencia pull-up interna, así que
// pulsado se lee LOW.

const int PULSADOR = 2;
const int LED = 13;

void setup() {
  pinMode(PULSADOR, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

int anterior = HIGH;

void loop() {
  int estado = digitalRead(PULSADOR);
  digitalWrite(LED, estado == LOW ? HIGH : LOW);
  if (estado != anterior) {
    Serial.println(estado == LOW ? "pulsado" : "suelto");
    anterior = estado;
  }
  delay(10);
}
