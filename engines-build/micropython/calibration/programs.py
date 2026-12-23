"""Escribe los programas del corpus, en tandas que caben en la memoria de una placa.
En medidas/placa van los que miden el tiempo; en medidas/simulador, los que lo marcan con _elab.host(63)."""
from pathlib import Path

from corpus import CHECK, CLASSES, FIT


def indent(text, n):
    return "\n".join(" " * n + line for line in text.split("\n"))


def bench(name, setup, body, n, mark):
    return (f"def bench():\n{indent(setup, 4)}\n    gc.collect()\n    t0 = {mark}\n    for _ in range({n}):\n{indent(body, 8)}\n"
            f"    t1 = {mark}\n    print('@{name}', time.ticks_diff(t1, t0) / {n})\nbench()\n")


def write(folder, extra, mark):
    out = Path(__file__).resolve().parent.parent / "medidas" / folder
    out.mkdir(parents=True, exist_ok=True)
    head = "import time, math, gc\nT = time.ticks_us\n" + extra + CLASSES
    items = FIT + CHECK
    for i in range(0, len(items), 12):
        (out / f"{i // 12:02d}.py").write_text(head + "".join(bench(*item, mark) for item in items[i:i + 12]))


write("placa", "", "T()")
write("simulador", "import _elab\nH = _elab.host\n", "H(63) or 0")
