// Motor paso a paso 28BYJ-48 con su placa ULN2003 en los pines 8 a 11 (IN1 a IN4).
// Avanza a medio paso, uno cada 2 ms: 4096 medios pasos son una vuelta del eje.
// Conexiones: IN1–IN4 a los pines 8–11, VCC a 5V y GND a GND.

const int PINES[4] = {8, 9, 10, 11};
// Secuencia de medio paso: A, AB, B, BC, C, CD, D, DA.
const uint8_t SECUENCIA[8] = {0b0001, 0b0011, 0b0010, 0b0110, 0b0100, 0b1100, 0b1000, 0b1001};

void setup() {
  for (int i = 0; i < 4; i++) pinMode(PINES[i], OUTPUT);
}

void loop() {
  static uint8_t paso = 0;
  for (int i = 0; i < 4; i++) digitalWrite(PINES[i], (SECUENCIA[paso] >> i) & 1);
  paso = (paso + 1) % 8;
  delay(2);
}
