// Monitor serie: lee el potenciómetro de A0 cuatro veces por segundo y envía el valor del
// conversor (0 a 1023) y la tensión equivalente en milivoltios.
// Conexiones: extremos del potenciómetro a 5V y GND, cursor a A0.

void setup() {
  Serial.begin(9600);
}

void loop() {
  int lectura = analogRead(A0);
  // 1023 equivale a 5000 mV; se calcula con enteros largos para no desbordar.
  long milivoltios = (long)lectura * 5000 / 1023;
  Serial.print("A0 = ");
  Serial.print(lectura);
  Serial.print("  ->  mV: ");
  Serial.println(milivoltios);
  delay(250);
}
