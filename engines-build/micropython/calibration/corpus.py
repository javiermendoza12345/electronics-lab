"""Programas de calibración: (nombre, preparación, instrucciones, repeticiones).

FIT ajusta los costes; CHECK son programas completos que no intervienen en el ajuste y miden su error.
"""

CLASSES = """
class A:
    k = 3
    def __init__(self, x):
        self.x = x
        self.y = 2
    def get(self):
        return self.x
    def add(self, d):
        self.x += d
        return self
    @property
    def p(self):
        return self.x
class B(A):
    def get(self):
        return super().get() + 1
class C:
    pass
def f0():
    pass
def f1(a):
    return a
def f2(a, b=2):
    return a + b
def f4(a, b, c, d):
    return d
def fk(*a, **k):
    return a
def gen(n):
    i = 0
    while i < n:
        yield i
        i += 1
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)
def thrower():
    raise ValueError("x")
G = 5
"""

I = "a = 7\nb = 3\nc = 100\ne = 0x55\nx = 0"
F = "a = 7.25\nb = 3.5\nx = 0.0\nn = 3"
L = "l = [5, 3, 8, 1, 9, 2, 7, 4]\ni = 3\nx = 0"
D = "d = {'uno': 1, 'dos': 2, 'tres': 3, 'cuatro': 4}\nk = 'tres'\nq = {i: i for i in range(40)}\nx = 0"
O = "o = A(5)\nh = B(5)\nx = 0"
S = "s = 'hola mundo'\nt = 'abc'\nn = 1234\nz = 3.14159\nx = 0"
Z = "a = 1 << 80\nb = (1 << 70) + 12345\nc = 1 << 40\nx = 0"

