// Botón con resistencia pull-down: el pulsador va de 5V al pin 2 y una resistencia de
// 10 kilohmios lleva el pin 2 a GND. Suelto se lee LOW y pulsado, HIGH. El LED del pin 13
// sigue al botón y el monitor serie cuenta las pulsaciones.

const int BOTON = 2;
const int LED = 13;

int anterior = LOW;
unsigned int pulsaciones = 0;

void setup() {
  pinMode(BOTON, INPUT);  // Sin pull-up interna: la resistencia externa fija el nivel.
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int estado = digitalRead(BOTON);
  digitalWrite(LED, estado);
  if (estado == HIGH && anterior == LOW) {
    pulsaciones++;
    Serial.print("Pulsaciones: ");
    Serial.println(pulsaciones);
  }
  anterior = estado;
  delay(10);  // Antirrebote sencillo.
}
