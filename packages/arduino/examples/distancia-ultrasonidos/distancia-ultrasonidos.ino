// Mide la distancia con un HC-SR04 y la envía por el puerto serie cinco veces por segundo.
// Conexiones: TRIG al pin 9, ECHO al pin 10, VCC a 5V y GND a GND.

const int PIN_TRIG = 9;
const int PIN_ECHO = 10;

void setup() {
  Serial.begin(9600);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
}

void loop() {
  // Pulso de disparo de 10 µs.
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  // El eco dura 58 µs por centímetro (ida y vuelta del sonido).
  unsigned long eco = pulseIn(PIN_ECHO, HIGH, 30000UL);
  if (eco == 0) {
    Serial.println("Sin eco");
  } else {
    Serial.print("Distancia: ");
    Serial.print((eco + 29) / 58);
    Serial.println(" cm");
  }
  delay(200);
}
