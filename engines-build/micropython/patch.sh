#!/usr/bin/env bash
# Enganches en el intérprete: cobrar el tiempo de cada bytecode y de cada operación interna
# (ELAB_CHARGE, ver port/mpconfigport.h), seguir la pila de llamadas, conocer los nombres de las
# variables locales y poder elegir sys.platform al arrancar. Uso: patch.sh <fuentes>
set -euo pipefail
cd "$1"
python3 - <<'PY'
import re


def patch(path, *subs):
    s = open(path).read()
    for old, new in subs:
        assert s.count(old) == 1, (path, s.count(old), old)
        s = s.replace(old, new)
    open(path, 'w').write(s)


def enter(path, *functions):
    """Cobra al entrar en una función: (principio de su definición, coste)."""
    s = open(path).read()
    for name, charge in functions:
        assert s.count(name) == 1, (path, s.count(name), name)
        at = s.index('{\n', s.index(name)) + 2
        s = s[:at] + '    ' + charge + '\n' + s[at:]
    open(path, 'w').write(s)


patch('py/vm.c',
    ('#define TRACE(ip)\n', '#define TRACE(ip) do { code_state->ip = ip; ELAB_CHARGE(*ip, 1); if (elab_budget < 0) { code_state->sp = sp; elab_tick(); } if (elab_debugging) { code_state->sp = sp; elab_trace(code_state); } } while (0)\n'),
    ('exception_handler:\n', 'exception_handler:\n            elab_frame_catch(code_state);\n'),
    ('#define FRAME_ENTER()\n', '#define FRAME_ENTER() elab_frame_enter(code_state)\n'),
    ('#define FRAME_LEAVE()\n', '#define FRAME_LEAVE() elab_frame_leave(code_state)\n'))
patch('py/modsys.c', ('static const MP_DEFINE_STR_OBJ(mp_sys_platform_obj', 'MP_DEFINE_STR_OBJ(mp_sys_platform_obj'))
patch('py/emitbc.c', ('        // Bytecode is finalised, assign it to the raw code object.\n',
    '        // Electronics Lab: nombres de las variables locales para el depurador.\n'
    '        extern void elab_scope(const byte *code, struct _scope_t *scope);\n'
    '        elab_scope(emit->code_base, emit->scope);\n\n'
    '        // Bytecode is finalised, assign it to the raw code object.\n'))

# Las bibliotecas vienen compiladas en el firmware: importarlas no cuesta el tiempo de compilar.
patch('py/builtinimport.c', ('    mp_parse_compile_execute(lex, MP_PARSE_FILE_INPUT, mod_globals, mod_globals);\n',
    '    int free = elab_free;\n    elab_free = 1;\n    mp_parse_compile_execute(lex, MP_PARSE_FILE_INPUT, mod_globals, mod_globals);\n    elab_free = free;\n'))

# Llamadas
enter('py/objfun.c',
    *((f'static mp_obj_t fun_builtin_{n}_call(', 'ELAB_CHARGE(ELAB_NATIVE_CALL, 1);') for n in ('0', '1', '2', '3', 'var')),
    ('static mp_obj_t fun_bc_call(', 'if (!elab_is_library(self_in)) {\n        ELAB_CHARGE(ELAB_PYTHON_CALL, 1);\n    }'))
enter('py/objgenerator.c', ('mp_vm_return_kind_t mp_obj_gen_resume(', 'ELAB_CHARGE(ELAB_RESUME, 1);'))
enter('py/runtime.c', ('mp_obj_t mp_iternext(mp_obj_t', 'ELAB_CHARGE(ELAB_ITER, 1);'))
patch('py/runtime.c', ('generic_binary_op:\n', 'generic_binary_op:\n    ELAB_CHARGE(ELAB_OBJECT_OP, 1);\n'))
enter('py/obj.c',
    ('mp_obj_t mp_obj_subscr(', 'ELAB_CHARGE(ELAB_SUBSCRIPT, 1);'),
    ('mp_obj_t mp_obj_equal_not_equal(', 'ELAB_CHARGE(ELAB_EQUAL, 1);'))
patch('py/objtype.c', ('        DEBUG_printf("mp_obj_class_lookup: Looking up %s in %s\\n"', '        ELAB_CHARGE(ELAB_LOOKUP, 1);\n        DEBUG_printf("mp_obj_class_lookup: Looking up %s in %s\\n"'))
enter('py/objtype.c', ('static mp_obj_t mp_obj_instance_make_new(', 'ELAB_CHARGE(ELAB_NEW_OBJECT, 1);'))
enter('py/nlrsetjmp.c', ('void nlr_jump(', 'ELAB_CHARGE(ELAB_RAISE, 1);'))

