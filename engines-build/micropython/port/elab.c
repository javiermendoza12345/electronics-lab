// Reloj simulado, espera cooperativa, eventos del hardware, depurador y módulo _elab.
//
// El intérprete solo avanza mientras su reloj va por detrás del objetivo que marca el
// anfitrión (el tiempo del circuito). Al alcanzarlo se suspende con Asyncify y devuelve el
// control; el anfitrión lo reanuda cuando el circuito ha avanzado.
#include <math.h>
#include <string.h>
#include <stdlib.h>
#include <emscripten.h>

#include "py/runtime.h"
#include "py/mphal.h"
#include "py/bc.h"
#include "py/objfun.h"
#include "py/objmodule.h"
#include "py/objtype.h"
#include "py/scope.h"
#include "py/stream.h"
#include "shared/runtime/interrupt_char.h"
#include "elab.h"

// ───────────────────────── Tiempo ─────────────────────────

// Nanosegundos que quedan antes de alcanzar el objetivo: los descuenta ELAB_CHARGE.
long long elab_budget;
static long long budget_start;
int elab_costs[ELAB_COSTS];
// Se está ejecutando un módulo que en la placa es de C (machine, network…): no cuesta por bytecode.
int elab_free = 1;
#ifdef ELAB_STATS
long long elab_counts[ELAB_COSTS];
EMSCRIPTEN_KEEPALIVE long long *elab_stats(void) { return elab_counts; }
#endif
static double base_us;       // hora al fijar el último presupuesto
static double target_us;     // hasta dónde puede avanzar
static double event_us;     // hora del suceso que lo despertó
static double wake_us;       // hora a la que quiere despertar (INFINITY: solo con un evento)
static bool woken;           // llegó un evento o un carácter durante la espera
static double console_char_us, console_empty_us;
static int console_buffer;
static double sleep_overhead_us;  // lo que sleep_us descuenta por el tiempo de su propia llamada
static bool inspecting;      // el depurador está leyendo variables: el tiempo no corre

#define EVENT_QUEUE 64
static int events[EVENT_QUEUE];
static int event_head, event_tail;

#define STDIN_SIZE 4096
static unsigned char stdin_buf[STDIN_SIZE];
static int stdin_head, stdin_tail;
static bool stdin_cr;

bool elab_reset_requested;

EMSCRIPTEN_KEEPALIVE double elab_now(void) {
    return base_us + (budget_start - elab_budget) * 1e-3;
}

static void set_now(double now) {
    base_us = now;
    double ns = ceil((target_us - now) * 1e3);
    elab_budget = budget_start = ns < 0 ? 0 : ns > 1e12 ? 1000000000000LL : (long long)ns;
}

// char_us y buffer: lo que tarda en salir un carácter de la consola y cuántos esperan su turno.
void elab_time_init(double char_us, int buffer, double sleep_overhead) {
    console_char_us = char_us;
    console_buffer = buffer;
    sleep_overhead_us = sleep_overhead;
}

// Tabla de costes de la placa, en ns: ELAB_COSTS enteros que rellena el anfitrión.
EMSCRIPTEN_KEEPALIVE int *elab_cost_table(void) {
    return elab_costs;
}

EMSCRIPTEN_KEEPALIVE void elab_set_target(double target) {
    double now = elab_now();
    target_us = target;
    set_now(now);
}

EMSCRIPTEN_KEEPALIVE double elab_wake(void) {
    return wake_us;
}

// `at`: hora del suceso.
EMSCRIPTEN_KEEPALIVE void elab_event(int id, double at) {
    if (!woken) {
        event_us = at;
    }
    int next = (event_head + 1) % EVENT_QUEUE;
    if (next != event_tail) {
        events[event_head] = id;
        event_head = next;
    }
    woken = true;
}

EMSCRIPTEN_KEEPALIVE void elab_stdin(int c, double at) {
    if (c == mp_interrupt_char) {
        mp_sched_keyboard_interrupt();
    } else {
        int next = (stdin_head + 1) % STDIN_SIZE;
        if (next != stdin_tail) {
            stdin_buf[stdin_head] = c;
            stdin_head = next;
        }
    }
    if (!woken) {
        event_us = at;
    }
    woken = true;
}

