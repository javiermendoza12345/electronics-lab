// El ATtiny85 no tiene puerto serie: SoftwareSerial lo hace por programa.
// Mira el pin 3 (PB3) con el analizador lógico y el decodificador UART a 9600 baudios.
#include <SoftwareSerial.h>

SoftwareSerial serie(4, 3);  // RX = PB4, TX = PB3
int cuenta = 0;

void setup() {
  serie.begin(9600);
}

void loop() {
  serie.print("Cuenta: ");
  serie.println(cuenta);
  cuenta++;
  delay(200);
}
