/* global mergeInto, LibraryManager, Asyncify, Module */
// Puente con el anfitrión: Module.elab lo pone packages/arduino/src/micropython/vm.ts.
mergeInto(LibraryManager.library, {
  // Detiene el intérprete hasta que el anfitrión llame a la función recibida (de forma síncrona).
  elab_suspend: function () {
    return Asyncify.handleSleep(function (wakeUp) {
      Module['elab'].suspended(wakeUp);
    });
  },
  elab_host: function (op, a, b, c, d, wptr, wlen, rptr, rlen) {
    return Module['elab'].call(op, a, b, c, d, wptr, wlen, rptr, rlen);
  },
  elab_stdout: function (ptr, len) {
    Module['elab'].stdout(ptr, len);
  },
  elab_paused: function (ptr, len) {
    Module['elab'].paused(ptr, len);
  },
});
