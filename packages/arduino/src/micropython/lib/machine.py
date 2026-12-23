# Módulo machine del simulador: la API de MicroPython para Raspberry Pi Pico y ESP32 sobre el
# hardware simulado (packages/arduino/src/micropython/chip.ts atiende cada operación de _elab.host).
import _elab
import _board
from micropython import const

_RESET = const(0)
_PIN_INIT = const(1)
_PIN_SET = const(2)
_PIN_GET = const(3)
_PIN_IRQ = const(4)
_ADC = const(5)
_PWM = const(6)
_DAC = const(7)
_TIMER = const(8)
_I2C = const(9)
_SPI = const(10)
_UART_INIT = const(11)
_UART_WRITE = const(12)
_UART_READ = const(13)
_UART_ANY = const(14)
_PULSE = const(15)
_PULSE_RESULT = const(16)
_BITSTREAM = const(17)

# Lo que tarda en empezar la función de una interrupción (costs.ts).
_IRQ_SOFT = const(60)
_IRQ_HARD = const(61)

_EV_TIMER = const(100)

_host = _elab.host
_charge = _elab.charge
_irqs = {}
_timers = {}


def _event(ev):
    if ev < _EV_TIMER:
        h = _irqs.get(ev)
        if h:
            _charge(_IRQ_HARD if h[2] else _IRQ_SOFT)
            h[1](h[0])
    else:
        t = _timers.get(ev)
        if t:
            _charge(_IRQ_SOFT)
            t._fire()


_elab.on_event(_event)


class Pin:
    IN = 0
    OUT = 1
    OPEN_DRAIN = 2
    PULL_UP = 1
    PULL_DOWN = 2
    IRQ_RISING = 1
    IRQ_FALLING = 2

    def __init__(self, id, mode=-1, pull=-1, *, value=None):
        if isinstance(id, Pin):
            id = id._n
        elif isinstance(id, str):
            if id not in _board.NAMES:
                raise ValueError("unknown named pin \"%s\"" % id)
            id = _board.NAMES[id]
        if id not in _board.GPIO:
            raise ValueError("invalid pin")
        self._n = id
        if mode != -1 or pull != -1 or value is not None:
            self.init(mode, pull, value=value)

    def init(self, mode=-1, pull=-1, *, value=None):
        if mode is None:
            mode = -1
        if mode > 0 and self._n in _board.INPUT_ONLY:
            raise ValueError("pin can only be input")
        _host(_PIN_INIT, self._n, mode, 0 if pull is None else pull, -1 if value is None else bool(value))
        if mode == 0:
            # Tiempo para que la entrada tome el nivel que le da el circuito o su resistencia.
            _elab.sleep_us(25)

    def value(self, v=None):
        if v is None:
            return _host(_PIN_GET, self._n)
        _host(_PIN_SET, self._n, 1 if v else 0)

    def __call__(self, v=None):
        return self.value(v)

    def on(self):
        _host(_PIN_SET, self._n, 1)

    def off(self):
        _host(_PIN_SET, self._n, 0)

    high = on
    low = off

    def toggle(self):
        _host(_PIN_SET, self._n, 2)

    def irq(self, handler=None, trigger=3, hard=False, **_):
        _irqs[self._n] = (self, handler, hard) if handler else None
        _host(_PIN_IRQ, self._n, trigger if handler else 0)
        return self

    def __repr__(self):
        return "Pin(%s)" % (_board.LABEL % self._n)


class Signal:
    def __init__(self, pin, *args, invert=False, **kw):
        self._pin = pin if isinstance(pin, Pin) else Pin(pin, *args, **kw)
        self._inv = invert

    def value(self, v=None):
        if v is None:
            return self._pin.value() ^ self._inv
        self._pin.value(bool(v) ^ self._inv)

    __call__ = value

    def on(self):
        self.value(1)

    def off(self):
        self.value(0)


def _gpio(p):
    return p._n if isinstance(p, Pin) else Pin(p)._n


