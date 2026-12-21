// Seguidor de luz: dos LDR, una a cada lado, y un servo que gira hacia la que recibe más
// luz hasta que las dos reciben lo mismo (como un panel solar que sigue al sol).
// Conexiones: cada LDR en un divisor 5V - LDR - entrada - 10k - GND; la izquierda en A0 y
// la derecha en A2. Señal del servo al pin 9.

const int PIN_SERVO = 9;
const int ZONA_MUERTA = 15;  // Diferencia que se ignora para que el servo no tiemble.
volatile unsigned int ancho;
int angulo = 90;

void pulsoServo(int grados) {
  ancho = 544 + (unsigned long)grados * (2400 - 544) / 180;
  digitalWrite(PIN_SERVO, HIGH);
  delayMicroseconds(ancho);
  digitalWrite(PIN_SERVO, LOW);
}

void setup() {
  pinMode(PIN_SERVO, OUTPUT);
  Serial.begin(9600);
}

unsigned long ultimoInforme = 0;

void loop() {
  int izquierda = analogRead(A0);
  int derecha = analogRead(A2);
  int diferencia = izquierda - derecha;
  // Más luz a la izquierda: el ángulo sube (gira a la izquierda); a la derecha, baja.
  if (diferencia > ZONA_MUERTA && angulo < 180) angulo++;
  if (diferencia < -ZONA_MUERTA && angulo > 0) angulo--;
  pulsoServo(angulo);
  if (millis() - ultimoInforme >= 250) {
    ultimoInforme = millis();
    Serial.print("Izq: ");
    Serial.print(izquierda);
    Serial.print("  Der: ");
    Serial.print(derecha);
    Serial.print("  Angulo: ");
    Serial.println(angulo);
  }
  delay(20);
}
