#!/usr/bin/env bash
# Descarga las fuentes listadas en SOURCES a src/ y comprueba su SHA-256.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HERE/src"
grep -v '^#' "$HERE/SOURCES" | while read -r sum path; do
  [[ -n "$path" ]] || continue
  file="$HERE/src/$(basename "$path")"
  [[ -f "$file" ]] || curl -fsSL --proto =https --proto-redir =https -o "$file" "https://archive.ubuntu.com/ubuntu/pool/$path"
  echo "$sum  $file" | sha256sum -c --quiet - || { echo "SHA-256 distinto: $file" >&2; exit 1; }
done
echo "Fuentes verificadas en $HERE/src"
