// Arranque del intérprete, archivos en memoria y recolector de basura.
#include <stdlib.h>
#include <string.h>
#include <emscripten.h>
#include <emscripten/stack.h>

#include "py/builtin.h"
#include "py/compile.h"
#include "py/gc.h"
#include "py/mperrno.h"
#include "py/mphal.h"
#include "py/objstr.h"
#include "py/runtime.h"
#include "py/stackctrl.h"
#include "shared/runtime/pyexec.h"
#include "elab.h"

typedef struct { char *name; char *data; size_t len; } file_t;
static file_t files[24];
static int n_files;
static char *heap;
static size_t heap_size;
extern mp_obj_str_t mp_sys_platform_obj;

// Añade un módulo .py (nombre y texto en memoria de malloc, que pasa a ser suya).
EMSCRIPTEN_KEEPALIVE void elab_file(char *name, char *data, size_t len) {
    if (n_files < (int)MP_ARRAY_SIZE(files)) {
        files[n_files++] = (file_t) { name, data, len };
    }
}

static file_t *find_file(const char *name) {
    for (int i = 0; i < n_files; i++) {
        if (strcmp(files[i].name, name) == 0) {
            return &files[i];
        }
    }
    return NULL;
}

mp_import_stat_t mp_import_stat(const char *path) {
    if (find_file(path)) {
        return MP_IMPORT_STAT_FILE;
    }
    // Un paquete (asyncio) son los archivos cuyo nombre empieza por «paquete/».
    size_t len = strlen(path);
    for (int i = 0; i < n_files; i++) {
        if (strncmp(files[i].name, path, len) == 0 && files[i].name[len] == '/') {
            return MP_IMPORT_STAT_DIR;
        }
    }
    return MP_IMPORT_STAT_NO_EXIST;
}

mp_lexer_t *mp_lexer_new_from_file(qstr filename) {
    file_t *f = find_file(qstr_str(filename));
    if (!f) {
        mp_raise_OSError(MP_ENOENT);
    }
    return mp_lexer_new_from_str_len(filename, f->data, f->len, 0);
}

mp_obj_t mp_builtin_open(size_t n_args, const mp_obj_t *args, mp_map_t *kwargs) {
    mp_raise_msg(&mp_type_OSError, MP_ERROR_TEXT("open(): the simulator has no file system"));
}
MP_DEFINE_CONST_FUN_OBJ_KW(mp_builtin_open_obj, 1, mp_builtin_open);

static void scan(void *begin, void *end) {
    gc_collect_root((void **)begin, (void **)end - (void **)begin);
}

void gc_collect(void) {
    gc_collect_start();
    emscripten_scan_stack(scan);
    gc_collect_end();
}

// platform: texto de sys.platform. El resto, en elab_time_init.
EMSCRIPTEN_KEEPALIVE void elab_init(size_t heap_bytes, char *platform, double char_us, int buffer, double sleep_overhead) {
    elab_time_init(char_us, buffer, sleep_overhead);
    heap_size = heap_bytes;
    heap = malloc(heap_bytes);
    size_t len = strlen(platform);
    mp_sys_platform_obj.data = (const byte *)platform;
    mp_sys_platform_obj.len = len;
    mp_sys_platform_obj.hash = qstr_compute_hash((const byte *)platform, len);
}

// Bucle de la placa: main.py y, cuando termina, la consola interactiva (REPL). No vuelve.
EMSCRIPTEN_KEEPALIVE void elab_run(void) {
    for (;;) {
        mp_stack_ctrl_init();
        mp_stack_set_limit(192 * 1024);
        gc_init(heap, heap + heap_size);
        mp_init();
        elab_debug_reset();
        elab_reset_requested = false;
        elab_host(ELAB_OP_RESET, 0, 0, 0, 0, NULL, 0, NULL, 0);
        pyexec_file_if_exists("main.py");
        while (!elab_reset_requested && pyexec_friendly_repl() == 0) {
        }
        if (!elab_reset_requested) {
            mp_hal_stdout_tx_str("MPY: soft reboot\r\n");
        }
        gc_sweep_all();
        mp_deinit();
        // Un reinicio tarda: así un bucle de reinicios no bloquea al simulador.
        elab_sleep_us(50000);
    }
}

int main(void) {
    return 0;
}

void nlr_jump_fail(void *val) {
    abort();
}

void MP_NORETURN __fatal_error(const char *msg) {
    abort();
}