# Las clases de los módulos que en la placa son de C se marcan al crearlas: buscar en ellas no
# cuesta como en una clase de Python (la llamada ya cobra ELAB_LIBRARY_CALL).
patch('py/objtype.c',
    ('static void mp_obj_class_lookup(struct class_lookup_data *lookup, const mp_obj_type_t *type) {\n',
     '#define ELAB_TYPE_FLAG_LIBRARY (0x8000)\n'
     'static void class_lookup(struct class_lookup_data *lookup, const mp_obj_type_t *type);\n\n'
     'static void mp_obj_class_lookup(struct class_lookup_data *lookup, const mp_obj_type_t *type) {\n'
     '    int free = elab_free;\n'
     '    elab_free = free || (type->flags & ELAB_TYPE_FLAG_LIBRARY);\n'
     '    class_lookup(lookup, type);\n'
     '    elab_free = free;\n'
     '}\n\n'
     'static void class_lookup(struct class_lookup_data *lookup, const mp_obj_type_t *type) {\n'),
    ('    o->flags = base_flags;\n', '    o->flags = base_flags | (elab_free ? ELAB_TYPE_FLAG_LIBRARY : 0);\n'),
    ('    // Note: This is fast-path\'ed in the VM for the MP_BC_LOAD_ATTR operation.\n    mp_map_elem_t *elem = mp_map_lookup(&self->members, MP_OBJ_NEW_QSTR(attr), MP_MAP_LOOKUP);\n',
     '    // Note: This is fast-path\'ed in the VM for the MP_BC_LOAD_ATTR operation.\n'
     '    int free = elab_free;\n'
     '    elab_free = free || (self->base.type->flags & ELAB_TYPE_FLAG_LIBRARY);\n'
     '    mp_map_elem_t *elem = mp_map_lookup(&self->members, MP_OBJ_NEW_QSTR(attr), MP_MAP_LOOKUP);\n'
     '    elab_free = free;\n'))

# Diccionarios
patch('py/map.c',
    ('    // Work out if we can compare just pointers\n', '    ELAB_CHARGE(ELAB_MAP, 1);\n    // Work out if we can compare just pointers\n'),
    ('top = &map->table[map->used]; elem < top; elem++) {\n', 'top = &map->table[map->used]; elem < top; elem++) {\n            ELAB_CHARGE(ELAB_PROBE, 1);\n'),
    ('        mp_map_elem_t *slot = &map->table[pos];\n        if (slot->key == MP_OBJ_NULL) {\n            // found NULL slot, so index is not in table\n            if (lookup_kind == MP_MAP_LOOKUP_ADD_IF_NOT_FOUND) {\n                map->used += 1;',
     '        ELAB_CHARGE(ELAB_PROBE, 1);\n        mp_map_elem_t *slot = &map->table[pos];\n        if (slot->key == MP_OBJ_NULL) {\n            // found NULL slot, so index is not in table\n            if (lookup_kind == MP_MAP_LOOKUP_ADD_IF_NOT_FOUND) {\n                map->used += 1;'))

# Memoria
patch('py/gc.c',
    ('    // get starting and end blocks, both inclusive\n    end_block = i;\n',
     '    ELAB_CHARGE(ELAB_ALLOC, 1);\n    ELAB_CHARGE(ELAB_ALLOC_BLOCK, n_blocks);\n    ELAB_CHARGE(ELAB_ALLOC_SCAN, i / BLOCKS_PER_ATB - area->gc_last_free_atb_index);\n'
     '    // get starting and end blocks, both inclusive\n    end_block = i;\n'),
    ("        // check this block's children\n", "        ELAB_CHARGE(ELAB_GC_NODE, 1);\n        ELAB_CHARGE(ELAB_GC_MARK, n_blocks);\n        // check this block's children\n"))
enter('py/gc.c', ('void gc_collect_end(', 'ELAB_CHARGE(ELAB_GC_SWEEP, MP_STATE_MEM(area).gc_last_used_block);'))

