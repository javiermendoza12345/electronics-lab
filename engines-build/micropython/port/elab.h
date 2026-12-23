#ifndef ELAB_H
#define ELAB_H
#include "py/obj.h"

// Funciones del anfitrión (library.js).
extern void elab_suspend(void);
extern double elab_host(int op, double a, double b, double c, double d, const void *wptr, size_t wlen, void *rptr, size_t rlen);
extern void elab_stdout(const char *str, size_t len);
extern void elab_paused(const char *json, size_t len);

enum { ELAB_OP_RESET = 0 };

void elab_time_init(double char_us, int buffer, double sleep_overhead);
double elab_now(void);
void elab_sleep_us(double us);
void elab_debug_reset(void);
extern bool elab_reset_requested;
#endif
