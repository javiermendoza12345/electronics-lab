// PWM por niveles: el pin 9 recorre cinco ciclos de trabajo (0 %, 25 %, 50 %, 75 % y
// 100 %), medio segundo cada uno, y envía por el puerto serie el valor de analogWrite().

const int SALIDA = 9;
const int NIVELES[] = {0, 64, 128, 191, 255};

void setup() {
  Serial.begin(9600);
  pinMode(SALIDA, OUTPUT);
}

void loop() {
  for (int i = 0; i < 5; i++) {
    analogWrite(SALIDA, NIVELES[i]);
    Serial.print("ciclo de trabajo: ");
    Serial.println(NIVELES[i]);
    delay(500);
  }
}
