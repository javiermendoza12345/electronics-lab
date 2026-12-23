/** Nombres de C++ para las variables y funciones que se crean con bloques. */

/** Palabras de C++, del núcleo de Arduino y de avr-libc que no se pueden volver a declarar. */
const RESERVED = new Set(
  (
    'alignas alignof and and_eq asm auto bitand bitor bool break case catch char char16_t char32_t class compl const const_cast constexpr continue decltype default delete do double dynamic_cast else enum explicit export extern false final float for friend goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq override private protected public register reinterpret_cast return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor xor_eq ' +
    'setup loop main init yield serialEvent serialEventRun pinMode digitalWrite digitalRead analogRead analogWrite analogReference millis micros delay delayMicroseconds pulseIn pulseInLong shiftIn shiftOut tone noTone attachInterrupt detachInterrupt interrupts noInterrupts map constrain min max abs round radians degrees sq random randomSeed bit bitRead bitWrite bitSet bitClear bitToggle lowByte highByte word makeWord byte boolean cli sei isSpace isDigit isAlpha ' +
    'sin cos tan asin acos atan atan2 sqrt cbrt hypot square exp log log10 pow fmod floor ceil trunc fabs modf ldexp frexp copysign signbit isnan isinf isfinite fma fmax fmin fdim lround lrint j0 j1 jn y0 y1 yn gamma ' +
    'abort atexit exit atoi atol atof atoll bsearch qsort calloc malloc realloc free div ldiv labs rand rand_r srand strtod strtol strtoul itoa ltoa utoa ultoa dtostrf dtostre ' +
    'index rindex memcpy memset memmove memcmp memchr memccpy strcat strchr strcmp strcpy strlen strncat strncmp strncpy strrchr strstr strtok strdup strsep strrev strlwr strupr ffs ffsl ' +
    'printf sprintf snprintf sscanf scanf puts putc putchar getc getchar fopen fclose fprintf fputs fgets fread fwrite stdin stdout stderr ' +
    'lcd time date size_t uint8_t int8_t uint16_t int16_t uint32_t int32_t uint64_t int64_t interrupt signal naked ' +
    'distanciaCm recienPulsado moverMotor limitar'
  ).split(' '),
);

/** «Contraseña nº 2» → `contrasena_n_2`. */
export function identifier(name: string): string {
  let id = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  // En mayúsculas podría ser un registro o una macro (PORTB, HIGH, A0).
  if (id === id.toUpperCase()) id = id.toLowerCase();
  if (id === '') return 'dato';
  return /^\d/.test(id) ? `v${id}` : id;
}

/** Reparte nombres sin repetir ninguno. */
export class NamePool {
  private readonly used = new Set<string>();
  private readonly byKey = new Map<string, string>();

  /** Nombre de algo concreto (una variable, una función): siempre el mismo para la misma clave. */
  of(key: string, wanted: string): string {
    const known = this.byKey.get(key);
    if (known) return known;
    const id = this.fresh(identifier(wanted));
    this.byKey.set(key, id);
    return id;
  }

  fresh(base: string): string {
    let id = base;
    for (let n = 2; RESERVED.has(id) || this.used.has(id); n++) id = `${base}${n}`;
    this.used.add(id);
    return id;
  }
}
