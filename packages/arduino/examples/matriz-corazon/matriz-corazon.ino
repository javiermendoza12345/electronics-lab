// Corazón que late en una matriz de LED 8x8. La matriz se multiplexa por filas: en cada
// instante solo una fila está activa (ánodo a 5 V) y sus columnas encendidas van a 0 V.
// Recorriendo las 8 filas muy deprisa, el ojo ve la imagen completa.
// Conexiones: filas R1–R8 a los pines 13 a 6; columnas C1–C8, cada una con 220 ohmios,
// a los pines 5, 4, 3, 2, A3, A2, A1 y A0 (así los cables no se cruzan en el esquema).

const uint8_t FILAS[8] = {13, 12, 11, 10, 9, 8, 7, 6};
const uint8_t COLUMNAS[8] = {5, 4, 3, 2, A3, A2, A1, A0};

// Un byte por fila; el bit 7 es la columna 1.
const uint8_t GRANDE[8] = {0b01100110, 0b11111111, 0b11111111, 0b11111111, 0b01111110, 0b00111100, 0b00011000, 0b00000000};
const uint8_t PEQUENO[8] = {0b00000000, 0b00100100, 0b01111110, 0b01111110, 0b00111100, 0b00011000, 0b00000000, 0b00000000};

void dibujar(const uint8_t imagen[8]) {
  for (int f = 0; f < 8; f++) {
    for (int c = 0; c < 8; c++) digitalWrite(COLUMNAS[c], (imagen[f] >> (7 - c)) & 1 ? LOW : HIGH);
    digitalWrite(FILAS[f], HIGH);
    delayMicroseconds(1500);
    digitalWrite(FILAS[f], LOW);
  }
}

void setup() {
  for (int i = 0; i < 8; i++) {
    pinMode(FILAS[i], OUTPUT);
    pinMode(COLUMNAS[i], OUTPUT);
    digitalWrite(COLUMNAS[i], HIGH);
  }
  Serial.begin(9600);
}

bool anterior = false;

void loop() {
  bool grande = (millis() / 500) % 2 == 0;
  if (grande != anterior) {
    Serial.println(grande ? "Corazon grande" : "Corazon pequeno");
    anterior = grande;
  }
  dibujar(grande ? GRANDE : PEQUENO);
}
