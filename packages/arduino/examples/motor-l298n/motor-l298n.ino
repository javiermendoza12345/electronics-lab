// Mueve un motor de corriente continua en los dos sentidos con un puente H L298N: acelera hacia
// delante, frena, acelera hacia atrás y vuelve a frenar.
// Conexiones: ENA a 9, IN1 a 8, IN2 a 7, GND a GND; el motor entre OUT1 y OUT2, y una pila de
// 9 o 12 V entre VS y GND. La masa de la pila y la del Arduino tienen que estar unidas.
const int ENA = 9;
const int IN1 = 8;
const int IN2 = 7;

void acelerar(bool adelante) {
  digitalWrite(IN1, adelante ? HIGH : LOW);
  digitalWrite(IN2, adelante ? LOW : HIGH);
  Serial.println(adelante ? "Adelante" : "Atras");
  for (int velocidad = 80; velocidad <= 255; velocidad += 35) {
    analogWrite(ENA, velocidad);
    delay(150);
  }
  delay(500);
}

void frenar() {
  // Las dos salidas al mismo nivel ponen el motor en cortocircuito: se detiene enseguida.
  digitalWrite(IN1, LOW);
  digitalWrite(IN2, LOW);
  Serial.println("Freno");
  delay(500);
}

void setup() {
  pinMode(ENA, OUTPUT);
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  acelerar(true);
  frenar();
  acelerar(false);
  frenar();
}
