# Módulo network del simulador: la API de WiFi del ESP32 sobre la red simulada
# (packages/arduino/src/network/wifi-port.ts atiende cada operación de _elab.host).
import _elab
import _board
from micropython import const

_ACTIVE = const(40)
_CONNECT = const(41)
_DISCONNECT = const(42)
_STATUS = const(43)
_INFO = const(44)
_AP = const(45)
_HOSTNAME = const(46)
_FIXED_IP = const(47)

STA_IF = 0
AP_IF = 1
STAT_IDLE = 1000
STAT_CONNECTING = 1001
STAT_GOT_IP = 1010
STAT_NO_AP_FOUND = 201
STAT_WRONG_PASSWORD = 202
AUTH_OPEN = 0
AUTH_WEP = 1
AUTH_WPA_PSK = 2
AUTH_WPA2_PSK = 3
AUTH_WPA_WPA2_PSK = 4

_host = _elab.host
_hostname = "mpy-esp32"


def _info(which, size=64):
    buf = bytearray(size)
    n = _host(_INFO, which, 0, 0, 0, None, buf)
    return str(memoryview(buf)[:n], "utf-8")


def _text(v):
    return v if isinstance(v, str) else str(v, "utf-8")


def hostname(name=None):
    global _hostname
    if name is None:
        return _hostname
    _host(_HOSTNAME, 0, 0, 0, 0, name)
    _hostname = name


def country(code=None):
    return "XX" if code is None else None


class WLAN:
    IF_STA = 0
    IF_AP = 1
    SEC_OPEN = 0
    SEC_WPA2 = 3
    PM_NONE = 0
    PM_PERFORMANCE = 1
    PM_POWERSAVE = 2
    _all = {}

    def __new__(cls, interface=0):
        if not _board.WIFI:
            raise OSError("esta placa no tiene WiFi: usa el ESP32")
        if interface not in (0, 1):
            raise ValueError("invalid WLAN interface identifier")
        # Hay una sola estación y un solo punto de acceso: WLAN() siempre devuelve el mismo.
        if interface not in cls._all:
            w = super().__new__(cls)
            w._ap = interface == 1
            w._on = False
            w._cfg = {"ssid": "", "password": "", "channel": 1, "security": None}
            cls._all[interface] = w
        return cls._all[interface]

    def __init__(self, interface=0):
        pass

    def active(self, on=None):
        if self._ap:
            if on is not None:
                self._on = bool(on)
                self._apply()
            return self._on
        return bool(_host(_ACTIVE, -1 if on is None else bool(on)))

    def _apply(self):
        c = self._cfg
        secure = c["password"] and c["security"] != 0
        _host(_AP, self._on, c["channel"], 0, 0, c["ssid"] + "\0" + (c["password"] if secure else ""))

    def connect(self, ssid=None, key=None, *, bssid=None):
        if self._ap:
            raise OSError("STA required")
        if not self.active():
            raise OSError("Wifi Not Started")
        c = self._cfg
        if ssid is not None:
            c["ssid"] = _text(ssid)
            c["password"] = "" if key is None else _text(key)
        _host(_CONNECT, 0, 0, 0, 0, c["ssid"] + "\0" + c["password"])

    def disconnect(self):
        _host(_DISCONNECT)

    def isconnected(self):
        if self._ap:
            return int(_info(5).split(",")[1]) > 0
        return _host(_STATUS) == STAT_GOT_IP

    def status(self, param=None):
        if param is None:
            return None if self._ap else _host(_STATUS)
        if param == "rssi":
            return int(_info(5).split(",")[0])
        if param == "stations":
            return [(b"",)] * int(_info(5).split(",")[1])
        raise ValueError("unknown status param")

    def scan(self):
        if self._ap or not self.active():
            raise OSError("STA must be active")
        import json
        from binascii import unhexlify

        _elab.sleep_us(1500000)
        return [(n.encode(), unhexlify(b), c, r, s, False) for n, b, c, r, s in json.loads(_info(4, 1024))]

    def ifconfig(self, cfg=None):
        if cfg is None:
            return tuple(_info(int(self._ap)).split(","))
        if not self._ap:
            _host(_FIXED_IP, 0, 0, 0, 0, "" if cfg == "dhcp" else cfg[0])

    def ipconfig(self, param=None, **kw):
        ip = self.ifconfig()
        if param == "addr4":
            return ip[:2]
        if param == "gw4":
            return ip[2]
        if param == "dhcp4":
            return True
        if param is not None:
            raise ValueError("unknown config param")
        if "addr4" in kw:
            a = kw["addr4"]
            self.ifconfig((a.split("/")[0] if isinstance(a, str) else a[0],))

    def config(self, param=None, **kw):
        names = {"essid": "ssid", "key": "password", "authmode": "security"}
        c = self._cfg
        if param is not None:
            param = names.get(param, param)
            if param == "mac":
                from binascii import unhexlify

                return unhexlify(_info(3 if self._ap else 2))
            if param in ("hostname", "dhcp_hostname"):
                return hostname()
            if param == "password" or (param not in c and param not in ("pm", "txpower")):
                raise ValueError("unknown config param")
            return c.get(param, 0)
        for k, v in kw.items():
            k = names.get(k, k)
            if k in ("hostname", "dhcp_hostname"):
                hostname(v)
            elif k in c:
                c[k] = _text(v) if k in ("ssid", "password") else v
            elif k not in ("pm", "txpower", "reconnects", "mac", "max_clients", "hidden", "protocol"):
                raise ValueError("unknown config param")
        if self._ap:
            if c["password"] and len(c["password"]) < 8:
                raise OSError("Wifi Invalid Password")
            if self._on:
                self._apply()
