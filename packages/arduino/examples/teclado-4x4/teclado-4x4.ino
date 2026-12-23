// Cerradura con un teclado matricial 4x4: escribe las teclas en el monitor serie y, al pulsar #,
// comprueba la clave (1234). Con * se borra lo escrito.
// Conexiones: F1 a F4 a los pines 9, 8, 7 y 6; C1 a C4 a los pines 5, 4, 3 y 2.
#include <Keypad.h>

char teclas[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte filas[4] = {9, 8, 7, 6};
byte columnas[4] = {5, 4, 3, 2};
Keypad teclado = Keypad(makeKeymap(teclas), filas, columnas, 4, 4);

const String CLAVE = "1234";
String escrito = "";

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
  Serial.println("Escribe la clave y pulsa #");
}

void loop() {
  char tecla = teclado.getKey();
  if (tecla == NO_KEY) return;
  Serial.print("Tecla: ");
  Serial.println(tecla);
  if (tecla == '#') {
    bool abierta = escrito == CLAVE;
    digitalWrite(LED_BUILTIN, abierta ? HIGH : LOW);
    Serial.println(abierta ? "Abierto" : "Clave incorrecta");
    escrito = "";
  } else if (tecla == '*') {
    escrito = "";
  } else {
    escrito += tecla;
  }
}
