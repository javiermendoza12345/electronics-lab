// Juego de reflejos para dos jugadores. Tras una espera de 2 a 3 s se enciende el LED
// central (pin 13): gana quien antes pulse su botón. Si alguien pulsa antes de tiempo,
// pierde por salida falsa. El LED del ganador (pin 11 o 12) se queda encendido 2 s.
// Conexiones: botones de los pines 2 (jugador 1) y 3 (jugador 2) a GND, con pull-up
// interna; LED con su resistencia de 220 ohmios a GND.

const int BOTON1 = 2;
const int BOTON2 = 3;
const int LED1 = 11;
const int LED2 = 12;
const int LED_YA = 13;

void ganador(int jugador, const char *motivo) {
  digitalWrite(LED_YA, LOW);
  digitalWrite(jugador == 1 ? LED1 : LED2, HIGH);
  Serial.print("Gana el jugador ");
  Serial.print(jugador);
  Serial.println(motivo);
  delay(2000);
  digitalWrite(LED1, LOW);
  digitalWrite(LED2, LOW);
  // Espera a que los dos botones estén sueltos antes de la siguiente ronda.
  while (digitalRead(BOTON1) == LOW || digitalRead(BOTON2) == LOW) delay(10);
}

void setup() {
  pinMode(BOTON1, INPUT_PULLUP);
  pinMode(BOTON2, INPUT_PULLUP);
  pinMode(LED1, OUTPUT);
  pinMode(LED2, OUTPUT);
  pinMode(LED_YA, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.println("Preparados...");
  unsigned long salida = millis() + random(2000, 3000);
  while (millis() < salida) {
    if (digitalRead(BOTON1) == LOW) return ganador(2, " (salida falsa del 1)");
    if (digitalRead(BOTON2) == LOW) return ganador(1, " (salida falsa del 2)");
  }
  digitalWrite(LED_YA, HIGH);
  unsigned long inicio = millis();
  Serial.println("YA!");
  while (true) {
    bool j1 = digitalRead(BOTON1) == LOW;
    bool j2 = digitalRead(BOTON2) == LOW;
    if (j1 || j2) {
      Serial.print("Tiempo de reaccion: ");
      Serial.print(millis() - inicio);
      Serial.println(" ms");
      return ganador(j1 ? 1 : 2, "");
    }
  }
}
