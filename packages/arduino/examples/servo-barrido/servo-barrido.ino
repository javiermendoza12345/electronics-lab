// Barrido de un servo SG90 conectado al pin 9: 0°, 30°, 60°… hasta 180° y vuelta a empezar,
// un paso cada medio segundo. Genera el pulso a mano (de 544 µs a 2400 µs cada 20 ms), igual
// que la biblioteca Servo: con Servo.h bastaría servo.attach(9) y servo.write(angulo).
// Conexiones: SIG al pin 9, VCC a 5V y GND a GND.

const int PIN_SERVO = 9;
// volatile: el ancho se calcula antes de subir el pin (si no, el compilador puede mover las
// divisiones dentro del pulso y alargarlo).
volatile unsigned int ancho;

void pulso(int angulo) {
  ancho = 544 + (unsigned long)angulo * (2400 - 544) / 180;
  digitalWrite(PIN_SERVO, HIGH);
  delayMicroseconds(ancho);
  digitalWrite(PIN_SERVO, LOW);
}

void setup() {
  pinMode(PIN_SERVO, OUTPUT);
}

void loop() {
  int angulo = (int)((millis() / 500) % 7) * 30;
  pulso(angulo);
  delay(20);
}
