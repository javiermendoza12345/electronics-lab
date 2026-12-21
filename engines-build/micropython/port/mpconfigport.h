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

// Enganches de patches/vm.c: reloj simulado (cada bytecode cuesta un tiempo) y depurador.
struct _mp_code_state_t;
extern int elab_budget;
extern int elab_debugging;
void elab_tick(void);
void elab_trace(struct _mp_code_state_t *code_state);
void elab_frame_enter(struct _mp_code_state_t *code_state);
void elab_frame_leave(struct _mp_code_state_t *code_state);
