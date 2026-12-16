"""Escribe manifest.json del sysroot: bibliotecas, sus cabeceras y su archivo .a."""
import json, os, sys

tsv, root = sys.argv[1], sys.argv[2]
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
