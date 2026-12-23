// Configuración de MicroPython para el simulador (equivale a la de una placa con las
// funciones «extra»: enteros largos, coma flotante, planificador, asyncio, json, re, struct…).
#include <stdint.h>
#include <alloca.h>

#define MICROPY_CONFIG_ROM_LEVEL (MICROPY_CONFIG_ROM_LEVEL_EXTRA_FEATURES)
#define MICROPY_ENABLE_COMPILER (1)
#define MICROPY_ENABLE_GC (1)
#define MICROPY_ALLOC_PATH_MAX (128)
#define MICROPY_STACK_CHECK (1)
#define MICROPY_KBD_EXCEPTION (1)
#define MICROPY_LONGINT_IMPL (MICROPY_LONGINT_IMPL_MPZ)
#define MICROPY_FLOAT_IMPL (MICROPY_FLOAT_IMPL_DOUBLE)
#define MICROPY_USE_INTERNAL_ERRNO (1)
#define MICROPY_USE_INTERNAL_PRINTF (0)
#define MICROPY_SCHEDULER_DEPTH (32)
#define MICROPY_ENABLE_SOURCE_LINE (1)
#define MICROPY_HELPER_REPL (1)
#define MICROPY_REPL_AUTO_INDENT (0)
#define MICROPY_READLINE_HISTORY_SIZE (8)
// Sin sistema de archivos: los módulos .py salen de una tabla en memoria (main.c).
#define MICROPY_VFS (0)
#define MICROPY_READER_VFS (0)
#define MICROPY_ENABLE_EXTERNAL_IMPORT (1)
#define MICROPY_PY_SYS_PLATFORM "elab"
#define MICROPY_PY_SYS_STDFILES (1)
#define MICROPY_PY_SYS_STDIO_BUFFER (1)
#define MICROPY_PY_SELECT (1)
#define MICROPY_PY_MACHINE (0)
#define MICROPY_PY_FRAMEBUF (1)
#define MICROPY_PY_OS (0)
#define MICROPY_PY_ONEWIRE (0)
#define MICROPY_PY_RANDOM_SEED_INIT_FUNC (elab_seed())
#define MICROPY_EPOCH_IS_1970 (1)
#define MICROPY_PY_TIME (1)
#define MICROPY_PY_TIME_GMTIME_LOCALTIME_MKTIME (1)
#define MICROPY_PY_TIME_TIME_TIME_NS (1)
#define MICROPY_PY_TIME_INCLUDEFILE "modtime_elab.h"

unsigned int elab_seed(void);
void elab_wait_event(int timeout_ms);
#define MICROPY_INTERNAL_WFE(timeout_ms) elab_wait_event(timeout_ms)

typedef int mp_int_t;
typedef unsigned mp_uint_t;
typedef long mp_off_t;
#define MP_SSIZE_MAX (0x7fffffff)
#define MICROPY_HW_BOARD_NAME "Electronics Lab"
#define MICROPY_HW_MCU_NAME "simulador"
#define MP_STATE_PORT MP_STATE_VM

// Enganches de patch.sh: reloj simulado y depurador. Cada bytecode y cada operación interna del
// intérprete (memoria, decimales, enteros largos…) descuenta su coste, en ns, del presupuesto. Los
// costes de cada placa los pone el anfitrión (packages/arduino/src/micropython/costs.ts).
struct _mp_code_state_t;
enum {
    // Un coste por cada valor posible del primer byte de un bytecode, y detrás los sucesos. El
    // orden es el de EVENTS en costs.ts.
    ELAB_EVENTS = 256,
    ELAB_NATIVE_CALL = ELAB_EVENTS, // llamada a una función de C
    ELAB_PYTHON_CALL,   // llamada a una función de Python
    ELAB_RESUME,        // reanudar un generador o una corrutina
    ELAB_ITER,          // siguiente elemento de un iterador que no es range
    ELAB_LOOKUP,        // búsqueda de un nombre en una clase
    ELAB_NEW_OBJECT,    // crear un objeto de una clase de Python
    ELAB_MAP,           // búsqueda en un diccionario que no está en la caché
    ELAB_PROBE,         // cada casilla que mira
    ELAB_ALLOC,         // reservar memoria
    ELAB_ALLOC_BLOCK,   // cada bloque de 16 bytes reservado
    ELAB_ALLOC_SCAN,    // cada byte de la tabla de bloques que mira buscando un hueco
    ELAB_GC_NODE,       // recolector: cada objeto vivo
    ELAB_GC_MARK,       // recolector: cada bloque vivo
    ELAB_GC_SWEEP,      // recolector: cada bloque del montón
    ELAB_FLOAT_ADD,
    ELAB_FLOAT_MUL,
    ELAB_FLOAT_DIV,
    ELAB_FLOAT_COMPARE,
    ELAB_FLOAT_POW,
    ELAB_FLOAT_FUNCTION, // seno, raíz, logaritmo…
    ELAB_FLOAT_FORMAT,  // pasar un decimal a texto
    ELAB_FLOAT_FORMAT_DIGIT, // cada cifra
    ELAB_LONG_OP,       // operación con enteros largos
    ELAB_LONG_DIGIT,    // cada cifra de 16 bits que recorre
    ELAB_LONG_MUL,      // cada producto de dos cifras
    ELAB_OBJECT_OP,     // operación entre objetos que no son enteros cortos
    ELAB_SUBSCRIPT,     // leer o escribir con [] en algo que no es una lista o una tupla
    ELAB_EQUAL,         // comparar dos objetos
    ELAB_TEXT,          // cada trozo de texto que se escribe
    ELAB_TEXT_CHAR,     // cada carácter
    ELAB_NAME,          // buscar un texto entre los nombres que ya conoce el intérprete
    ELAB_NAME_CHAR,     // cada carácter
    ELAB_PARSE_NUMBER,  // pasar un texto a número
    ELAB_FLOAT_INT,     // pasar un decimal a entero
    ELAB_INT_FORMAT,    // pasar un entero a texto
    ELAB_RAISE,         // lanzar una excepción
    ELAB_LIBRARY_CALL,  // función de machine, network o socket: en la placa es de C
    ELAB_HOST,          // operaciones de hardware (64): una por cada número de _elab.host
    ELAB_CONSOLE = ELAB_HOST + 64, // cada escritura en la consola
    ELAB_CONSOLE_CHAR,  // cada carácter
    ELAB_COSTS
};
extern long long elab_budget;
extern int elab_costs[ELAB_COSTS];
extern int elab_free;
extern int elab_debugging;
#ifdef ELAB_STATS
extern long long elab_counts[ELAB_COSTS];
#define ELAB_COUNT(kind, n) (elab_counts[kind] += (n))
#else
#define ELAB_COUNT(kind, n) (void)0
#endif
// Dentro de los módulos que en la placa son de C (elab_free) no se cobra el trabajo del intérprete.
#define ELAB_CHARGE(kind, n) do { if (!elab_free) { elab_budget -= (long long)elab_costs[kind] * (n); ELAB_COUNT(kind, n); } } while (0)
void elab_tick(void);
int elab_is_library(void *function);
void elab_trace(struct _mp_code_state_t *code_state);
void elab_frame_enter(struct _mp_code_state_t *code_state);
void elab_frame_catch(struct _mp_code_state_t *code_state);
void elab_frame_leave(struct _mp_code_state_t *code_state);
