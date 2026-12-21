// Alarma de proximidad: mide la distancia con un HC-SR04 y, si algo se acerca a menos de
// 20 cm, enciende el LED rojo y hace sonar el zumbador. Envía la distancia por serie.
// Conexiones: TRIG al pin 9, ECHO al pin 10, zumbador al pin 4 y LED (con 220 ohmios) al pin 5.

const int PIN_TRIG = 9;
const int PIN_ECHO = 10;
const int ZUMBADOR = 4;
const int LED = 5;
const int LIMITE_CM = 20;

long medir() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long eco = pulseIn(PIN_ECHO, HIGH, 30000UL);
  return eco == 0 ? -1 : (long)((eco + 29) / 58);
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(ZUMBADOR, OUTPUT);
  pinMode(LED, OUTPUT);
}

void loop() {
  long cm = medir();
  bool alarma = cm >= 0 && cm < LIMITE_CM;
  digitalWrite(LED, alarma ? HIGH : LOW);
  digitalWrite(ZUMBADOR, alarma ? HIGH : LOW);
  if (alarma) Serial.print("ALARMA - ");
  Serial.print("Distancia (cm): ");
  Serial.println(cm);
  delay(200);
}
