// Lectura analógica: lee la tensión del pin A0 (0 a 5 V -> 0 a 1023), la envía por el
// puerto serie cada 100 ms y ajusta el brillo del LED del pin 9 con PWM.

const int ENTRADA = A0;
const int LED = 9;

void setup() {
  Serial.begin(9600);
  pinMode(LED, OUTPUT);
}

void loop() {
  int valor = analogRead(ENTRADA);
  Serial.println(valor);
  analogWrite(LED, valor / 4);
  delay(100);
}