// Pasa los eventos del hardware (interrupciones de pin, temporizadores) al planificador.
static void drain_events(void) {
    mp_obj_t handler = MP_STATE_PORT(elab_handler);
    while (event_tail != event_head) {
        int id = events[event_tail];
        event_tail = (event_tail + 1) % EVENT_QUEUE;
        if (handler != MP_OBJ_NULL && handler != mp_const_none) {
            mp_sched_schedule(handler, MP_OBJ_NEW_SMALL_INT(id));
        }
    }
}

// Lo llama la máquina virtual cuando se acaba el presupuesto.
void elab_tick(void) {
    if (inspecting) {
        elab_budget = budget_start = 1000000000;
        return;
    }
    double now = elab_now();
    while (now >= target_us) {
        set_now(now);
        wake_us = now;
        elab_suspend();
    }
    set_now(now);
    drain_events();
}

// Espera hasta `until`; con `any`, también vuelve en cuanto llega un evento o un carácter.
static void wait_until(double until, bool any) {
    for (;;) {
        // Lo que ya ha ocurrido se atiende antes de dormirse.
        drain_events();
        bool handled = MP_STATE_VM(sched_state) == MP_SCHED_PENDING;
        mp_handle_pending(true);
        woken = false;
        double now = elab_now();
        if (now >= until || (any && handled)) {
            return;
        }
        if (until <= target_us) {
            set_now(until);
            return;
        }
        wake_us = until;
        elab_suspend();
        // Mientras dormía ha pasado el tiempo hasta el suceso, el nuevo objetivo o la hora de despertar.
        double end = target_us < until ? target_us : until;
        set_now(woken && event_us < end ? (event_us > now ? event_us : now) : end);
        if (any && woken) {
            drain_events();
            mp_handle_pending(true);
            return;
        }
    }
}

void elab_sleep_us(double us) {
    wait_until(elab_now() + us, false);
}

void elab_wait_event(int timeout_ms) {
    if (stdin_head != stdin_tail) {
        return;
    }
    // Como mucho 1 ms por vuelta: quien espera vuelve a comprobar su condición.
    wait_until(timeout_ms < 0 ? INFINITY : elab_now() + (timeout_ms > 1 ? 1000.0 : 1000.0 * timeout_ms), true);
}

mp_uint_t mp_hal_ticks_ms(void) { return (mp_uint_t)(uint64_t)(elab_now() / 1000); }
mp_uint_t mp_hal_ticks_us(void) { return (mp_uint_t)(uint64_t)elab_now(); }
mp_uint_t mp_hal_ticks_cpu(void) { return (mp_uint_t)(uint64_t)(elab_now() * 100); }
void mp_hal_delay_ms(mp_uint_t ms) { elab_sleep_us(ms * 1000.0); }
void mp_hal_delay_us(mp_uint_t us) { elab_sleep_us((double)us - sleep_overhead_us); }
// El reloj de calendario arranca siempre el 1 de enero de 2021, como una placa sin hora.
uint64_t mp_hal_time_ns(void) { return 1609459200000000000ULL + (uint64_t)(elab_now() * 1000); }
unsigned int elab_seed(void) { return 0x2545F491u ^ (unsigned int)(uint64_t)elab_now(); }

// Cobra aunque se esté en un módulo de C, y deja que el circuito se ponga al día.
static void elab_charge(int kind, int n) {
    elab_budget -= (long long)elab_costs[kind] * n;
    ELAB_COUNT(kind, n);
    if (elab_budget < 0) {
        elab_tick();
    }
}

// ───────────────────────── Consola ─────────────────────────

int mp_hal_stdin_rx_chr(void) {
    for (;;) {
        while (stdin_head == stdin_tail) {
            wait_until(INFINITY, true);
        }
        int c = stdin_buf[stdin_tail];
        stdin_tail = (stdin_tail + 1) % STDIN_SIZE;
        // El fin de línea llega como \n, \r o \r\n; el intérprete espera \r.
        bool after_cr = stdin_cr;
        stdin_cr = c == '\r';
        if (c == '\n') {
            if (after_cr) {
                continue;
            }
            return '\r';
        }
        return c;
    }
}

