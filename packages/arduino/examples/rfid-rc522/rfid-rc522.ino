// Control de acceso con un lector RFID RC522: lee el identificador (UID) de la tarjeta o del
// llavero, enciende el LED de la placa si está autorizado y cuenta sus visitas en la propia tarjeta.
// Conexiones: SDA a 10, SCK a 13, MOSI a 11, MISO a 12, RST a 9, GND a GND y VCC a 3.3V
// (con 5V el módulo se estropea). El LED autorizado va en el pin 6, con su resistencia.
#include <SPI.h>
#include <MFRC522.h>

const int LED = 6;
const byte BLOQUE = 4;  // Primer bloque de datos del sector 1.
const byte AUTORIZADA[4] = {0xDE, 0xAD, 0xBE, 0xEF};

MFRC522 lector(10, 9);

// Lee el contador guardado en la tarjeta, le suma uno y lo vuelve a escribir.
int contarVisita() {
  MFRC522::MIFARE_Key clave;
  for (byte i = 0; i < 6; i++) clave.keyByte[i] = 0xFF;  // La clave de fábrica.
  if (lector.PCD_Authenticate(MFRC522::PICC_CMD_MF_AUTH_KEY_A, BLOQUE, &clave, &lector.uid) != MFRC522::STATUS_OK) return -1;
  byte datos[18];
  byte longitud = sizeof(datos);
  if (lector.MIFARE_Read(BLOQUE, datos, &longitud) != MFRC522::STATUS_OK) return -1;
  datos[0]++;
  if (lector.MIFARE_Write(BLOQUE, datos, 16) != MFRC522::STATUS_OK) return -1;
  return datos[0];
}

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
  SPI.begin();
  lector.PCD_Init();
  Serial.println("Acerca una tarjeta");
}

void loop() {
  if (!lector.PICC_IsNewCardPresent() || !lector.PICC_ReadCardSerial()) return;
  Serial.print("UID:");
  for (byte i = 0; i < lector.uid.size; i++) {
    Serial.print(lector.uid.uidByte[i] < 0x10 ? " 0" : " ");
    Serial.print(lector.uid.uidByte[i], HEX);
  }
  bool permitida = memcmp(lector.uid.uidByte, AUTORIZADA, 4) == 0;
  digitalWrite(LED, permitida ? HIGH : LOW);
  Serial.println(permitida ? "  Permitido" : "  Denegado");
  Serial.print("Visitas: ");
  Serial.println(contarVisita());
  lector.PICC_HaltA();  // No se vuelve a leer hasta que se retire y se acerque otra vez.
  lector.PCD_StopCrypto1();
}
