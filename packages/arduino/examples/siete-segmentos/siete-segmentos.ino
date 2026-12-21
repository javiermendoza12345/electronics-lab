// Contador de 0 a 9 en un display de 7 segmentos de cátodo común: un número por segundo.
// Conexiones: cada segmento a su pin (tabla SEGMENTOS) con su resistencia de 220 ohmios;
// el común (COM) a GND. Los pines están elegidos para que los cables no se crucen.

// Pin de cada segmento: a, b, c, d, e, f, g.
const uint8_t SEGMENTOS[7] = {7, 8, 2, 3, 4, 6, 5};

// Segmentos encendidos para cada cifra (bit 0 = a … bit 6 = g).
const uint8_t CIFRAS[10] = {
  0b0111111,  // 0
  0b0000110,  // 1
  0b1011011,  // 2
  0b1001111,  // 3
  0b1100110,  // 4
  0b1101101,  // 5
  0b1111101,  // 6
  0b0000111,  // 7
  0b1111111,  // 8
  0b1101111,  // 9
};

void mostrar(int cifra) {
  for (int s = 0; s < 7; s++) digitalWrite(SEGMENTOS[s], (CIFRAS[cifra] >> s) & 1);
}

void setup() {
  for (int pin = 2; pin <= 8; pin++) pinMode(pin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int cifra = 0; cifra <= 9; cifra++) {
    mostrar(cifra);
    Serial.print("Cifra: ");
    Serial.println(cifra);
    delay(1000);
  }
}