mp_uint_t mp_hal_stdout_tx_strn(const char *str, size_t len) {
    elab_charge(ELAB_CONSOLE, 1);
    elab_charge(ELAB_CONSOLE_CHAR, len);
    elab_stdout(str, len);
    // El texto sale desde un búfer: escribir solo espera cuando está lleno.
    double now = elab_now();
    console_empty_us = (console_empty_us > now ? console_empty_us : now) + len * console_char_us;
    elab_sleep_us(console_empty_us - now - console_buffer * console_char_us);
    return len;
}

uintptr_t mp_hal_stdio_poll(uintptr_t flags) {
    uintptr_t ret = 0;
    if ((flags & MP_STREAM_POLL_RD) && stdin_head != stdin_tail) {
        ret |= MP_STREAM_POLL_RD;
    }
    return ret | (flags & MP_STREAM_POLL_WR);
}

// ───────────────────────── Depurador ─────────────────────────

enum { RUN, STEP_INTO, STEP_OVER, STEP_OUT, PAUSE };

int elab_debugging;
#define MAX_LINE 8192
static unsigned char breakpoints[MAX_LINE / 8];
static int mode = RUN;
static int step_depth;
static bool halted;
static qstr main_file;           // «main.py»: solo se depura el programa del usuario

#define MAX_FRAMES 128
static mp_code_state_t *frames[MAX_FRAMES];
static struct { const byte *ip; size_t line; } last[MAX_FRAMES + 1];   // última posición de cada marco
static int depth;
static bool free_frames[MAX_FRAMES];

// Módulos escritos en Python aquí pero en C en la placa: su bytecode no cuesta tiempo.
static const char *const c_modules[] = { "machine.py", "network.py", "socket.py", "tls.py", "ssl.py", "_board.py" };
static qstr c_files[MP_ARRAY_SIZE(c_modules)];

static bool is_c_module(qstr file) {
    for (size_t i = 0; i < MP_ARRAY_SIZE(c_files); i++) {
        if (c_files[i] == file) {
            return true;
        }
    }
    return false;
}

// Nombres de las variables locales de cada función compilada, por dirección de su bytecode.
typedef struct { const byte *code; int n; struct { uint16_t num; uint8_t cell; qstr name; } *vars; } scope_names_t;
static scope_names_t *scopes;
static int n_scopes, cap_scopes;

void elab_scope(const byte *code, scope_t *s) {
    if (n_scopes == cap_scopes) {
        cap_scopes = cap_scopes ? 2 * cap_scopes : 32;
        scopes = realloc(scopes, cap_scopes * sizeof(*scopes));
    }
    scope_names_t *e = &scopes[n_scopes++];
    e->code = code;
    e->n = 0;
    e->vars = malloc(sizeof(*e->vars) * (s->id_info_len + 1));
    if (s->kind != SCOPE_FUNCTION && s->kind != SCOPE_LAMBDA) {
        return;
    }
    for (int i = 0; i < s->id_info_len; i++) {
        id_info_t *id = &s->id_info[i];
        if (id->kind == ID_INFO_KIND_LOCAL || id->kind == ID_INFO_KIND_CELL || id->kind == ID_INFO_KIND_FREE) {
            e->vars[e->n].num = id->local_num;
            e->vars[e->n].cell = id->kind != ID_INFO_KIND_LOCAL;
            e->vars[e->n].name = id->qst;
            e->n++;
        }
    }
}

static qstr source_file(const mp_obj_fun_bc_t *fun) {
    #if MICROPY_EMIT_BYTECODE_USES_QSTR_TABLE
    return fun->context->constants.qstr_table[0];
    #else
    return fun->context->constants.source_file;
    #endif
}

int elab_is_library(void *function) {
    return is_c_module(source_file(function));
}

void elab_frame_enter(mp_code_state_t *cs) {
    bool was_free = elab_free;
    elab_free = is_c_module(source_file(cs->fun_bc));
    if (elab_free && !was_free) {
        elab_budget -= elab_costs[ELAB_LIBRARY_CALL];
        ELAB_COUNT(ELAB_LIBRARY_CALL, 1);
    }
    if (depth < MAX_FRAMES) {
        frames[depth] = cs;
        free_frames[depth] = was_free;
    }
    depth++;
    last[depth < MAX_FRAMES ? depth : MAX_FRAMES].line = 0;
}

// Una excepción llega a este marco, quizá desde un import a medias.
void elab_frame_catch(mp_code_state_t *cs) {
    elab_free = is_c_module(source_file(cs->fun_bc));
}

