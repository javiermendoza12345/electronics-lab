// Inversor de continua a alterna: genera PWM senoidal (SPWM) de 50 Hz para un puente H.
// El Timer1 trabaja en PWM de fase correcta a 3,9 kHz: el pin 9 (OC1A) da el PWM normal y
// el pin 10 (OC1B) el complementario. En cada periodo, la interrupción de desbordamiento
// toma el siguiente valor de una tabla con un seno, así que el ciclo de trabajo varía
// senoidalmente. El filtro LC de la salida quita la portadora y deja la onda de 50 Hz.
// Conexiones: rama izquierda del puente al pin 9, rama derecha al pin 10.

const uint8_t MUESTRAS = 78;  // 3922 Hz / 78 = 50,3 Hz
uint8_t tabla[MUESTRAS];
volatile uint8_t indice = 0;

ISR(TIMER1_OVF_vect) {
  uint8_t v = tabla[indice];
  OCR1A = v;
  OCR1B = v;
  if (++indice >= MUESTRAS) indice = 0;
}

void setup() {
  for (uint8_t i = 0; i < MUESTRAS; i++) tabla[i] = 128 + (int)(120.0 * sin(2 * PI * i / MUESTRAS));
  pinMode(9, OUTPUT);
  pinMode(10, OUTPUT);
  // PWM de fase correcta de 8 bits (WGM10), OC1A normal, OC1B invertido, preescalador 8.
  TCCR1A = _BV(COM1A1) | _BV(COM1B1) | _BV(COM1B0) | _BV(WGM10);
  TCCR1B = _BV(CS11);
  TIMSK1 = _BV(TOIE1);
  Serial.begin(9600);
  Serial.println("Inversor en marcha: 50 Hz");
}

void loop() {}