FIT = [
    ("vacio", "x = 0", "pass", 300),
    ("asigna", I, "x = a", 300),
    ("asigna4", I, "x = a; y = b; z = c; w = a", 300),
    ("constante", I, "x = 5; y = 6; z = 1", 300),
    ("constante_grande", I, "x = 50000; y = 12345678", 300),
    ("constantes", I, "x = 'hola'; y = None; z = True", 300),
    ("suma", I, "x = a + b", 300),
    ("suma3", I, "x = a + b + c + a", 300),
    ("resta", I, "x = a - b - c", 300),
    ("producto", I, "x = a * b", 300),
    ("producto3", I, "x = a * b * c", 300),
    ("division_entera", I, "x = c // b", 300),
    ("resto", I, "x = c % b", 300),
    ("resto2", I, "x = c % b % a", 300),
    ("bits", I, "x = a & b | c ^ e", 300),
    ("desplaza", I, "x = a << b >> b", 300),
    ("suma_en_sitio", I, "x += 1", 300),
    ("suma_en_sitio3", I, "x += 1; x -= 2; x += a", 300),
    ("or_en_sitio", I, "x |= 1; x &= 7; x ^= 3", 300),
    ("negativo", I, "x = -a; y = ~a", 300),
    ("not", I, "x = not a", 300),
    ("compara", I, "x = a < b", 300),
    ("compara3", I, "x = a < b; y = a == b; z = a >= b", 300),
    ("is", I, "x = a is b; y = a is None", 300),
    ("si", I, "if a > b: x = 1", 300),
    ("si_no", I, "if a < b: x = 1\nelse: x = 2", 300),
    ("and_or", I, "x = a and b or c", 300),
    ("cadena_compara", I, "x = b < a < c", 300),
    ("while", I, "i = 0\nwhile i < 5: i += 1", 100),
    ("for_range", I, "for i in range(10): pass", 60),
    ("for_range3", I, "for i in range(0, 20, 2): x += i", 60),
    ("for_lista", L, "for v in l: pass", 60),
    ("for_tupla", "l = (1, 2, 3, 4, 5, 6, 7, 8)", "for v in l: pass", 60),
    ("for_texto", S, "for v in s: pass", 60),
    ("for_generador", I, "for v in gen(8): pass", 40),
    ("for_enumerate", L, "for j, v in enumerate(l): pass", 40),
    ("for_zip", L, "for j, v in zip(l, l): pass", 40),
    ("for_dict", D, "for j in d: pass", 60),
    ("for_items", D, "for j, v in d.items(): pass", 60),
    ("global_lee", I, "x = G", 300),
    ("global_lee3", I, "x = G; y = G; z = G", 300),
    ("llama0", I, "f0()", 200),
    ("llama1", I, "f1(a)", 200),
    ("llama2", I, "f2(a, b)", 200),
    ("llama_defecto", I, "f2(a)", 200),
    ("llama_nombre", I, "f2(a, b=c)", 200),
    ("llama4", I, "f4(a, b, c, a)", 200),
    ("llama_varargs", I, "fk(a, b, z=c)", 150),
    ("fib", I, "fib(7)", 8),
    ("lambda", "g = lambda v: v + 1", "g(3)", 200),
    ("cierre", "n = 0\ndef g():\n    nonlocal n\n    n += 1", "g()", 200),
    ("abs", I, "x = abs(a)", 200),
    ("len", L, "x = len(l)", 200),
    ("min_max", I, "x = min(a, b); y = max(a, b)", 150),
    ("int_float", F, "x = int(a)", 200),
    ("float_int", I, "x = float(a)", 200),
    ("round", F, "x = round(a)", 150),
    ("isinstance", I, "x = isinstance(a, int)", 200),
    ("sum", L, "x = sum(l)", 80),
    ("sorted", L, "x = sorted(l)", 30),
    ("ord_chr", S, "x = ord('a'); y = chr(98)", 150),
    ("bool", I, "x = bool(a)", 200),
    ("f_suma", F, "x = a + b", 200),
    ("f_suma3", F, "x = a + b - a + b", 150),
    ("f_producto", F, "x = a * b", 200),
    ("f_producto3", F, "x = a * b * a * b", 150),
    ("f_division", F, "x = a / b", 200),
    ("f_division3", F, "x = a / b / a / b", 150),
    ("f_entero", F, "x = a * n + n", 200),
    ("f_division_enteros", I, "x = a / b", 200),
    ("f_compara", F, "x = a < b; y = a > b", 200),
    ("f_potencia", F, "x = a ** 2.5", 60),
    ("f_potencia2", F, "x = a ** 2; y = b ** 2", 60),
    ("f_resto", F, "x = a % b; y = a // b", 100),
    ("f_negativo", F, "x = -a", 200),
    ("sin", F, "x = math.sin(b)", 80),
    ("sin_cos", F, "x = math.sin(b); y = math.cos(a)", 60),
    ("sqrt", F, "x = math.sqrt(a)", 80),
    ("log_exp", F, "x = math.log(a); y = math.exp(b)", 60),
    ("atan2", F, "x = math.atan2(a, b)", 60),
    ("lista_lee", L, "x = l[i]", 300),
    ("lista_lee3", L, "x = l[0]; y = l[i]; z = l[-1]", 200),
    ("lista_escribe", L, "l[i] = 4", 300),
    ("lista_escribe2", L, "l[i] = 4; l[0] = x", 300),
    ("lista_en_sitio", L, "l[i] += 1", 200),
    ("lista_nueva", I, "x = [1, 2, 3]", 150),
    ("lista_nueva8", I, "x = [1, 2, 3, 4, 5, 6, 7, 8]", 100),
    ("lista_append", "l = []", "l.append(1)", 200),
    ("lista_append2", "l = []\nk = 5", "l.append(k); l.append(k)", 150),
    ("lista_pop", L, "l.append(1); l.pop()", 150),
    ("lista_corte", L, "x = l[1:4]", 100),
    ("lista_in", L, "x = 9 in l", 150),
    ("lista_comp", L, "x = [v * 2 for v in l]", 40),
    ("lista_por", I, "x = [0] * 20", 80),
    ("intercambio", L, "l[0], l[1] = l[1], l[0]", 150),
    ("tupla", I, "x = (a, b)", 200),
    ("tupla4", I, "x = (a, b, c, a)", 150),
    ("desempaqueta", "t = (1, 2, 3)", "x, y, z = t", 200),
    ("bytearray_lee", "b = bytearray(16)", "x = b[3]", 200),
    ("bytearray_escribe", "b = bytearray(16)", "b[3] = 7", 200),
    ("bytearray_nuevo", I, "x = bytearray(32)", 100),
    ("bytes_nuevo", I, "x = bytes((1, 2, 3))", 80),
    ("dict_lee", D, "x = d['tres']", 200),
    ("dict_lee3", D, "x = d['uno']; y = d['dos']; z = d['cuatro']", 150),
    ("dict_variable", D, "x = d[k]", 200),
    ("dict_escribe", D, "d['dos'] = 5", 200),
    ("dict_entero", D, "x = q[17]; y = q[33]", 150),
    ("dict_get", D, "x = d.get('nada', 0)", 150),
    ("dict_in", D, "x = 'uno' in d", 200),
    ("dict_nuevo", I, "x = {'a': 1, 'b': 2}", 80),
    ("atributo", O, "x = o.x", 300),
    ("atributo3", O, "x = o.x; y = o.y; z = o.x", 200),
    ("atributo_escribe", O, "o.x = 4", 300),
    ("atributo_en_sitio", O, "o.x += 1", 200),
    ("atributo_clase", O, "x = o.k", 200),
    ("propiedad", O, "x = o.p", 100),
    ("metodo", O, "x = o.get()", 150),
    ("metodo1", O, "o.add(1)", 150),
    ("metodo_heredado", O, "h.add(1)", 150),
    ("super", O, "x = h.get()", 60),
    ("objeto", I, "x = A(5)", 60),
    ("objeto_vacio", I, "x = C()", 80),
    ("modulo", F, "x = math.pi", 200),
    ("texto_suma", S, "x = s + t", 100),
    ("texto_compara", S, "x = s == t; y = t == 'abc'", 150),
    ("texto_indice", S, "x = s[2]", 150),
    ("texto_corte", S, "x = s[2:6]", 100),
    ("texto_split", S, "x = s.split(' ')", 60),
    ("texto_join", S, "x = ','.join((s, t))", 60),
    ("texto_upper", S, "x = s.upper()", 60),
    ("texto_find", S, "x = s.find('mun')", 80),
    ("str_entero", S, "x = str(n)", 80),
    ("str_decimal", S, "x = str(z)", 30),
    ("int_texto", I, "x = int('1234')", 100),
    ("float_texto", I, "x = float('3.25')", 60),
    ("formato_d", S, "x = '%d' % n", 60),
    ("formato_f", S, "x = '%.2f' % z", 40),
    ("formato_2", S, "x = '%d %s' % (n, t)", 60),
    ("format", S, "x = '{} {}'.format(n, t)", 50),
    ("fstring", S, "x = f'{n} {t}'", 50),
    ("fstring_f", S, "x = f'{z:.1f}'", 40),
    ("hex", S, "x = hex(n)", 60),
    ("largo_suma", Z, "x = a + b", 80),
    ("largo_suma3", Z, "x = a + b + c", 60),
    ("largo_producto", Z, "x = a * b", 60),
    ("largo_producto2", Z, "x = (a * b) * (a * b)", 40),
    ("largo_division", Z, "x = a // c", 60),
    ("largo_resto", Z, "x = a % c", 60),
    ("largo_desplaza", Z, "x = a >> 20", 60),
    ("largo_compara", Z, "x = a > b", 100),
    ("largo_grande", "a = 1 << 3000\nb = a - 1", "x = a + b", 20),
    ("largo_grande2", "a = 1 << 800\nb = a - 1", "x = a * b", 10),
    ("excepcion", I, "try: thrower()\nexcept ValueError: x = 1", 60),
    ("try", I, "try: x = 1\nexcept ValueError: x = 2", 200),
    ("try_finally", I, "try: x = 1\nfinally: y = 2", 200),
    ("with", "class W:\n    def __enter__(self): return self\n    def __exit__(self, *a): pass\nw = W()", "with w: x = 1", 80),
    ("generador", "g = gen(100000)", "next(g)", 150),
    ("struct", "import struct", "x = struct.pack('<HB', 513, 7)", 60),
    ("ticks", I, "x = time.ticks_us()", 150),
    ("ticks_diff", I, "x = time.ticks_diff(a, b)", 150),
    ("reserva", I, "x = bytearray(200)", 60),
    ("recolecta", "l = [[i] for i in range(200)]", "gc.collect()", 3),
    ("recolecta2", "l = [[i, [i]] for i in range(800)]", "gc.collect()", 2),
    ("recolecta3", "l = bytearray(40000)", "gc.collect()", 3),
]

