// tone() para el ATtiny85 con el temporizador 1 (Electronics Lab, MIT). El del núcleo usa el
// temporizador 2, que este chip no tiene.
#include <avr/interrupt.h>
#include "Arduino.h"
#include "pins_arduino.h"

static volatile long toggles;
static volatile uint8_t *port;
static volatile uint8_t mask;
static uint8_t tone_pin = 255;

void noTone(uint8_t pin) {
  if (pin != tone_pin) return;
  TIMSK &= ~_BV(OCIE1A);
  TCCR1 = 0;
  digitalWrite(pin, LOW);
  tone_pin = 255;
}

void tone(uint8_t pin, unsigned int frequency, unsigned long duration) {
  if (pin >= NUM_DIGITAL_PINS || frequency == 0 || (tone_pin != 255 && tone_pin != pin)) return;
  tone_pin = pin;
  pinMode(pin, OUTPUT);
  port = portOutputRegister(digitalPinToPort(pin));
  mask = digitalPinToBitMask(pin);
  // Dos cambios por periodo; el divisor del temporizador 1 va de 1 a 16384 en potencias de 2.
  unsigned long ticks = F_CPU / frequency / 2;
  uint8_t cs = 1;
  while (ticks > 256 && cs < 15) {
    ticks >>= 1;
    cs++;
  }
  toggles = duration ? 2UL * frequency * duration / 1000 : -1;
  TCCR1 = 0;
  TCNT1 = 0;
  OCR1A = OCR1C = ticks - 1;
  TIMSK |= _BV(OCIE1A);
  TCCR1 = _BV(CTC1) | cs;
}

ISR(TIMER1_COMPA_vect) {
  if (toggles == 0) {
    noTone(tone_pin);
    return;
  }
  *port ^= mask;
  if (toggles > 0) toggles--;
}
