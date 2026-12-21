// Servo y motor de continua con puente H. Cada 2 s cambia de fase: el motor gira adelante,
// se frena y gira atrás, y el servo apunta a 0°, 90° y 180°.
// El puente H tiene dos ramas de MOSFET (P arriba, N abajo) con las puertas unidas:
// un pin en LOW lleva su borne del motor a +5 V y en HIGH, a GND.
// Conexiones: rama izquierda al pin 5, rama derecha al pin 6, señal del servo al pin 9.

const int RAMA_IZQ = 5;
const int RAMA_DER = 6;
const int PIN_SERVO = 9;
volatile unsigned int ancho;  // volatile: el cálculo no se mete dentro del pulso.

void pulsoServo(int angulo) {
  ancho = 544 + (unsigned long)angulo * (2400 - 544) / 180;
  digitalWrite(PIN_SERVO, HIGH);
  delayMicroseconds(ancho);
  digitalWrite(PIN_SERVO, LOW);
}

void setup() {
  pinMode(RAMA_IZQ, OUTPUT);
  pinMode(RAMA_DER, OUTPUT);
  pinMode(PIN_SERVO, OUTPUT);
  Serial.begin(9600);
}

int faseAnterior = -1;

void loop() {
  int fase = (millis() / 2000) % 3;
  if (fase == 0) {  // Adelante: izquierda a +5 V, derecha a GND.
    digitalWrite(RAMA_IZQ, LOW);
    digitalWrite(RAMA_DER, HIGH);
  } else if (fase == 1) {  // Freno: los dos bornes a GND.
    digitalWrite(RAMA_IZQ, HIGH);
    digitalWrite(RAMA_DER, HIGH);
  } else {  // Atrás: izquierda a GND, derecha a +5 V.
    digitalWrite(RAMA_IZQ, HIGH);
    digitalWrite(RAMA_DER, LOW);
  }
  if (fase != faseAnterior) {
    const char *const NOMBRES[] = {"Adelante, servo a 0 grados", "Freno, servo a 90 grados", "Atras, servo a 180 grados"};
    Serial.println(NOMBRES[fase]);
    faseAnterior = fase;
  }
  pulsoServo(fase * 90);
  delay(20);
}
