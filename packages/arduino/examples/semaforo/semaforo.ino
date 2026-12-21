// Semáforo: verde 3 s, ámbar 1 s y rojo 3 s, sin parar. Cada LED lleva su resistencia de
// 220 ohmios a GND. El monitor serie dice qué luz está encendida.
// Conexiones: rojo al pin 12, ámbar al pin 10 y verde al pin 8.

const int ROJO = 12;
const int AMBAR = 10;
const int VERDE = 8;

void luz(int pin, const char *nombre, unsigned long ms) {
  digitalWrite(ROJO, pin == ROJO ? HIGH : LOW);
  digitalWrite(AMBAR, pin == AMBAR ? HIGH : LOW);
  digitalWrite(VERDE, pin == VERDE ? HIGH : LOW);
  Serial.println(nombre);
  delay(ms);
}

void setup() {
  pinMode(ROJO, OUTPUT);
  pinMode(AMBAR, OUTPUT);
  pinMode(VERDE, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  luz(VERDE, "Verde", 3000);
  luz(AMBAR, "Ambar", 1000);
  luz(ROJO, "Rojo", 3000);
}
