// Control de temperatura todo/nada: lee un DHT11 cada segundo y, a partir de 28 °C,
// activa el relé que enciende el ventilador. Lo apaga por debajo de 26 °C: la diferencia
// (histéresis) evita que el relé conmute sin parar cerca del límite.
// Conexiones: DATA del DHT11 al pin 2; IN del módulo de relé al pin 7.

const int PIN_DHT = 2;
const int RELE = 7;
const int ENCENDER = 28;
const int APAGAR = 26;

uint16_t esperar(uint8_t nivel) {
  uint16_t vueltas = 0;
  while (digitalRead(PIN_DHT) == nivel) {
    if (++vueltas >= 2000) return 0;
  }
  return vueltas;
}

// Protocolo de un hilo del DHT11, igual que en el ejemplo «Temperatura y humedad DHT11».
bool leer(uint8_t datos[5]) {
  pinMode(PIN_DHT, OUTPUT);
  digitalWrite(PIN_DHT, LOW);
  delay(18);
  noInterrupts();
  pinMode(PIN_DHT, INPUT_PULLUP);
  delayMicroseconds(40);
  if (esperar(LOW) == 0 || esperar(HIGH) == 0) {
    interrupts();
    return false;
  }
  uint16_t bajo[40];
  uint16_t alto[40];
  for (int i = 0; i < 40; i++) {
    bajo[i] = esperar(LOW);
    alto[i] = esperar(HIGH);
  }
  interrupts();
  for (int i = 0; i < 5; i++) datos[i] = 0;
  for (int i = 0; i < 40; i++) {
    if (bajo[i] == 0 || alto[i] == 0) return false;
    datos[i / 8] = (datos[i / 8] << 1) | (alto[i] > bajo[i] ? 1 : 0);
  }
  return datos[4] == (uint8_t)(datos[0] + datos[1] + datos[2] + datos[3]);
}

bool ventilador = false;

void setup() {
  Serial.begin(9600);
  pinMode(PIN_DHT, INPUT_PULLUP);
  pinMode(RELE, OUTPUT);
  digitalWrite(RELE, LOW);
  delay(100);
}

void loop() {
  uint8_t datos[5];
  if (leer(datos)) {
    int t = datos[2];
    if (t >= ENCENDER) ventilador = true;
    if (t < APAGAR) ventilador = false;
    digitalWrite(RELE, ventilador ? HIGH : LOW);
    Serial.print(ventilador ? "Ventilador ON   " : "Ventilador OFF  ");
    Serial.print("Temperatura (C): ");
    Serial.println(t);
  } else {
    Serial.println("Error de lectura");
  }
  delay(1000);
}