void elab_frame_leave(mp_code_state_t *cs) {
    depth--;
    if (depth < MAX_FRAMES) {
        elab_free = free_frames[depth];
    }
}

void elab_debug_reset(void) {
    main_file = qstr_from_str("main.py");
    for (size_t i = 0; i < MP_ARRAY_SIZE(c_files); i++) {
        c_files[i] = qstr_from_str(c_modules[i]);
    }
    depth = 0;
    // Lo que pasa fuera de cualquier función de Python (compilar, la consola) no cuesta tiempo.
    elab_free = 1;
    for (int i = 0; i < n_scopes; i++) {
        free(scopes[i].vars);
    }
    n_scopes = 0;
    event_head = event_tail = 0;
}

EMSCRIPTEN_KEEPALIVE void elab_breakpoints_clear(void) {
    memset(breakpoints, 0, sizeof(breakpoints));
}

EMSCRIPTEN_KEEPALIVE void elab_breakpoint(int line) {
    if (line > 0 && line < MAX_LINE) {
        breakpoints[line >> 3] |= 1 << (line & 7);
    }
}

// -1 apaga el depurador; RUN…PAUSE eligen cómo seguir (y reanudan si estaba detenido).
EMSCRIPTEN_KEEPALIVE void elab_debug_mode(int m) {
    elab_debugging = m >= 0;
    mode = m < 0 ? RUN : m;
    step_depth = depth;
    if (m != PAUSE) {
        halted = false;
    }
}

// Archivo, función y línea del bytecode que va a ejecutar un marco.
static size_t frame_line(const mp_code_state_t *cs, qstr *file, qstr *name) {
    const byte *ip = cs->fun_bc->bytecode;
    MP_BC_PRELUDE_SIG_DECODE(ip);
    MP_BC_PRELUDE_SIZE_DECODE(ip);
    const byte *top = ip + n_info;
    size_t bc = cs->ip - (ip + n_info + n_cell);
    qstr block = mp_decode_uint_value(ip);
    for (size_t i = 0; i < 1 + n_pos_args + n_kwonly_args; ++i) {
        ip = mp_decode_uint_skip(ip);
    }
    #if MICROPY_EMIT_BYTECODE_USES_QSTR_TABLE
    *name = cs->fun_bc->context->constants.qstr_table[block];
    #else
    *name = block;
    #endif
    *file = source_file(cs->fun_bc);
    return mp_bytecode_get_source_line(ip, top, bc);
}

typedef struct { vstr_t *out; size_t left; } limited_t;

static void json_char(vstr_t *out, unsigned char c) {
    if (c == '"' || c == '\\') {
        vstr_add_char(out, '\\');
        vstr_add_char(out, c);
    } else if (c < 0x20) {
        vstr_printf(out, "\\u%04x", c);
    } else {
        vstr_add_byte(out, c);
    }
}

static void limited_strn(void *env, const char *str, size_t len) {
    limited_t *l = env;
    for (size_t i = 0; i < len && l->left > 0; i++) {
        // No se corta un carácter UTF-8 por la mitad.
        if (--l->left == 0) {
            vstr_add_str(l->out, "…");
            return;
        }
        json_char(l->out, str[i]);
    }
}

static void json_value(vstr_t *out, mp_obj_t value) {
    limited_t l = { out, 120 };
    mp_print_t print = { &l, limited_strn };
    vstr_add_char(out, '"');
    nlr_buf_t nlr;
    if (nlr_push(&nlr) == 0) {
        if (mp_obj_is_instance_type(mp_obj_get_type(value)) && !mp_obj_is_exception_instance(value)) {
            // Objetos de clases propias: sus atributos, sin ejecutar su __repr__.
            mp_obj_instance_t *self = MP_OBJ_TO_PTR(value);
            mp_printf(&print, "%s(", mp_obj_get_type_str(value));
            bool first = true;
            for (size_t i = 0; i < self->members.alloc; i++) {
                if (mp_map_slot_is_filled(&self->members, i)) {
                    mp_map_elem_t *e = &self->members.table[i];
                    mp_printf(&print, first ? "%q=" : ", %q=", MP_OBJ_QSTR_VALUE(e->key));
                    first = false;
                    if (mp_obj_is_instance_type(mp_obj_get_type(e->value))) {
                        mp_printf(&print, "<%s>", mp_obj_get_type_str(e->value));
                    } else {
                        mp_obj_print_helper(&print, e->value, PRINT_REPR);
                    }
                }
            }
            mp_print_str(&print, ")");
        } else {
            mp_obj_print_helper(&print, value, PRINT_REPR);
        }
        nlr_pop();
    }
    vstr_add_char(out, '"');
}

