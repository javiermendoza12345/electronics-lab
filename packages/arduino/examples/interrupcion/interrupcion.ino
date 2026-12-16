// Interrupción externa: cada pulsación del pulsador del pin 2 (a GND, con la pull-up
// interna) dispara INT0 en el flanco de bajada. La rutina de interrupción solo cuenta; el
// bucle principal cambia el LED del pin 13 y avisa por el puerto serie cuando el contador
// avanza.

const int PULSADOR = 2;
const int LED = 13;

volatile unsigned int pulsaciones = 0;
volatile unsigned long ultima = 0;
unsigned int mostradas = 0;

void contar() {
  unsigned long ahora = millis();
  if (ahora - ultima > 20) {  // antirrebote: ignora flancos a menos de 20 ms
    pulsaciones++;
    ultima = ahora;
  }
}

void setup() {
  pinMode(PULSADOR, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
  attachInterrupt(digitalPinToInterrupt(PULSADOR), contar, FALLING);
}

void loop() {
  noInterrupts();
  unsigned int n = pulsaciones;
  interrupts();
  if (n != mostradas) {
    mostradas = n;
    digitalWrite(LED, n % 2 == 1 ? HIGH : LOW);
    Serial.print("pulsaciones: ");
    Serial.println(n);
  }
}
