"""Ajusta el coste de cada bytecode y de cada operación interna a los tiempos medidos.

Lee medidas/stats.json y medidas/pico_*.txt y esp_*.txt, y escribe engine-costs.ts.
Mínimos cuadrados del error relativo con costes positivos. Un coste que casi no aparece en el corpus
queda cerca del valor medio de su clase en vez de tomar uno sin sentido.
"""
import json
import re
from pathlib import Path

import numpy as np

from corpus import CHECK, FIT

EVENTS = """NATIVE_CALL PYTHON_CALL RESUME ITER LOOKUP NEW_OBJECT MAP PROBE ALLOC ALLOC_BLOCK ALLOC_SCAN GC_NODE GC_MARK
GC_SWEEP FLOAT_ADD FLOAT_MUL FLOAT_DIV FLOAT_COMPARE FLOAT_POW FLOAT_FUNCTION FLOAT_FORMAT FLOAT_FORMAT_DIGIT LONG_OP LONG_DIGIT LONG_MUL
OBJECT_OP SUBSCRIPT EQUAL TEXT TEXT_CHAR NAME NAME_CHAR PARSE_NUMBER FLOAT_INT INT_FORMAT RAISE""".split()
WORK = Path(__file__).resolve().parent.parent / "medidas"
OUTPUT = WORK.parents[2] / "packages/arduino/src/micropython/engine-costs.ts"
N = 256 + len(EVENTS)
# Valores de partida, en instrucciones del procesador aproximadas.
PRIOR = dict(NATIVE_CALL=80, PYTHON_CALL=400, RESUME=150, ITER=60, LOOKUP=80, NEW_OBJECT=400, MAP=60, PROBE=15, ALLOC=150, ALLOC_BLOCK=15,
             ALLOC_SCAN=12, GC_NODE=60, GC_MARK=60, GC_SWEEP=10, FLOAT_ADD=100, FLOAT_MUL=80, FLOAT_DIV=100, FLOAT_COMPARE=60, FLOAT_POW=2000,
             FLOAT_FUNCTION=800, FLOAT_FORMAT=3000, FLOAT_FORMAT_DIGIT=600, LONG_OP=300, LONG_DIGIT=15, LONG_MUL=20, OBJECT_OP=60, SUBSCRIPT=80, EQUAL=40, TEXT=60,
             TEXT_CHAR=5, NAME=1000, NAME_CHAR=10, PARSE_NUMBER=600, FLOAT_INT=100, INT_FORMAT=300, RAISE=400)
OPCODE_PRIOR = 80
# Lo que tarda la placa real por cada unidad que da el emulador (ver README.md).
BOARDS = {"pico": ("pico", 1.05, 8.0), "esp32": ("esp", 1.2, 9.6)}


def measured(prefix):
    text = "".join(p.read_text() for p in sorted(WORK.glob(f"{prefix}_*.txt")))
    return {name: float(us) * 1000 for name, us in re.findall(r"@(\S+) ([\d.]+)", text)}


def fit(rows, target, prior, strength):
    """min |log(A w / t)|² + strength·|(w - prior)/prior|² con w ≥ 0, por descenso por coordenadas."""
    w = prior.copy()
    weight = np.ones(len(target))
    for _ in range(8):
        a = rows / target[:, None] * weight[:, None]
        q = a.T @ a + np.diag(strength / prior**2)
        b = a.T @ weight + strength / prior
        for _ in range(600):
            for i in range(len(w)):
                w[i] = max(0.0, w[i] + (b[i] - q[i] @ w) / q[i, i])
        # Quedarse a la mitad pesa como pasarse al doble.
        weight = 1 / np.clip(rows @ w / target, 0.2, 5)
    return w


stats = json.loads((WORK / "stats.json").read_text())
reps = {name: n for name, _, _, n in FIT + CHECK}
lines = []
for board, (prefix, scale, ns) in BOARDS.items():
    real = measured(prefix)
    counts = {name: np.array(stats[name][:N]) / reps[name] for name in stats}
    names = [name for name, *_ in FIT if name in real]
    rows = np.array([counts[n] for n in names])
    target = np.array([real[n] * scale for n in names])
    prior = np.array([OPCODE_PRIOR] * 256 + [PRIOR[e] for e in EVENTS]) * ns
    cost = fit(rows, target, prior, 0.0003)
    print(f"── {board}")
    old = 500 if board == "pico" else 300
    for title, group in (("ajuste", names), ("comprobación", [n for n, *_ in CHECK])):
        ratio = np.array([counts[n] @ cost / (real[n] * scale) for n in group])
        before = np.array([counts[n][:256].sum() * old / (real[n] * scale) for n in group])
        for label, r in (("antes", before), ("ahora", ratio)):
            err = np.exp(np.abs(np.log(r)))
            print(f"{title:13}{label}: mediana ×{np.median(err):.2f}, p90 ×{np.quantile(err, .9):.2f}, peor ×{err.max():.2f} ({group[int(err.argmax())]})")
        if title == "comprobación":
            for n, r, o in zip(group, ratio, before):
                print(f"   {n:16} real {real[n] * scale / 1000:8.1f} µs   ahora ×{r:.2f}   antes ×{o:.2f}")
        else:
            for i in np.argsort(-np.abs(np.log(ratio)))[:14]:
                print(f"   {group[i]:18} real {real[group[i]] * scale / 1000:8.1f} µs  ×{ratio[i]:.2f}")
    print("  ", {e: int(cost[256 + i]) for i, e in enumerate(EVENTS)})
    used = [i for i in range(256) if rows[:, i].any()]
    print("   por bytecode:", int(np.median(cost[used])), "ns")
    cells = [str(round(c)) for c in cost]
    lines.append(f"  {board}: [\n" + "".join("    " + ", ".join(cells[i:i + 16]) + ",\n" for i in range(0, N, 16)) + "  ],\n")
OUTPUT.write_text(
    "// Generado por engines-build/micropython/calibration/fit.py: no editar a mano.\n\n"
    "/** Nanosegundos de cada bytecode (0-255) y de cada operación interna, en el orden de port/mpconfigport.h. */\n"
    "export const ENGINE_COSTS = {\n" + "".join(lines) + "} as const satisfies Readonly<Record<string, readonly number[]>>;\n")
