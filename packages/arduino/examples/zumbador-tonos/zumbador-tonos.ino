// Toca la escala Do-Re-Mi-Fa-Sol-La-Si-Do en un zumbador del pin 8 con tone(), una nota
// cada 400 ms, y la repite tras un silencio. El monitor serie muestra cada nota.
// Conexiones: zumbador entre el pin 8 y GND.

const int ZUMBADOR = 8;
const unsigned int FRECUENCIAS[] = {262, 294, 330, 349, 392, 440, 494, 523};
const char *const NOTAS[] = {"Do", "Re", "Mi", "Fa", "Sol", "La", "Si", "Do agudo"};

void setup() {
  Serial.begin(9600);
}

void loop() {
  for (int i = 0; i < 8; i++) {
    Serial.print(NOTAS[i]);
    Serial.print(": ");
    Serial.print(FRECUENCIAS[i]);
    Serial.println(" Hz");
    tone(ZUMBADOR, FRECUENCIAS[i]);
    delay(350);
    noTone(ZUMBADOR);
    delay(50);
  }
  delay(1000);
}
