// Variante del núcleo de Arduino para el ATtiny85 (Electronics Lab, MIT). D0 a D5 = PB0 a PB5.
#ifndef Pins_Arduino_h
#define Pins_Arduino_h

#include <avr/pgmspace.h>

#define NUM_DIGITAL_PINS 6
#define NUM_ANALOG_INPUTS 4

// Entradas analógicas: A0 = PB5 (reset), A1 = PB2, A2 = PB4, A3 = PB3.
#define analogInputToDigitalPin(p) ((p) == 0 ? 5 : (p) == 1 ? 2 : (p) == 2 ? 4 : (p) == 3 ? 3 : -1)
// analogRead(A2) y analogRead(2) leen el mismo canal.
#define analogPinToChannel(p) ((p) < 6 ? (p) : (p) - 6)
#define digitalPinHasPWM(p) ((p) == 0 || (p) == 1)

static const uint8_t A0 = 6;
static const uint8_t A1 = 7;
static const uint8_t A2 = 8;
static const uint8_t A3 = 9;

static const uint8_t MOSI = 0;
static const uint8_t MISO = 1;
static const uint8_t SCK = 2;
static const uint8_t SDA = 0;
static const uint8_t SCL = 2;

#define digitalPinToPCICR(p) ((p) >= 0 && (p) <= 5 ? &GIMSK : (uint8_t *)0)
#define digitalPinToPCICRbit(p) PCIE
#define digitalPinToPCMSK(p) ((p) <= 5 ? &PCMSK : (uint8_t *)0)
#define digitalPinToPCMSKbit(p) (p)
#define digitalPinToInterrupt(p) ((p) == 2 ? 0 : NOT_AN_INTERRUPT)

#ifdef ARDUINO_MAIN
const uint16_t PROGMEM port_to_mode_PGM[] = { NOT_A_PORT, NOT_A_PORT, (uint16_t)&DDRB };
const uint16_t PROGMEM port_to_output_PGM[] = { NOT_A_PORT, NOT_A_PORT, (uint16_t)&PORTB };
const uint16_t PROGMEM port_to_input_PGM[] = { NOT_A_PORT, NOT_A_PORT, (uint16_t)&PINB };
// A0 a A3 (6 a 9) también sirven como pines digitales.
const uint8_t PROGMEM digital_pin_to_port_PGM[] = { PB, PB, PB, PB, PB, PB, PB, PB, PB, PB };
const uint8_t PROGMEM digital_pin_to_bit_mask_PGM[] = { _BV(0), _BV(1), _BV(2), _BV(3), _BV(4), _BV(5), _BV(5), _BV(2), _BV(4), _BV(3) };
const uint8_t PROGMEM digital_pin_to_timer_PGM[] = {
  TIMER0A, TIMER0B, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER, NOT_ON_TIMER,
};
#endif

#endif