static void json_var(vstr_t *out, bool *first, qstr name, mp_obj_t value) {
    vstr_add_str(out, *first ? "{\"name\":\"" : ",{\"name\":\"");
    *first = false;
    vstr_add_str(out, qstr_str(name));
    vstr_printf(out, "\",\"type\":\"%s\",\"value\":", mp_obj_get_type_str(value));
    json_value(out, value);
    vstr_add_char(out, '}');
}

static bool is_data(mp_obj_t v) {
    return v != MP_OBJ_NULL && !mp_obj_is_type(v, &mp_type_module) && !mp_obj_is_type(v, &mp_type_type) && !mp_obj_is_callable(v);
}

static void report_pause(size_t line) {
    inspecting = true;
    double now = elab_now();
    // Se evita que imprimir un valor dispare el recolector con punteros a medio guardar.
    vstr_t out;
    vstr_init(&out, 1024);
    vstr_printf(&out, "{\"line\":%u,\"stack\":[", (unsigned)line);
    bool first = true;
    for (int i = (depth < MAX_FRAMES ? depth : MAX_FRAMES) - 1; i >= 0; i--) {
        qstr file, name;
        size_t l = frame_line(frames[i], &file, &name);
        if (file != main_file) {
            continue;
        }
        vstr_printf(&out, "%s{\"name\":\"%q\",\"line\":%u}", first ? "" : ",", name, (unsigned)l);
        first = false;
    }
    vstr_add_str(&out, "],\"locals\":[");
    first = true;
    mp_code_state_t *cs = depth <= MAX_FRAMES ? frames[depth - 1] : NULL;
    if (cs) {
        for (int i = n_scopes - 1; i >= 0; i--) {
            if (scopes[i].code != cs->fun_bc->bytecode) {
                continue;
            }
            mp_obj_t *fastn = &cs->state[cs->n_state - 1];
            for (int k = 0; k < scopes[i].n; k++) {
                mp_obj_t v = fastn[-(int)scopes[i].vars[k].num];
                if (scopes[i].vars[k].cell && v != MP_OBJ_NULL) {
                    v = mp_obj_cell_get(v);
                }
                if (v != MP_OBJ_NULL) {
                    json_var(&out, &first, scopes[i].vars[k].name, v);
                }
            }
            break;
        }
    }
    vstr_add_str(&out, "],\"globals\":[");
    first = true;
    if (cs) {
        mp_map_t *map = &cs->fun_bc->context->module.globals->map;
        for (size_t i = 0; i < map->alloc; i++) {
            if (!mp_map_slot_is_filled(map, i) || !mp_obj_is_qstr(map->table[i].key)) {
                continue;
            }
            qstr name = MP_OBJ_QSTR_VALUE(map->table[i].key);
            if (qstr_str(name)[0] == '_' || !is_data(map->table[i].value)) {
                continue;
            }
            json_var(&out, &first, name, map->table[i].value);
        }
    }
    vstr_add_str(&out, "]}");
    elab_paused(out.buf, out.len);
    vstr_clear(&out);
    set_now(now);
    inspecting = false;
}

// Antes de cada bytecode, solo con el depurador encendido.
void elab_trace(mp_code_state_t *cs) {
    if (inspecting) {
        return;
    }
    qstr file, name;
    size_t line = frame_line(cs, &file, &name);
    if (file != main_file) {
        return;
    }
    // Una línea «empieza» al cambiar de línea y al volver atrás en un bucle, pero no al volver
    // de una función a mitad de la línea que la llamó.
    int frame = depth < MAX_FRAMES ? depth : MAX_FRAMES;
    bool fresh = line != last[frame].line || cs->ip <= last[frame].ip;
    last[frame].line = line;
    last[frame].ip = cs->ip;
    if (!fresh) {
        return;
    }
    bool stop = line < MAX_LINE && (breakpoints[line >> 3] >> (line & 7)) & 1;
    switch (mode) {
        case STEP_INTO:
        case PAUSE:
            stop = true;
            break;
        case STEP_OVER:
            stop = stop || depth <= step_depth;
            break;
        case STEP_OUT:
            stop = stop || depth < step_depth;
            break;
        default:
            break;
    }
    if (!stop) {
        return;
    }
    halted = true;
    report_pause(line);
    double now = elab_now();
    while (halted) {
        wake_us = now;
        elab_suspend();
    }
    set_now(now);
}

