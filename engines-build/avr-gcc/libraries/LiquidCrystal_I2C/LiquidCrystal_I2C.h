// LiquidCrystal_I2C para Electronics Lab: pantalla HD44780 (16x2, 20x4...) detrás de un
// expansor PCF8574, con la misma interfaz que la biblioteca LiquidCrystal_I2C habitual.
// Implementación propia, con la licencia MIT del repositorio.
// Bits del PCF8574: P0 = RS, P1 = RW, P2 = EN, P3 = luz de fondo, P4-P7 = D4-D7.
#ifndef LIQUIDCRYSTAL_I2C_H
#define LIQUIDCRYSTAL_I2C_H

#include <Arduino.h>
#include <Print.h>

#define LCD_CLEARDISPLAY 0x01
#define LCD_RETURNHOME 0x02
#define LCD_ENTRYMODESET 0x04
#define LCD_DISPLAYCONTROL 0x08
#define LCD_CURSORSHIFT 0x10
#define LCD_FUNCTIONSET 0x20
#define LCD_SETCGRAMADDR 0x40
#define LCD_SETDDRAMADDR 0x80

#define LCD_ENTRYRIGHT 0x00
#define LCD_ENTRYLEFT 0x02
#define LCD_ENTRYSHIFTINCREMENT 0x01
#define LCD_ENTRYSHIFTDECREMENT 0x00

#define LCD_DISPLAYON 0x04
#define LCD_DISPLAYOFF 0x00
#define LCD_CURSORON 0x02
#define LCD_CURSOROFF 0x00
#define LCD_BLINKON 0x01
#define LCD_BLINKOFF 0x00

#define LCD_DISPLAYMOVE 0x08
#define LCD_CURSORMOVE 0x00
#define LCD_MOVERIGHT 0x04
#define LCD_MOVELEFT 0x00

#define LCD_8BITMODE 0x10
#define LCD_4BITMODE 0x00
#define LCD_2LINE 0x08
#define LCD_1LINE 0x00
#define LCD_5x10DOTS 0x04
#define LCD_5x8DOTS 0x00

#define LCD_BACKLIGHT 0x08
#define LCD_NOBACKLIGHT 0x00

class LiquidCrystal_I2C : public Print {
public:
  LiquidCrystal_I2C(uint8_t address, uint8_t cols, uint8_t rows, uint8_t charsize = LCD_5x8DOTS);
  void init();
  void begin(uint8_t cols, uint8_t rows, uint8_t charsize = LCD_5x8DOTS);
  void begin() { init(); }
  void clear();
  void home();
  void noDisplay();
  void display();
  void noBlink();
  void blink();
  void noCursor();
  void cursor();
  void scrollDisplayLeft();
  void scrollDisplayRight();
  void leftToRight();
  void rightToLeft();
  void autoscroll();
  void noAutoscroll();
  void createChar(uint8_t location, uint8_t charmap[]);
  void createChar(uint8_t location, const char *charmap) { createChar(location, (uint8_t *)charmap); }
  void setCursor(uint8_t col, uint8_t row);
  void noBacklight();
  void backlight();
  void setBacklight(uint8_t on) { on ? backlight() : noBacklight(); }
  bool getBacklight() const { return _backlight != LCD_NOBACKLIGHT; }
  void command(uint8_t value);
  virtual size_t write(uint8_t value);
  using Print::write;

  // Nombres alternativos de la biblioteca original.
  void blink_on() { blink(); }
  void blink_off() { noBlink(); }
  void cursor_on() { cursor(); }
  void cursor_off() { noCursor(); }
  void load_custom_character(uint8_t slot, uint8_t *data) { createChar(slot, data); }
  void printstr(const char *s) { print(s); }

private:
  void send(uint8_t value, uint8_t mode);
  void write4bits(uint8_t value);
  void expanderWrite(uint8_t data);
  void pulseEnable(uint8_t data);

  uint8_t _address;
  uint8_t _cols;
  uint8_t _rows;
  uint8_t _charsize;
  uint8_t _function;
  uint8_t _control;
  uint8_t _mode;
  uint8_t _backlight;
};

#endif
