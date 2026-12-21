# El simulador no tiene radio: se avisa con claridad en vez de fallar más adelante.
STA_IF = 0
AP_IF = 1


class WLAN:
    def __init__(self, *_):
        raise OSError("WiFi no disponible en el simulador")
