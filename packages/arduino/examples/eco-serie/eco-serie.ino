// Eco serie: a 9600 baudios, devuelve cada línea recibida en mayúsculas.

void setup() {
  Serial.begin(9600);
  Serial.println("Listo");
}

void loop() {
  if (Serial.available() > 0) {
    char c = Serial.read();
    if (c >= 'a' && c <= 'z') c = c - 'a' + 'A';
    Serial.write(c);
  }
}
