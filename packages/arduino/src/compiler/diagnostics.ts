/** Mensajes del compilador y del enlazador, con una explicación en español para los más habituales. */

export interface CompileDiagnostic {
  readonly severity: 'error' | 'warning' | 'note';
  /** Línea y columna en el sketch (desde 1); 0 si el mensaje no apunta a una línea (enlazador). */
  readonly line: number;
  readonly column: number;
  /** Mensaje original del compilador (en inglés, como en el IDE de Arduino). */
  readonly message: string;
  /** Explicación para principiantes, si se reconoce el mensaje. */
  readonly hint?: string;
}

const LOCATED = /^(.+?):(\d+):(?:(\d+):)? (fatal error|error|warning|note): (.*)$/;

interface ChipLimits {
  readonly name: string;
  readonly flash: string;
  readonly ram: string;
}

const CHIPS = {
  atmega328p: { name: 'ATmega328P', flash: '32 KB', ram: '2 KB' },
  attiny85: { name: 'ATtiny85', flash: '8 KB', ram: '512 bytes' },
} as const;

interface Hint {
  readonly test: RegExp;
  readonly text: (m: RegExpExecArray, chip: ChipLimits) => string;
}

const q = (s: string | undefined) => `«${s ?? ''}»`;

const HINTS: readonly Hint[] = [
  { test: /expected ';' before/, text: () => 'Falta un punto y coma (;) al final de la instrucción anterior.' },
  { test: /expected '\}' at end of input/, text: () => 'Falta cerrar una llave «}»: cuenta las llaves que abres y las que cierras.' },
  { test: /expected '\)' before/, text: () => 'Falta cerrar un paréntesis «)».' },
  { test: /expected (?:unqualified-id|declaration) before '\}'/, text: () => 'Sobra una llave «}» o falta abrir una antes.' },
  { test: /expected primary-expression before '(.+?)'/, text: (m) => `Falta un valor o una variable antes de ${q(m[1])}.` },
  {
    test: /'([^']+)' was not declared in this scope/,
    text: (m) =>
      `${q(m[1])} no existe en esta parte del programa: revisa que esté bien escrito (las mayúsculas cuentan), que la variable esté declarada antes de usarla o que hayas incluido su biblioteca.`,
  },
  { test: /'([^']+)' does not name a type/, text: (m) => `${q(m[1])} no es un tipo conocido: ¿está mal escrito o falta un #include de su biblioteca?` },
  { test: /redefinition of '(.+?)'/, text: (m) => `${q(m[1])} está definido dos veces.` },
  { test: /too few arguments to function '(.+?)'/, text: (m) => `Faltan argumentos al llamar a ${q(m[1])}.` },
  { test: /too many arguments to function '(.+?)'/, text: (m) => `Sobran argumentos al llamar a ${q(m[1])}.` },
  { test: /no matching function for call to '(.+?)'/, text: (m) => `No hay ninguna versión de ${q(m[1])} que acepte esos argumentos: revisa su número y su tipo.` },
  { test: /invalid conversion from '(.+?)' to '(.+?)'/, text: (m) => `No se puede usar un ${q(m[1])} donde se espera un ${q(m[2])}.` },
  { test: /lvalue required as left operand of assignment/, text: () => 'Solo se puede asignar (=) a una variable. ¿Querías comparar con «==»?' },
  { test: /assignment of read-only variable '(.+?)'/, text: (m) => `${q(m[1])} es constante (const): no se puede cambiar.` },
  { test: /'([^']+)' was not declared/, text: (m) => `${q(m[1])} no está declarado.` },
  { test: /stray '\\(\d+)' in program/, text: () => 'Hay un carácter raro (comillas tipográficas, tildes...) fuera de un texto: escríbelo de nuevo con el teclado.' },
  { test: /missing terminating (["']) character/, text: () => 'Un texto o carácter no está cerrado: falta la comilla final.' },
  { test: /undefined reference to `(.+?)'/, text: (m) => `Se usa ${q(m[1])}, pero no está definida en ningún sitio.` },
  { test: /(?:region `?text'? overflowed|will not fit in region `?text'?)/, text: (_, c) => `El programa no cabe en la memoria flash del ${c.name} (${c.flash}).` },
  { test: /(?:region `?data'? overflowed|will not fit in region `?data'?)/, text: (_, c) => `Las variables no caben en la RAM del ${c.name} (${c.ram}).` },
  { test: /control reaches end of non-void function/, text: () => 'La función debe devolver un valor con «return» en todos los casos.' },
];

export function hintFor(message: string, mcu: keyof typeof CHIPS = 'atmega328p'): string | undefined {
  if (mcu === 'attiny85' && /'Serial' was not declared/.test(message)) {
    return 'El ATtiny85 no tiene puerto serie: incluye SoftwareSerial.h y crea uno con dos pines, por ejemplo SoftwareSerial Serial(3, 4).';
  }
  for (const h of HINTS) {
    const m = h.test.exec(message);
    if (m) return h.text(m, CHIPS[mcu]);
  }
  return undefined;
}

/**
 * Convierte la salida de cc1plus o ld en diagnósticos. Solo se conservan los mensajes del
 * sketch (`fileName`); los de cabeceras de bibliotecas se atribuyen a la línea 0.
 */
export function parseDiagnostics(output: string, fileName = 'sketch.ino', mcu: keyof typeof CHIPS = 'atmega328p'): CompileDiagnostic[] {
  const out: CompileDiagnostic[] = [];
  for (const raw of output.split('\n')) {
    const line = raw.trimEnd();
    const m = LOCATED.exec(line);
    if (m) {
      const [, file = '', ln = '0', col = '0', sev = 'error', msg = ''] = m;
      const ours = file === fileName || file.endsWith(`/${fileName}`);
      const severity = sev === 'fatal error' ? 'error' : (sev as CompileDiagnostic['severity']);
      const message = ours ? msg : `${file.replace(/^\/sysroot\/arduino\/(?:libraries\/)?/, '')}:${ln}: ${msg}`;
      let hint = hintFor(msg, mcu);
      const missing = /^(.+?): No such file or directory$/.exec(msg);
      if (missing) hint = `No se encuentra ${q(missing[1])}: esa biblioteca no está disponible en el navegador o el nombre está mal escrito.`;
      out.push({ severity, line: ours ? Number(ln) : 0, column: ours ? Number(col) : 0, message, ...(hint ? { hint } : {}) });
      continue;
    }
    // Enlazador: «sketch.o: In function `loop':» y «(.text.loop+0x2): undefined reference to `f'».
    const ld = /(undefined reference to `.+?'|region `?\w+'? overflowed by \d+ bytes|will not fit in region `?\w+'?|multiple definition of `.+?')/.exec(line);
    if (ld?.[1]) {
      const message = ld[1];
      if (out.some((d) => d.message === message)) continue;
      const hint = hintFor(message, mcu) ?? (message.startsWith('multiple definition') ? 'Hay dos definiciones con el mismo nombre.' : undefined);
      out.push({ severity: 'error', line: 0, column: 0, message, ...(hint ? { hint } : {}) });
    }
  }
  return out;
}
