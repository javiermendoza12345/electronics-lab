// Dado electrónico: al pulsar el botón del pin 9 los 7 LED (pines 2 a 8) muestran una
// animación y se quedan con un número del 1 al 6, dibujado como en un dado de verdad.
// Conexiones: cada LED con su resistencia de 220 ohmios a GND; el pulsador, del pin 9 a GND
// (usa la pull-up interna, así que pulsado se lee LOW).
//
// Posición de los LED:   2 . 3
//                        4 5 6
//                        7 . 8

const int BOTON = 9;
// Qué LED se encienden para cada cara (bit 0 = pin 2 … bit 6 = pin 8).
const uint8_t CARAS[7] = {
  0,
  0b0001000,  // 1: centro
  0b1000001,  // 2: diagonal
  0b1001001,  // 3: diagonal y centro
  0b1100011,  // 4: esquinas
  0b1101011,  // 5: esquinas y centro
  0b1110111,  // 6: dos columnas
};

void mostrar(int cara) {
  for (int i = 0; i < 7; i++) digitalWrite(2 + i, (CARAS[cara] >> i) & 1);
}

void setup() {
  for (int pin = 2; pin <= 8; pin++) pinMode(pin, OUTPUT);
  pinMode(BOTON, INPUT_PULLUP);
  Serial.begin(9600);
  Serial.println("Pulsa el boton para tirar el dado");
}

void loop() {
  if (digitalRead(BOTON) == LOW) {
    randomSeed(micros());  // El instante de la pulsación hace que cada tirada sea distinta.
    for (int i = 0; i < 10; i++) {
      mostrar(random(1, 7));
      delay(60);
    }
    int cara = random(1, 7);
    mostrar(cara);
    Serial.print("Dado: ");
    Serial.println(cara);
    while (digitalRead(BOTON) == LOW) delay(10);  // Espera a que se suelte.
  }
  delay(10);
}
