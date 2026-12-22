# Módulo socket del simulador: TCP sobre la red simulada. Las esperas se hacen aquí, dejando
# pasar el tiempo simulado, y cada operación con la red la atiende wifi-port.ts.
import _elab
import io
from micropython import const

_RESOLVE = const(48)
_OPEN = const(49)
_DIAL = const(50)
_DIAL_STATE = const(51)
_BIND = const(52)
_LISTEN = const(53)
_ACCEPT = const(54)
_SEND = const(55)
_RECEIVE = const(56)
_POLL = const(57)
_CLOSE = const(58)

_EAGAIN = const(-11)
_EINPROGRESS = const(-115)
_ETIMEDOUT = const(110)
_FOREVER = const(1000000000)

AF_INET = 2
AF_INET6 = 10
SOCK_STREAM = 1
SOCK_DGRAM = 2
SOCK_RAW = 3
IPPROTO_IP = 0
IPPROTO_TCP = 6
IPPROTO_UDP = 17
SOL_SOCKET = 4095
SO_REUSEADDR = 4
SO_KEEPALIVE = 8
SO_BROADCAST = 32
TCP_NODELAY = 1

_host = _elab.host


def getaddrinfo(host, port, af=0, type=0, proto=0, flags=0):
    if host in ("", "0.0.0.0"):
        ip = "0.0.0.0"
    else:
        buf = bytearray(16)
        n = _host(_RESOLVE, 0, 0, 0, 0, host, buf)
        # La consulta al DNS tarda un poco.
        _elab.sleep_us(10000)
        if n < 0:
            raise OSError(-202)
        ip = str(memoryview(buf)[:n], "utf-8")
    return [(AF_INET, type or SOCK_STREAM, proto, "", (ip, port))]


def _check(n):
    if n < 0:
        raise OSError(-n)
    return n


class socket(io.IOBase):
    def __init__(self, af=AF_INET, type=SOCK_STREAM, proto=0, *, _id=None):
        if type != SOCK_STREAM or af != AF_INET:
            raise OSError("el simulador solo tiene conexiones TCP (SOCK_STREAM)")
        # None espera siempre; 0 no espera; lo demás, microsegundos.
        self._timeout = None
        self._id = _check(_host(_OPEN)) if _id is None else _id

    def _wait(self, op, b=0, w=None, r=None):
        """Repite la operación hasta que se complete, falle o venza el plazo."""
        end = None
        while True:
            n = _host(op, self._id, b, 0, 0, w, r)
            if n != _EAGAIN and n != _EINPROGRESS:
                return _check(n)
            if self._timeout == 0:
                return n
            left = _FOREVER
            if self._timeout is not None:
                now = _elab.now()
                if end is None:
                    end = now + self._timeout
                left = end - now
                if left <= 0:
                    raise OSError(_ETIMEDOUT)
            _elab.wait(left)

    def connect(self, address):
        host, port = address
        if not host.replace(".", "").isdigit():
            host = getaddrinfo(host, port)[0][-1][0]
        _check(_host(_DIAL, self._id, port, 0, 0, host))
        _check(self._wait(_DIAL_STATE))

    def bind(self, address):
        _check(_host(_BIND, self._id, address[1]))

    def listen(self, backlog=2):
        _check(_host(_LISTEN, self._id, backlog))

    def accept(self):
        buf = bytearray(24)
        n = _check(self._wait(_ACCEPT, 0, None, buf))
        ip, port = str(buf, "utf-8").strip().split(":")
        return socket(_id=n), (ip, int(port))

    def write(self, buf, off=None, size=None):
        # Como en los demás flujos: write(datos), write(datos, cuántos) o write(datos, desde, cuántos).
        if isinstance(buf, str):
            buf = buf.encode()
        data = memoryview(buf)
        if size is not None:
            data = data[off : off + size]
        elif off is not None:
            data = data[:off]
        sent = 0
        while sent < len(data):
            n = self._wait(_SEND, 0, data[sent:])
            if n < 0:
                return sent or None
            sent += n
        return sent

    def send(self, buf):
        n = self.write(buf)
        return _check(_EAGAIN) if n is None else n

    def sendall(self, buf):
        data = memoryview(buf.encode() if isinstance(buf, str) else buf)
        if self.write(data) != len(data):
            raise OSError(-_EAGAIN)

    def readinto(self, buf, size=None):
        """Llena el búfer, salvo que se cierre la conexión o no haya que esperar."""
        view = memoryview(buf)
        if size is not None:
            view = view[:size]
        got = 0
        while got < len(view):
            n = self._wait(_RECEIVE, 0, None, view[got:])
            if n < 0:
                return got or None
            if n == 0:
                break
            got += n
        return got

    def recv(self, size):
        buf = bytearray(size)
        n = _check(self._wait(_RECEIVE, 0, None, buf))
        return bytes(memoryview(buf)[:n])

    def recvfrom(self, size):
        return self.recv(size), ("0.0.0.0", 0)

    def read(self, size=-1):
        if size is not None and size >= 0:
            buf = bytearray(size)
            n = self.readinto(buf)
            return None if n is None else bytes(memoryview(buf)[:n])
        return self._collect(0)

    def readline(self, size=-1):
        return self._collect(1)

    def _collect(self, line):
        out = b""
        buf = bytearray(256)
        while True:
            n = self._wait(_RECEIVE, line, None, buf)
            if n < 0:
                return out or None
            out += memoryview(buf)[:n]
            if n == 0 or (line and out[-1] == 10):
                return out

    def ioctl(self, request, arg):
        if request == 3:
            return _host(_POLL, self._id, arg)
        if request == 4:
            self.close()
        return 0

    def settimeout(self, seconds):
        self._timeout = None if seconds is None else int(seconds * 1000000)

    def setblocking(self, flag):
        self._timeout = None if flag else 0

    def setsockopt(self, level, option, value):
        pass

    def makefile(self, *_, **__):
        return self

    def fileno(self):
        return self._id

    def close(self):
        if self._id is not None:
            _host(_CLOSE, self._id)
            self._id = -1

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def __repr__(self):
        return "<socket %d>" % self._id
