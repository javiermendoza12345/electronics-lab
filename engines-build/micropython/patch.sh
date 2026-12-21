#!/usr/bin/env bash
# Enganches en el intérprete (vm.c, emitbc.c y modsys.c): cobrar tiempo por bytecode, seguir la
# pila de llamadas conocer los nombres de las variables locales
# y poder elegir sys.platform al arrancar. Uso: patch.sh <fuentes>
set -euo pipefail
cd "$1"
python3 - <<'PY'
import re
p = 'py/vm.c'
s = open(p).read()
def sub(old, new, count=1):
    global s
    assert s.count(old) >= 1, old
    s = s.replace(old, new) if count == 0 else s.replace(old, new, count)
sub('#define TRACE(ip)\n', '#define TRACE(ip) do { code_state->ip = ip; if (--elab_budget < 0) { code_state->sp = sp; elab_tick(); } if (elab_debugging) { code_state->sp = sp; elab_trace(code_state); } } while (0)\n')
sub('#define FRAME_ENTER()\n', '#define FRAME_ENTER() elab_frame_enter(code_state)\n')
sub('#define FRAME_LEAVE()\n', '#define FRAME_LEAVE() elab_frame_leave(code_state)\n')
open(p, 'w').write(s)
p = 'py/modsys.c'
s = open(p).read()
sub('static const MP_DEFINE_STR_OBJ(mp_sys_platform_obj', 'MP_DEFINE_STR_OBJ(mp_sys_platform_obj')
open(p, 'w').write(s)
p = 'py/emitbc.c'
s = open(p).read()
sub('        // Bytecode is finalised, assign it to the raw code object.\n',
    '        // Electronics Lab: nombres de las variables locales para el depurador.\n'
    '        extern void elab_scope(const byte *code, struct _scope_t *scope);\n'
    '        elab_scope(emit->code_base, emit->scope);\n\n'
    '        // Bytecode is finalised, assign it to the raw code object.\n')
open(p, 'w').write(s)
PY
