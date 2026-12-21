// Control PID de temperatura. La «planta térmica» es un circuito RC: el condensador se
// calienta (se carga) con el PWM del pin 9 y pierde calor por la resistencia de fuga, con
// la misma ecuación de primer orden que un horno pequeño. La tensión de A0 se lee como
// temperatura: 0 a 5 V = 0 a 100 °C. El potenciómetro de A2 fija la consigna (0 a 100 °C).
// Cada 50 ms el PID calcula la potencia: P (error actual), I (error acumulado) y D
// (velocidad a la que cambia la temperatura).

const int CALEFACTOR = 9;
const float KP = 8.0;
const float KI = 4.0;   // por segundo
const float KD = 0.5;   // segundos
const float DT = 0.05;  // periodo de control, s

float integral = 0;
float anterior = 0;

float leerGrados(int pin) {
  return analogRead(pin) * 100.0 / 1023.0;
}

void setup() {
  pinMode(CALEFACTOR, OUTPUT);
  Serial.begin(9600);
  anterior = leerGrados(A0);
}

unsigned long ultimoInforme = 0;

void loop() {
  float consigna = leerGrados(A2);
  float temperatura = leerGrados(A0);
  float error = consigna - temperatura;
  // Derivada sobre la medida (no sobre el error): un cambio de consigna no da un golpe.
  float derivada = (temperatura - anterior) / DT;
  anterior = temperatura;
  float salida = KP * error + KI * integral - KD * derivada;
  // Anti-windup: solo se integra si la salida no está saturada.
  if (salida > 0 && salida < 255) integral += error * DT;
  salida = constrain(salida, 0, 255);
  analogWrite(CALEFACTOR, (int)salida);
  if (millis() - ultimoInforme >= 250) {
    ultimoInforme = millis();
    Serial.print("Consigna: ");
    Serial.print(consigna, 1);
    Serial.print("  Potencia: ");
    Serial.print((int)salida);
    Serial.print("  Temperatura: ");
    Serial.println(temperatura, 1);
  }
  delay(50);
}
