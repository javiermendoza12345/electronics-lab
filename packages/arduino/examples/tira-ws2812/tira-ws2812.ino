// Enciende una tira de 8 LED WS2812 en el pin 6 con un arcoíris que avanza un LED cada medio
// segundo. Envía los bits a mano (800 kHz, verde-rojo-azul), como Adafruit NeoPixel: con esa
// biblioteca bastaría tira.setPixelColor() y tira.show().
// Conexiones: DIN al pin 6, VCC a 5V y GND a GND.

const uint8_t NUM_LED = 8;
// Colores en rojo, verde, azul.
const uint8_t COLORES[8][3] = {
  {255, 0, 0}, {255, 128, 0}, {255, 255, 0}, {0, 255, 0},
  {0, 255, 255}, {0, 0, 255}, {128, 0, 255}, {255, 0, 128},
};

// Un bit: el nivel alto dura unos 12 ciclos (750 ns) para un 1 y 5 ciclos (310 ns) para un 0.
static inline void enviarBit(bool uno) {
  if (uno) {
    PORTD |= _BV(6);
    __builtin_avr_delay_cycles(8);
    PORTD &= ~_BV(6);
    __builtin_avr_delay_cycles(4);
  } else {
    PORTD |= _BV(6);
    __builtin_avr_delay_cycles(1);
    PORTD &= ~_BV(6);
    __builtin_avr_delay_cycles(8);
  }
}

void enviarByte(uint8_t b) {
  for (uint8_t m = 0x80; m; m >>= 1) enviarBit(b & m);
}

void setup() {
  pinMode(6, OUTPUT);
  digitalWrite(6, LOW);
}

void loop() {
  uint8_t inicio = (millis() / 500) % NUM_LED;
  noInterrupts();
  for (uint8_t i = 0; i < NUM_LED; i++) {
    const uint8_t *c = COLORES[(i + inicio) % NUM_LED];
    enviarByte(c[1]);
    enviarByte(c[0]);
    enviarByte(c[2]);
  }
  interrupts();
  delay(10);  // Más de 50 µs a nivel bajo: la tira muestra los colores.
}