EMSCRIPTEN_KEEPALIVE int elab_is_halted(void) {
    return halted;
}

// ───────────────────────── Módulo _elab ─────────────────────────

// Coste de una operación de hardware que no pasa por _elab.host (atender una interrupción).
static mp_obj_t mod_charge(mp_obj_t op) {
    elab_charge(ELAB_HOST + (mp_obj_get_int(op) & 63), 1);
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(mod_charge_obj, mod_charge);

static mp_obj_t mod_host(size_t n_args, const mp_obj_t *args) {
    double v[4] = { 0 };
    for (size_t i = 0; i < 4 && i + 1 < n_args; i++) {
        v[i] = mp_obj_get_float(args[i + 1]);
    }
    mp_buffer_info_t w = { 0 }, r = { 0 };
    if (n_args > 5 && args[5] != mp_const_none) {
        mp_get_buffer_raise(args[5], &w, MP_BUFFER_READ);
    }
    if (n_args > 6 && args[6] != mp_const_none) {
        mp_get_buffer_raise(args[6], &r, MP_BUFFER_WRITE);
    }
    int op = mp_obj_get_int(args[0]);
    // La operación ocurre al final de su tiempo; si eso queda más allá del intervalo en curso, el
    // circuito se pone al día antes de que el pin cambie o se lea.
    elab_charge(ELAB_HOST + (op & 63), 1);
    double result = elab_host(op, v[0], v[1], v[2], v[3], w.buf, w.len, r.buf, r.len);
    return mp_obj_new_int_from_ll((long long)result);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(mod_host_obj, 1, 7, mod_host);

static mp_obj_t mod_on_event(mp_obj_t handler) {
    MP_STATE_PORT(elab_handler) = handler;
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(mod_on_event_obj, mod_on_event);

static mp_obj_t mod_sleep_us(mp_obj_t us) {
    elab_sleep_us(mp_obj_get_float(us));
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(mod_sleep_us_obj, mod_sleep_us);

// Espera un evento (o un carácter) como mucho `us` microsegundos.
static mp_obj_t mod_wait(mp_obj_t us) {
    wait_until(elab_now() + mp_obj_get_float(us), true);
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(mod_wait_obj, mod_wait);

static mp_obj_t mod_now(void) {
    return mp_obj_new_float(elab_now());
}
static MP_DEFINE_CONST_FUN_OBJ_0(mod_now_obj, mod_now);

static mp_obj_t mod_reset(void) {
    elab_reset_requested = true;
    mp_raise_type(&mp_type_SystemExit);
}
static MP_DEFINE_CONST_FUN_OBJ_0(mod_reset_obj, mod_reset);

static const mp_rom_map_elem_t elab_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR__elab) },
    { MP_ROM_QSTR(MP_QSTR_host), MP_ROM_PTR(&mod_host_obj) },
    { MP_ROM_QSTR(MP_QSTR_charge), MP_ROM_PTR(&mod_charge_obj) },
    { MP_ROM_QSTR(MP_QSTR_on_event), MP_ROM_PTR(&mod_on_event_obj) },
    { MP_ROM_QSTR(MP_QSTR_sleep_us), MP_ROM_PTR(&mod_sleep_us_obj) },
    { MP_ROM_QSTR(MP_QSTR_wait), MP_ROM_PTR(&mod_wait_obj) },
    { MP_ROM_QSTR(MP_QSTR_now), MP_ROM_PTR(&mod_now_obj) },
    { MP_ROM_QSTR(MP_QSTR_reset), MP_ROM_PTR(&mod_reset_obj) },
};
static MP_DEFINE_CONST_DICT(elab_globals, elab_globals_table);
const mp_obj_module_t elab_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&elab_globals,
};
MP_REGISTER_MODULE(MP_QSTR__elab, elab_module);
MP_REGISTER_ROOT_POINTER(mp_obj_t elab_handler);