# Decimales
s = open('py/objfloat.c').read()
at = s.index('mp_obj_t mp_obj_float_binary_op(')
head, body = s[:at], s[at:]
for case, kind in (('ADD', 'ADD'), ('SUBTRACT', 'ADD'), ('MULTIPLY', 'MUL'), ('FLOOR_DIVIDE', 'DIV'), ('TRUE_DIVIDE', 'DIV'), ('MODULO', 'DIV'), ('POWER', 'POW')):
    old = f'        case MP_BINARY_OP_INPLACE_{case}:\n'
    assert body.count(old) == 1, old
    # Elevar al cuadrado es una multiplicación.
    kind = 'rhs_val == 2 ? ELAB_FLOAT_MUL : ELAB_FLOAT_POW' if kind == 'POW' else f'ELAB_FLOAT_{kind}'
    body = body.replace(old, old + f'            ELAB_CHARGE({kind}, 1);\n')
for case in ('LESS', 'MORE', 'EQUAL', 'LESS_EQUAL', 'MORE_EQUAL'):
    old = f'        case MP_BINARY_OP_{case}:\n'
    assert body.count(old) == 1, old
    body = body.replace(old, old + '            ELAB_CHARGE(ELAB_FLOAT_COMPARE, 1);\n')
open('py/objfloat.c', 'w').write(head + body)
enter('py/modmath.c',
    ('static mp_obj_t math_generic_1(', 'ELAB_CHARGE(ELAB_FLOAT_FUNCTION, 1);'),
    ('static mp_obj_t math_generic_2(', 'ELAB_CHARGE(ELAB_FLOAT_FUNCTION, 1);'))
enter('py/formatfloat.c', ('int mp_format_float(', 'ELAB_CHARGE(ELAB_FLOAT_FORMAT, 1);\n    // Las placas usan decimales de 32 bits: no pasan de 7 cifras.\n    ELAB_CHARGE(ELAB_FLOAT_FORMAT_DIGIT, prec < 0 || prec > 7 ? 7 : prec);'))

# Enteros largos
enter('py/objint_mpz.c', ('mp_obj_t mp_obj_int_binary_op(', 'ELAB_CHARGE(ELAB_LONG_OP, 1);'))
s = open('py/mpz.c').read()
for name in ('mpn_shl', 'mpn_shr', 'mpn_add', 'mpn_sub', 'mpn_and', 'mpn_and_neg', 'mpn_or', 'mpn_or_neg', 'mpn_xor', 'mpn_xor_neg', 'mpn_mul_dig_add_dig', 'mpn_mul', 'mpn_div'):
    charge = {'mpn_mul': 'LONG_MUL, (long long)jlen * klen', 'mpn_div': 'LONG_MUL, (long long)*num_len * den_len', 'mpn_mul_dig_add_dig': 'LONG_DIGIT, ilen'}.get(name)
    def add(m):
        n = charge or ('LONG_DIGIT, jlen' if 'jlen' in m.group(0) else 'LONG_DIGIT, klen')
        return m.group(0) + f'    ELAB_CHARGE(ELAB_{n});\n'
    s, n = re.subn(rf'^static (?:size_t|void) {name}\([^{{;]*\{{\n', add, s, flags=re.M)
    assert n >= 1, name
open('py/mpz.c', 'w').write(s)

# Texto
patch('py/vstr.c', ('void vstr_add_strn(vstr_t *vstr, const char *str, size_t len) {\n', 'void vstr_add_strn(vstr_t *vstr, const char *str, size_t len) {\n    ELAB_CHARGE(ELAB_TEXT, 1);\n    ELAB_CHARGE(ELAB_TEXT_CHAR, len);\n'))
enter('py/objstr.c', ('mp_obj_t mp_obj_new_str_copy(const mp_obj_type_t *type, const byte *data, size_t len)', 'ELAB_CHARGE(ELAB_TEXT, 1);\n    ELAB_CHARGE(ELAB_TEXT_CHAR, len);'))
enter('py/qstr.c', ('qstr qstr_find_strn(const char *str, size_t str_len)', 'ELAB_CHARGE(ELAB_NAME, 1);\n    ELAB_CHARGE(ELAB_NAME_CHAR, str_len);'))
enter('py/parsenum.c',
    ('mp_obj_t mp_parse_num_integer(', 'ELAB_CHARGE(ELAB_PARSE_NUMBER, 1);'),
    ('mp_obj_t mp_parse_num_float(', 'ELAB_CHARGE(ELAB_PARSE_NUMBER, 1);'))
enter('py/objint.c',
    ('mp_obj_t mp_obj_new_int_from_float(', 'ELAB_CHARGE(ELAB_FLOAT_INT, 1);'),
    ('char *mp_obj_int_formatted(', 'ELAB_CHARGE(ELAB_INT_FORMAT, 1);'))
PY
