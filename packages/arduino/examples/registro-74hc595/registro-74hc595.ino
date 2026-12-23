// Ocho LED con solo tres pines: un 74HC595 convierte los bits que llegan uno a uno en ocho
// salidas. Primero corre una luz de QA a QH y luego cuenta en binario.
// Conexiones: SER a 11, SRCLK a 13, RCLK a 10, OE a GND, SRCLR y VCC a 5V, GND a GND, y un
// LED con su resistencia de 220 a 330 ohmios en cada salida QA...QH.
const int SER = 11;
const int SRCLK = 13;
const int RCLK = 10;

void mostrar(byte valor) {
  digitalWrite(RCLK, LOW);
  shiftOut(SER, SRCLK, MSBFIRST, valor);
  digitalWrite(RCLK, HIGH);  // Las ocho salidas cambian a la vez, al subir RCLK.
}

void setup() {
  pinMode(SER, OUTPUT);
  pinMode(SRCLK, OUTPUT);
  pinMode(RCLK, OUTPUT);
}

void loop() {
  for (int i = 0; i < 8; i++) {
    mostrar(1 << i);
    delay(100);
  }
  for (int n = 0; n < 32; n++) {
    mostrar(n);
    delay(100);
  }
}
