// LiquidCrystal_I2C para Electronics Lab. Licencia MIT del repositorio.
#include "LiquidCrystal_I2C.h"
#include <Wire.h>

static const uint8_t RS_BIT = 0x01;
static const uint8_t EN_BIT = 0x04;

LiquidCrystal_I2C::LiquidCrystal_I2C(uint8_t address, uint8_t cols, uint8_t rows, uint8_t charsize)
    : _address(address), _cols(cols), _rows(rows), _charsize(charsize), _function(0), _control(0), _mode(0),
      _backlight(LCD_BACKLIGHT) {}

void LiquidCrystal_I2C::init() { begin(_cols, _rows, _charsize); }

void LiquidCrystal_I2C::begin(uint8_t cols, uint8_t rows, uint8_t charsize) {
  _cols = cols;
  _rows = rows;
  Wire.begin();
  _function = LCD_4BITMODE | LCD_1LINE | LCD_5x8DOTS;
  if (rows > 1) _function |= LCD_2LINE;
  if (charsize != LCD_5x8DOTS && rows == 1) _function |= LCD_5x10DOTS;

  // Hoja de datos del HD44780: esperar más de 40 ms tras el encendido.
  delay(50);
  expanderWrite(_backlight);
  delay(1000);

  // Arranque en 4 bits (figura 24 de la hoja de datos).
  write4bits(0x03 << 4);
  delayMicroseconds(4500);
  write4bits(0x03 << 4);
  delayMicroseconds(4500);
  write4bits(0x03 << 4);
  delayMicroseconds(150);
  write4bits(0x02 << 4);

  command(LCD_FUNCTIONSET | _function);
  _control = LCD_DISPLAYON | LCD_CURSOROFF | LCD_BLINKOFF;
  display();
  clear();
  _mode = LCD_ENTRYLEFT | LCD_ENTRYSHIFTDECREMENT;
  command(LCD_ENTRYMODESET | _mode);
  home();
}

void LiquidCrystal_I2C::clear() {
  command(LCD_CLEARDISPLAY);
  delayMicroseconds(2000);
}

void LiquidCrystal_I2C::home() {
  command(LCD_RETURNHOME);
  delayMicroseconds(2000);
}

void LiquidCrystal_I2C::setCursor(uint8_t col, uint8_t row) {
  static const uint8_t offsets[] = {0x00, 0x40, 0x14, 0x54};
  if (row >= _rows) row = _rows - 1;
  if (row > 3) row = 3;
  command(LCD_SETDDRAMADDR | (col + offsets[row]));
}

void LiquidCrystal_I2C::noDisplay() { _control &= ~LCD_DISPLAYON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::display() { _control |= LCD_DISPLAYON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::noCursor() { _control &= ~LCD_CURSORON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::cursor() { _control |= LCD_CURSORON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::noBlink() { _control &= ~LCD_BLINKON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::blink() { _control |= LCD_BLINKON; command(LCD_DISPLAYCONTROL | _control); }
void LiquidCrystal_I2C::scrollDisplayLeft() { command(LCD_CURSORSHIFT | LCD_DISPLAYMOVE | LCD_MOVELEFT); }
void LiquidCrystal_I2C::scrollDisplayRight() { command(LCD_CURSORSHIFT | LCD_DISPLAYMOVE | LCD_MOVERIGHT); }
void LiquidCrystal_I2C::leftToRight() { _mode |= LCD_ENTRYLEFT; command(LCD_ENTRYMODESET | _mode); }
void LiquidCrystal_I2C::rightToLeft() { _mode &= ~LCD_ENTRYLEFT; command(LCD_ENTRYMODESET | _mode); }
void LiquidCrystal_I2C::autoscroll() { _mode |= LCD_ENTRYSHIFTINCREMENT; command(LCD_ENTRYMODESET | _mode); }
void LiquidCrystal_I2C::noAutoscroll() { _mode &= ~LCD_ENTRYSHIFTINCREMENT; command(LCD_ENTRYMODESET | _mode); }

void LiquidCrystal_I2C::createChar(uint8_t location, uint8_t charmap[]) {
  location &= 0x07;
  command(LCD_SETCGRAMADDR | (location << 3));
  for (uint8_t i = 0; i < 8; i++) write(charmap[i]);
}

void LiquidCrystal_I2C::noBacklight() { _backlight = LCD_NOBACKLIGHT; expanderWrite(0); }
void LiquidCrystal_I2C::backlight() { _backlight = LCD_BACKLIGHT; expanderWrite(0); }

void LiquidCrystal_I2C::command(uint8_t value) { send(value, 0); }

size_t LiquidCrystal_I2C::write(uint8_t value) {
  send(value, RS_BIT);
  return 1;
}

void LiquidCrystal_I2C::send(uint8_t value, uint8_t mode) {
  write4bits((value & 0xF0) | mode);
  write4bits(((value << 4) & 0xF0) | mode);
}

void LiquidCrystal_I2C::write4bits(uint8_t value) {
  expanderWrite(value);
  pulseEnable(value);
}

void LiquidCrystal_I2C::expanderWrite(uint8_t data) {
  Wire.beginTransmission(_address);
  Wire.write(data | _backlight);
  Wire.endTransmission();
}

void LiquidCrystal_I2C::pulseEnable(uint8_t data) {
  expanderWrite(data | EN_BIT);
  delayMicroseconds(1);
  expanderWrite(data & ~EN_BIT);
  delayMicroseconds(50);
}
