# Port de MicroPython para el simulador: el intérprete corre como una corrutina (Asyncify) que
# se detiene cada vez que su reloj simulado alcanza el del circuito. Ver ../build.sh.
include $(TOP)/py/mkenv.mk
QSTR_DEFS = qstrdefsport.h
MICROPY_ROM_TEXT_COMPRESSION ?= 0
include $(TOP)/py/py.mk
include $(TOP)/extmod/extmod.mk

# make CFLAGS_EXTRA=-DELAB_STATS: cuenta lo que se cobra, para calibrar los costes (calibration/).
CC = emcc
LD = emcc
SIZE = true
INC += -I. -I$(TOP) -I$(BUILD)
CFLAGS += $(INC) -Wall -Wno-unused-function -std=gnu99 -O2 -DNDEBUG $(CFLAGS_EXTRA)

SRC_SHARED = $(addprefix shared/,\
	runtime/interrupt_char.c \
	runtime/stdout_helpers.c \
	runtime/pyexec.c \
	runtime/sys_stdio_mphal.c \
	readline/readline.c \
	timeutils/timeutils.c \
	)
SRC_C = main.c elab.c
SRC_QSTR += $(SRC_C) $(SRC_SHARED)
OBJ += $(PY_O)
OBJ += $(addprefix $(BUILD)/, $(SRC_SHARED:.c=.o))
OBJ += $(addprefix $(BUILD)/, $(SRC_C:.c=.o))

JSFLAGS = -O2 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node -sFILESYSTEM=0 -sINVOKE_RUN=0 \
	-sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=4MB -sSTACK_SIZE=256KB -sSUPPORT_LONGJMP=emscripten \
	-sASYNCIFY -sASYNCIFY_STACK_SIZE=65536 -sASYNCIFY_IMPORTS=elab_suspend \
	-sDYNAMIC_EXECUTION=0 \
	-sEXPORTED_FUNCTIONS=_malloc,_free,_elab_init,_elab_run,_elab_file,_elab_now,_elab_cost_table,_elab_wake,_elab_is_halted,_elab_set_target,_elab_event,_elab_stdin,_elab_debug_mode,_elab_breakpoint,_elab_breakpoints_clear \
	-sEXPORTED_RUNTIME_METHODS=HEAPU8,UTF8ToString,stringToUTF8,lengthBytesUTF8 \
	--js-library library.js

all: $(BUILD)/micropython.mjs

$(BUILD)/micropython.mjs: $(OBJ) library.js
	$(ECHO) "LINK $@"
	$(Q)emcc $(JSFLAGS) -o $@ $(OBJ)

include $(TOP)/py/mkrules.mk
