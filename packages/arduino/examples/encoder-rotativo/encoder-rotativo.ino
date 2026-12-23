// Cuenta los pasos de un encoder rotativo KY-040 con una interrupción y pone la cuenta a cero
// con el pulsador del eje.
// Conexiones: CLK a 2, DT a 3, SW a 4, VCC a 5V y GND a GND.
const int CLK = 2;
const int DT = 3;
const int SW = 4;

volatile int posicion = 0;
int mostrada = 0;
bool pulsado = false;

void girar() {
  // Cuando CLK baja, DT dice hacia dónde: si sigue alto, a la derecha.
  if (digitalRead(DT) == HIGH) posicion++;
  else posicion--;
}

void setup() {
  pinMode(CLK, INPUT);
  pinMode(DT, INPUT);
  pinMode(SW, INPUT_PULLUP);
  Serial.begin(9600);
  attachInterrupt(digitalPinToInterrupt(CLK), girar, FALLING);
  Serial.println("Posicion: 0");
}

void loop() {
  bool ahora = digitalRead(SW) == LOW;
  if (ahora && !pulsado) posicion = 0;
  pulsado = ahora;

  noInterrupts();
  int leida = posicion;
  interrupts();
  if (leida != mostrada) {
    mostrada = leida;
    Serial.print("Posicion: ");
    Serial.println(leida);
  }
  delay(5);
}