CHECK = [
    ("burbuja", "l = [(i * 7919) % 101 for i in range(60)]", "for i in range(60):\n    for j in range(0, 59 - i):\n        if l[j] > l[j + 1]:\n            l[j], l[j + 1] = l[j + 1], l[j]", 1),
    ("criba", "n = 400", "p = [True] * n\nfor i in range(2, 20):\n    if p[i]:\n        for j in range(i * i, n, i): p[j] = False\nx = sum(1 for v in p if v)", 1),
    ("media_movil", "h = [0] * 8\nk = 0", "k += 1\nh[k % 8] = (k * 37) % 1000\nx = sum(h) / len(h)\ny = x * 3.3 / 65535", 60),
    ("pid", "class P:\n    def __init__(self):\n        self.i = 0.0\n        self.e = 0.0\n    def paso(self, r, m):\n        e = r - m\n        self.i += e * 0.01\n        d = (e - self.e) / 0.01\n        self.e = e\n        s = 2.0 * e + 0.5 * self.i + 0.1 * d\n        return max(0, min(100, s))\np = P()\nm = 20.0", "m += p.paso(50.0, m) * 0.001", 40),
    ("termistor", "r = 21000", "v = r / 65535\nt = 10000 * v / (1 - v)\nx = 1 / (math.log(t / 10000) / 3950 + 1 / 298.15) - 273.15", 40),
    ("mandelbrot", "x = 0", "for a in range(6):\n    z = 0j\n    c = complex(a / 4 - 1, 0.3)\n    for i in range(10):\n        z = z * z + c", 2),
    ("texto_sensor", "t = 23.456\nh = 61", "x = 'T=%.1f C H=%d%%' % (t, h)\ny = f'{t:.2f};{h}'", 20),
    ("maquina_estados", "e = 'rojo'\nM = {'rojo': ('verde', 5), 'verde': ('ambar', 4), 'ambar': ('rojo', 1)}\nn = 0", "s, d = M[e]\nif d > 2: n += d\nelse: n -= 1\ne = s", 100),
    ("clases", "class Led:\n    def __init__(self, n):\n        self.n = n\n        self.on = False\n    def cambia(self):\n        self.on = not self.on\n        return self.on\nls = [Led(i) for i in range(4)]", "for q in ls:\n    if q.cambia(): q.n += 1", 30),
    ("bits_registro", "d = 0xA5", "v = 0\nfor i in range(8):\n    v = (v << 1) | ((d >> i) & 1)", 30),
    ("crc8", "b = b'electronica'", "c = 0\nfor v in b:\n    c ^= v\n    for _ in range(8):\n        c = ((c << 1) ^ 0x31) & 0xff if c & 0x80 else (c << 1) & 0xff", 3),
    ("palabras", "s = 'uno dos tres uno dos uno'", "d = {}\nfor w in s.split(): d[w] = d.get(w, 0) + 1", 10),
    ("seno_tabla", "x = 0", "l = [int(32767 * (1 + math.sin(2 * math.pi * i / 32))) for i in range(32)]", 1),
    ("fibonacci", "x = 0", "fib(10)", 1),
    ("reserva_larga", "x = 0", "l = [i * 0.5 for i in range(20)]", 600),
]
