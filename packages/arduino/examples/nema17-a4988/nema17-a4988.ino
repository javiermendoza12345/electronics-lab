// Motor NEMA 17 con driver A4988: una vuelta en un sentido, una pausa y otra vuelta de regreso,
// acelerando y frenando para que un motor real no pierda pasos.
// Conexiones: STEP al pin 3, DIR al 4, EN al 5, VDD a 5V y GND a GND. VMOT va a una fuente
// aparte de 8 a 35 V, con su masa unida a GND.

const int PIN_STEP = 3;
const int PIN_DIR = 4;
const int PIN_EN = 5;

const int PASOS_POR_VUELTA = 200;  // Con MS1, MS2 y MS3 al aire: paso completo.
const int RAMPA = 40;              // Pasos para acelerar y para frenar.

void girar(int pasos, bool horario) {
  digitalWrite(PIN_DIR, horario ? HIGH : LOW);
  for (int i = 0; i < pasos; i++) {
    int borde = min(i, pasos - 1 - i);
    // De 5 ms por paso al arrancar a 2 ms por paso en marcha.
    unsigned int espera = borde < RAMPA ? 5000 - borde * 75 : 2000;
    digitalWrite(PIN_STEP, HIGH);
    delayMicroseconds(5);
    digitalWrite(PIN_STEP, LOW);
    delayMicroseconds(espera);
  }
}

void setup() {
  pinMode(PIN_STEP, OUTPUT);
  pinMode(PIN_DIR, OUTPUT);
  pinMode(PIN_EN, OUTPUT);
  digitalWrite(PIN_EN, LOW);  // El driver se activa con EN en bajo.
}

void loop() {
  girar(PASOS_POR_VUELTA, true);
  delay(500);
  girar(PASOS_POR_VUELTA, false);
  delay(500);
}
