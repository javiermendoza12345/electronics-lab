// Lee la humedad y la temperatura de un DHT11 cada segundo y las envía por el puerto serie.
// Implementa el protocolo de un hilo a mano, como la biblioteca DHT de Adafruit: con DHT.h
// bastaría dht.readHumidity() y dht.readTemperature().
// Conexiones: DATA al pin 2, VCC a 5V y GND a GND (el módulo ya lleva la resistencia de pull-up).

const int PIN_DHT = 2;

// Cuenta cuántas vueltas sigue el pin al nivel dado; 0 si se pasa del límite.
uint16_t esperar(uint8_t nivel) {
  uint16_t vueltas = 0;
  while (digitalRead(PIN_DHT) == nivel) {
    if (++vueltas >= 2000) return 0;
  }
  return vueltas;
}

bool leer(uint8_t datos[5]) {
  // Inicio: 18 ms a nivel bajo y luego se suelta la línea.
  pinMode(PIN_DHT, OUTPUT);
  digitalWrite(PIN_DHT, LOW);
  delay(18);
  noInterrupts();
  pinMode(PIN_DHT, INPUT_PULLUP);
  delayMicroseconds(40);
  // Respuesta del sensor: 80 µs a 0 y 80 µs a 1.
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
    // Cada bit empieza con 50 µs a 0: si el nivel alto dura más, es un 1.
    datos[i / 8] = (datos[i / 8] << 1) | (alto[i] > bajo[i] ? 1 : 0);
  }
  return datos[4] == (uint8_t)(datos[0] + datos[1] + datos[2] + datos[3]);
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_DHT, INPUT_PULLUP);
  delay(100);
}

void loop() {
  uint8_t datos[5];
  if (leer(datos)) {
    Serial.print("Humedad: ");
    Serial.print(datos[0]);
    Serial.print(" %  Temperatura: ");
    Serial.print(datos[2]);
    Serial.println(" C");
  } else {
    Serial.println("Error de lectura");
  }
  delay(1000);
}
