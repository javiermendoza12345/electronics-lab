#!/usr/bin/env bash
# Descarga las fuentes de MicroPython (SOURCES), comprueba su SHA-256 y aplica patch.sh.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$HERE/src" && mkdir -p "$HERE/src"
grep -v '^#' "$HERE/SOURCES" | while read -r sum path; do
  [[ -n "$path" ]] || continue
  file="$HERE/src/$(basename "$path")"
  curl -fsSL --proto =https --proto-redir =https -o "$file" "https://archive.ubuntu.com/ubuntu/pool/$path"
  echo "$sum  $file" | sha256sum -c --quiet - || { echo "SHA-256 distinto: $file" >&2; exit 1; }
  tar -xf "$file" -C "$HERE/src" --strip-components=1
  rm "$file"
done
"$HERE/patch.sh" "$HERE/src"