class ADC:
    ATTN_0DB = 0
    ATTN_2_5DB = 1
    ATTN_6DB = 2
    ATTN_11DB = 3
    WIDTH_9BIT = 9
    WIDTH_10BIT = 10
    WIDTH_11BIT = 11
    WIDTH_12BIT = 12
    CORE_TEMP = 4

    def __init__(self, pin, *, atten=None):
        n = _board.ADC_CHANNELS.get(pin, -1) if isinstance(pin, int) else -1
        if n < 0:
            n = _gpio(pin)
            if n not in _board.ADC_PINS:
                raise ValueError("Pin doesn't have ADC capabilities")
        self._n = n
        self._atten = atten if atten is not None else _board.ADC_ATTEN
        self._bits = 12

    def atten(self, a):
        self._atten = a

    def width(self, w):
        self._bits = w

    def read_u16(self):
        return _host(_ADC, self._n, self._atten)

    def read(self):
        return self.read_u16() >> (16 - self._bits)

    def read_uv(self):
        return self.read_u16() * _board.ADC_RANGE_MV[self._atten] * 1000 // 65535


class PWM:
    def __init__(self, dest, freq=None, duty=None, duty_u16=None, duty_ns=None, invert=False):
        self._n = _gpio(dest)
        if self._n in _board.INPUT_ONLY:
            raise ValueError("invalid pin")
        self._freq = _board.PWM_FREQ
        self._duty = _board.PWM_DUTY
        self._inv = invert
        self.init(freq, duty, duty_u16, duty_ns)

    def init(self, freq=None, duty=None, duty_u16=None, duty_ns=None):
        if freq is not None:
            self._freq = freq
        if duty is not None:
            self._duty = duty * 65535 // 1023
        if duty_u16 is not None:
            self._duty = duty_u16
        if duty_ns is not None:
            self._duty = int(duty_ns * self._freq * 65535 / 1000000000)
        self._apply()

    def _apply(self):
        if self._freq < 1 or self._freq > 40000000:
            raise ValueError("freq out of range")
        d = min(65535, max(0, self._duty))
        _host(_PWM, self._n, self._freq, 65535 - d if self._inv else d)

    def freq(self, f=None):
        if f is None:
            return self._freq
        self._freq = int(f)
        self._apply()

    def duty_u16(self, d=None):
        if d is None:
            return self._duty
        self._duty = int(d)
        self._apply()

    def duty(self, d=None):
        if d is None:
            return self._duty * 1023 // 65535
        self.duty_u16(int(d) * 65535 // 1023)

    def duty_ns(self, d=None):
        if d is None:
            return int(self._duty * 1000000000 / 65535 / self._freq)
        self._duty = int(d * self._freq * 65535 / 1000000000)
        self._apply()

    def deinit(self):
        _host(_PWM, self._n, 0, 0)


if _board.DAC_PINS:

    class DAC:
        def __init__(self, pin, bits=8):
            self._n = _gpio(pin)
            if self._n not in _board.DAC_PINS:
                raise ValueError("invalid Pin")
            self.write(0)

        def write(self, v):
            if not 0 <= v <= 255:
                raise ValueError("value out of range")
            _host(_DAC, self._n, v)


class Timer:
    ONE_SHOT = 0
    PERIODIC = 1
    _next = _EV_TIMER

    def __init__(self, id=-1, **kw):
        if id >= 0:
            self._ev = _EV_TIMER + id
        else:
            Timer._next += 1
            self._ev = Timer._next + 100
        self._cb = None
        if kw:
            self.init(**kw)

    def init(self, *, mode=PERIODIC, period=-1, freq=-1, callback=None, tick_hz=1000):
        us = 1000000 / freq if freq > 0 else period * 1000000 / tick_hz
        if us <= 0:
            raise ValueError("invalid period")
        self._cb = callback
        _timers[self._ev] = self
        _host(_TIMER, self._ev, us, mode)

    def _fire(self):
        if self._cb:
            self._cb(self)

    def deinit(self):
        _timers.pop(self._ev, None)
        _host(_TIMER, self._ev, 0, 0)


class I2C:
    def __init__(self, id=-1, *, scl=None, sda=None, freq=400000, timeout=50000):
        d = _board.I2C.get(id, _board.I2C[0])
        self._sda = d[0] if sda is None else _gpio(sda)
        self._scl = d[1] if scl is None else _gpio(scl)
        if id in _board.I2C:
            _board.check_i2c(id, self._sda, self._scl)
        self._freq = freq

    def init(self, scl, sda, *, freq=400000):
        self._scl = _gpio(scl)
        self._sda = _gpio(sda)
        self._freq = freq

    def deinit(self):
        pass

    def _xfer(self, addr, w, r, stop=True):
        # Devuelve los bytes que el dispositivo reconoció, o -1 si nadie responde a la dirección.
        n = _host(_I2C, self._sda | self._scl << 8, addr, self._freq, stop, w, r)
        size = len(r) if r is not None else len(w)
        _elab.sleep_us((9 * (size + 1) + 2) * 1000000 / self._freq)
        if n < 0:
            raise OSError(_board.I2C_ERR)
        return n

    def scan(self):
        found = []
        for a in range(8, 120):
            try:
                self._xfer(a, b"", None)
                found.append(a)
            except OSError:
                pass
        return found

    def writeto(self, addr, buf, stop=True):
        return self._xfer(addr, buf, None, stop)

    def writevto(self, addr, vector, stop=True):
        return self._xfer(addr, b"".join(vector), None, stop)

    def readfrom_into(self, addr, buf, stop=True):
        self._xfer(addr, None, buf, stop)

    def readfrom(self, addr, n, stop=True):
        buf = bytearray(n)
        self._xfer(addr, None, buf, stop)
        return bytes(buf)

    def _mem(self, addr, reg, size):
        return bytes((reg >> 8 & 255, reg & 255)) if size == 16 else bytes((reg & 255,))

    def writeto_mem(self, addr, reg, buf, *, addrsize=8):
        self._xfer(addr, self._mem(addr, reg, addrsize) + buf, None)

    def readfrom_mem_into(self, addr, reg, buf, *, addrsize=8):
        self._xfer(addr, self._mem(addr, reg, addrsize), None, False)
        self._xfer(addr, None, buf)

    def readfrom_mem(self, addr, reg, n, *, addrsize=8):
        buf = bytearray(n)
        self.readfrom_mem_into(addr, reg, buf, addrsize=addrsize)
        return bytes(buf)


class SoftI2C(I2C):
    def __init__(self, scl, sda, *, freq=400000, timeout=50000):
        super().__init__(-1, scl=scl, sda=sda, freq=freq)


class SPI:
    MSB = 0
    LSB = 1

    def __init__(self, id=-1, baudrate=1000000, *, polarity=0, phase=0, bits=8, firstbit=0, sck=None, mosi=None, miso=None):
        d = _board.SPI.get(id, _board.SPI[1])
        self._pins = [d[0], d[1], d[2]]
        self._cfg = [baudrate, polarity, phase, firstbit]
        self.init(sck=sck, mosi=mosi, miso=miso)

    def init(self, baudrate=None, *, polarity=None, phase=None, bits=8, firstbit=None, sck=None, mosi=None, miso=None):
        for i, v in enumerate((baudrate, polarity, phase, firstbit)):
            if v is not None:
                self._cfg[i] = v
        for i, p in enumerate((sck, mosi, miso)):
            if p is not None:
                self._pins[i] = _gpio(p)
        _host(_PIN_INIT, self._pins[0], 1, -1, self._cfg[1])
        _host(_PIN_INIT, self._pins[1], 1, -1, 0)

    def deinit(self):
        pass

    def _xfer(self, w, r):
        baud, pol, pha, first = self._cfg
        p = self._pins
        _host(_SPI, p[0] | p[1] << 8 | p[2] << 16, baud, pol | pha << 1 | first << 2, 0, w, r)
        _elab.sleep_us(8000000 * len(w) / baud)

    def write(self, buf):
        self._xfer(buf, None)

    def read(self, n, write=0):
        buf = bytearray(n)
        self.readinto(buf, write)
        return bytes(buf)

    def readinto(self, buf, write=0):
        self._xfer(bytes((write,)) * len(buf), buf)

    def write_readinto(self, w, r):
        self._xfer(w, r)


class SoftSPI(SPI):
    def __init__(self, baudrate=500000, *, sck, mosi, miso, **kw):
        super().__init__(-1, baudrate, sck=sck, mosi=mosi, miso=miso, **kw)


class UART:
    def __init__(self, id, baudrate=115200, bits=8, parity=None, stop=1, *, tx=None, rx=None, timeout=0, timeout_char=0, rxbuf=256, txbuf=256):
        d = _board.UART[id]
        self._id = id
        self._tx = d[0] if tx is None else _gpio(tx)
        self._rx = d[1] if rx is None else _gpio(rx)
        self.init(baudrate, timeout=timeout)

    def init(self, baudrate=115200, bits=8, parity=None, stop=1, *, timeout=0, **_):
        self._baud = baudrate
        self._timeout = timeout
        _host(_UART_INIT, self._id, self._tx, self._rx, baudrate)

    def deinit(self):
        _host(_UART_INIT, self._id, -1, -1, 0)

    def any(self):
        return _host(_UART_ANY, self._id)

    def write(self, buf):
        if isinstance(buf, str):
            buf = buf.encode()
        _host(_UART_WRITE, self._id, 0, 0, 0, buf)
        return len(buf)

    def txdone(self):
        return _host(_UART_ANY, self._id, 1) == 0

    def flush(self):
        while not self.txdone():
            _elab.sleep_us(100)

    def _wait(self, n):
        t = self._timeout * 1000
        while self.any() < n and t > 0:
            _elab.sleep_us(1000)
            t -= 1000
        return self.any()

    def read(self, n=-1):
        got = self._wait(max(n, 1))
        if not got:
            return None
        buf = bytearray(got if n < 0 else min(n, got))
        _host(_UART_READ, self._id, 0, 0, 0, None, buf)
        return bytes(buf)

    def readinto(self, buf, n=-1):
        d = self.read(len(buf) if n < 0 else n)
        if d is None:
            return None
        buf[: len(d)] = d
        return len(d)

    def readline(self):
        out = b""
        while True:
            c = self.read(1)
            if c is None:
                return out or None
            out += c
            if c == b"\n":
                return out


class WDT:
    def __init__(self, id=0, timeout=5000):
        self._t = Timer(90)
        self._ms = timeout
        self.feed()

    def feed(self):
        self._t.init(mode=Timer.ONE_SHOT, period=self._ms, callback=lambda t: reset())


class RTC:
    _offset = 0

    def datetime(self, dt=None):
        import time

        if dt is None:
            t = time.localtime(time.time() + RTC._offset)
            return (t[0], t[1], t[2], t[6], t[3], t[4], t[5], 0)
        y, m, d, _, hh, mm, ss, _ = dt
        RTC._offset = time.mktime((y, m, d, hh, mm, ss, 0, 0)) - time.time()


def reset():
    _elab.reset()


soft_reset = reset


def freq(f=None):
    if f is None:
        return _board.FREQ


def unique_id():
    return b"\xe6\x60\x58\x38\x83\x1f\x2a\x25"


def idle():
    _elab.wait(1000)


def lightsleep(ms=None):
    _elab.sleep_us(ms * 1000) if ms is not None else _elab.wait(float("inf"))


sleep = lightsleep


def deepsleep(ms=None):
    lightsleep(ms)
    reset()


def disable_irq():
    return 1


def enable_irq(state=1):
    pass


def time_pulse_us(pin, level, timeout_us=1000000):
    n = _gpio(pin)
    _host(_PULSE, n, level)
    end = _elab.now() + timeout_us
    while True:
        r = _host(_PULSE_RESULT, n)
        if r >= 0:
            return r
        left = end - _elab.now()
        if left <= 0:
            # -2: el pulso no empezó; -1: empezó pero no terminó.
            return -2 if r == -2 else -1
        _elab.wait(left)


def bitstream(pin, encoding, timing, buf):
    # timing = (T0H, T0L, T1H, T1L) en ns.
    _host(_BITSTREAM, _gpio(pin), timing[0] | timing[1] << 16, timing[2] | timing[3] << 16, 0, buf)
    _elab.sleep_us(len(buf) * 8 * (timing[0] + timing[1]) / 1000)
