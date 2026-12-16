"""Escribe manifest.json del sysroot: bibliotecas, sus cabeceras y su archivo .a."""
import json, os, sys, tempfile

# Carpeta de trabajo de assets.sh (fija, ver allí); no se aceptan rutas por argumento.
WORK = os.path.join(tempfile.gettempdir(), "elab-avr-gcc-assets")
tsv = os.path.join(WORK, "libraries.tsv")
root = os.path.join(WORK, "sysroot")
libs = []
for line in open(tsv, encoding="utf-8"):
    name, version, license, origin, deps = line.rstrip("\n").split("\t")
    d = os.path.join(root, "arduino", "libraries", name)
    headers = sorted(
        os.path.relpath(os.path.join(p, f), d) for p, _, fs in os.walk(d) for f in fs if f.endswith(".h")
    )
    archive = f"lib{name}.a"
    libs.append({
        "name": name,
        "version": version,
        "license": license,
        "source": origin,
        "headers": headers,
        "archive": archive if os.path.exists(os.path.join(d, archive)) else None,
        "depends": deps.split() if deps else [],
    })
json.dump({"format": 1, "core": "ArduinoCore-avr 1.8.6", "compiler": "avr-gcc 7.3.0", "libraries": libs},
          sys.stdout, ensure_ascii=False, indent=1)
