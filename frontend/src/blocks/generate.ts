import { t } from '../app/i18n';
import { NamePool } from './names';
import { LOOP_BLOCK, SETUP_BLOCK, type BlockState, type WorkspaceState } from './state';

/**
 * Traduce los bloques a un sketch de Arduino. Trabaja sobre el JSON guardado, sin la
 * biblioteca de dibujo, y no depende del idioma de la interfaz: el mismo programa da siempre
 * el mismo código.
 *
 * Los bloques no tienen tipos, pero C++ sí. El tipo de cada variable se deduce de lo que se
 * guarda en ella (bool, long o float), y una cuenta que no cabría en los 16 bits de un `int`
 * se hace en 32: `analogRead(A0) * 5000L` en vez del resultado negativo que daría sin la L.
 */

export interface Generated {
  readonly code: string;
  /** Cosas que compilan pero no harán lo que se espera. */
  readonly warnings: readonly string[];
}

/** De más estrecho a más ancho; `int` tiene 16 bits en estas placas. */
type NumType = 'bool' | 'int' | 'long' | 'float';
const WIDTH: Readonly<Record<NumType, number>> = { bool: 0, int: 1, long: 2, float: 3 };
const wider = (a: NumType, b: NumType): NumType => (WIDTH[a] >= WIDTH[b] ? a : b);

/** Precedencia de los operadores de C++, de la que más une a la que menos. */
const P = { atom: 0, unary: 2, mul: 3, add: 4, relational: 6, equality: 7, and: 11, or: 12, none: 99 } as const;

interface Expr {
  readonly code: string;
  readonly prec: number;
  readonly type: NumType | 'text';
  /** Valores posibles, para saber si una cuenta se sale de 16 bits. */
  readonly lo: number;
  readonly hi: number;
  /** Número escrito tal cual en el bloque. */
  readonly literal?: number;
}

const INT_MAX = 32_767;
const LONG_MAX = 2_147_483_647;
const fitsInt = (lo: number, hi: number): boolean => lo >= -INT_MAX - 1 && hi <= INT_MAX;

const RANGE: Readonly<Record<NumType, readonly [number, number]>> = {
  bool: [0, 1],
  int: [-INT_MAX - 1, INT_MAX],
  long: [-LONG_MAX - 1, LONG_MAX],
  float: [-Infinity, Infinity],
};

const atom = (code: string, type: NumType, lo = RANGE[type][0], hi = RANGE[type][1]): Expr => ({ code, prec: P.atom, type, lo, hi });

function literal(n: number): Expr {
  const whole = Number.isInteger(n) && Math.abs(n) <= LONG_MAX;
  const type: NumType = !whole ? 'float' : fitsInt(n, n) ? 'int' : 'long';
  const text = String(n);
  return { code: Number.isInteger(n) && !whole && !text.includes('e') ? `${text}.0` : text, prec: n < 0 ? P.unary : P.atom, type, lo: n, hi: n, literal: n };
}

const wrap = (e: Expr, max: number): string => (e.prec > max ? `(${e.code})` : e.code);

const toFloat = (e: Expr): string => (e.literal !== undefined && Number.isInteger(e.literal) ? `${e.code}.0` : `(float)${wrap(e, P.unary)}`);

function arithmetic(op: string, a: Expr, b: Expr): Expr {
  if (op === 'POWER') return power(a, b);
  if (op === 'DIVIDE') {
    // Como en Scratch, 5 / 2 son 2,5: en C++ la división de enteros quita los decimales.
    const real = a.type === 'float' || b.type === 'float';
    return { code: `${real ? wrap(a, P.mul) : toFloat(a)} / ${wrap(b, P.mul - 1)}`, prec: P.mul, type: 'float', lo: -Infinity, hi: Infinity };
  }
  const [sign, prec] = op === 'MULTIPLY' ? (['*', P.mul] as const) : op === 'MINUS' ? (['-', P.add] as const) : (['+', P.add] as const);
  const corners = op === 'MULTIPLY' ? [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi] : op === 'MINUS' ? [a.lo - b.hi, a.hi - b.lo] : [a.lo + b.lo, a.hi + b.hi];
  let left = wrap(a, prec);
  let right = wrap(b, prec - 1);
  let type = wider(wider(a.type as NumType, b.type as NumType), 'int');
  if (type === 'float') return { code: `${left} ${sign} ${right}`, prec, type, lo: -Infinity, hi: Infinity };
  const lo = Math.max(Math.min(...corners), -LONG_MAX - 1);
  const hi = Math.min(Math.max(...corners), LONG_MAX);
  if (type === 'int' && !fitsInt(lo, hi)) {
    type = 'long';
    if (b.literal !== undefined) right = b.literal < 0 ? `(${b.code}L)` : `${b.code}L`;
    else if (a.literal !== undefined) left = `${a.code}L`;
    else left = `(long)${wrap(a, P.unary)}`;
  }
  return { code: `${left} ${sign} ${right}`, prec, type, lo, hi };
}

function power(a: Expr, b: Expr): Expr {
  const call = `pow(${a.code}, ${b.code})`;
  // pow() trabaja con decimales: 10² da 99,99…, que al guardarse en un entero sería 99.
  if (a.type !== 'float' && b.literal !== undefined && Number.isInteger(b.literal) && b.literal >= 0) return atom(`round(${call})`, 'long');
  return atom(call, 'float');
}

const COMPARE: Readonly<Record<string, readonly [string, number]>> = {
  EQ: ['==', P.equality],
  NEQ: ['!=', P.equality],
  LT: ['<', P.relational],
  LTE: ['<=', P.relational],
  GT: ['>', P.relational],
  GTE: ['>=', P.relational],
};

/** Colores de la tira de LED, en rojo, verde y azul. */
const COLORS: Readonly<Record<string, string>> = {
  red: '255, 0, 0',
  orange: '255, 90, 0',
  yellow: '255, 200, 0',
  green: '0, 255, 0',
  cyan: '0, 255, 255',
  blue: '0, 0, 255',
  purple: '150, 0, 255',
  pink: '255, 40, 120',
  white: '255, 255, 255',
  off: '0, 0, 0',
};

const HELPERS = {
  distance: `// Distancia en centímetros medida con un HC-SR04 (999 si no llega el eco).
float distanciaCm(uint8_t trig, uint8_t echo) {
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  unsigned long eco = pulseIn(echo, HIGH, 30000UL);
  return eco == 0 ? 999 : eco / 58.0;
}`,
  justPressed: `// true solo en el momento en que se aprieta el pulsador (entre el pin y GND).
bool recienPulsado(uint8_t pin) {
  static bool antes[NUM_DIGITAL_PINS];
  bool ahora = digitalRead(pin) == LOW;
  bool nuevo = ahora && !antes[pin];
  if (ahora != antes[pin]) delay(20);  // Espera a que el contacto deje de rebotar.
  antes[pin] = ahora;
  return nuevo;
}`,
  motor: `// Motor con puente H (L298N): velocidad de -255 (atrás) a 255 (adelante); 0 lo para.
void moverMotor(uint8_t en, uint8_t in1, uint8_t in2, int velocidad) {
  velocidad = constrain(velocidad, -255, 255);
  digitalWrite(in1, velocidad > 0 ? HIGH : LOW);
  digitalWrite(in2, velocidad < 0 ? HIGH : LOW);
  analogWrite(en, abs(velocidad));
}`,
  clamp: `float limitar(float valor, float minimo, float maximo) {
  return valor < minimo ? minimo : valor > maximo ? maximo : valor;
}`,
} as const;

type PinMode = 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP';
/** Usos de un pin que chocan entre sí. */
type PinUse = 'out' | 'in' | 'pwm' | 'servo' | 'tone';

/** Tipos deducidos en la pasada anterior: de las variables y de lo que devuelven las funciones. */
type Types = ReadonlyMap<string, NumType>;

const extra = (b: BlockState): Record<string, unknown> => (typeof b.extraState === 'object' && b.extraState !== null ? (b.extraState as Record<string, unknown>) : {});
const functionKey = (name: string): string => `f:${name.trim().toLowerCase()}`;
const quote = (text: string): string =>
  `"${text
    .replace(/[\\"]/g, '\\$&')
    .replace(/\n/g, '\\n')
    .replace(/\p{Cc}/gu, ' ')}"`;

/** El HD44780 de la LCD solo tiene ASCII y unos pocos signos: «°» es el 0xDF y los acentos se quitan. */
const lcdQuote = (text: string): string =>
  quote(text.normalize('NFD').replace(/\p{M}/gu, ''))
    .replace(/°(?=[0-9A-Fa-f])/g, '\\xDF""')
    .replace(/°/g, '\\xDF')
    .replace(/[^\x20-\x7e]/g, '?');

class Pass {
  readonly learned = new Map<string, NumType>();
  readonly warnings = new Set<string>();
  private readonly names = new NamePool();
  private readonly includes = new Set<string>();
  private readonly objects = new Map<string, string>();
  private readonly helpers = new Set<keyof typeof HELPERS>();
  private readonly pinModes = new Map<string, PinMode>();
  private readonly pinUses = new Map<string, Set<PinUse>>();
  private readonly begin = new Map<string, readonly string[]>();
  private readonly globals = new Set<string>();
  /** Parámetros de la función que se está escribiendo. */
  private params: ReadonlySet<string> = new Set();
  private returning: string | null = null;
  private readonly varNames: ReadonlyMap<string, string>;
  private readonly functions: ReadonlyMap<string, BlockState>;
  private lcdAddress = '0x27';
  private readonly stripLength = new Map<string, number>();

  constructor(
    private readonly state: WorkspaceState,
    private readonly types: Types,
  ) {
    this.varNames = new Map((state.variables ?? []).map((v) => [v.id, v.name]));
    const defs = (state.blocks?.blocks ?? []).filter((b) => b.type === 'procedures_defnoreturn' || b.type === 'procedures_defreturn');
    this.functions = new Map(defs.map((b) => [functionKey(field(b, 'NAME')), b]));
  }

  run(): string {
    const top = this.state.blocks?.blocks ?? [];
    // Los nombres se reparten en el orden en que se crearon, no según dónde se usen.
    for (const [id, name] of this.varNames) this.names.of(`v:${id}`, name);
    for (const [key, def] of this.functions) this.names.of(key, field(def, 'NAME'));
    this.readSettings(top);
    const functions = [...this.functions].map(([key, def]) => this.functionCode(key, def));
    const body = (type: string) => top.filter((b) => b.type === type && !isDisabled(b)).flatMap((b) => [...comment(b), ...this.statements(b, 'DO')]);
    const setup = body(SETUP_BLOCK);
    const loop = body(LOOP_BLOCK);
    this.checkPins();

    const modes = [...this.pinModes].map(([pin, mode]) => `pinMode(${pin}, ${mode});`);
    const start = [...this.begin.values()].flat();
    const sections = [
      '// Programa hecho con bloques en Electronics Lab.',
      [...this.includes].map((h) => `#include <${h}>`).join('\n'),
      [...this.objects.values()].join('\n'),
      [...this.globals].map((id) => this.declaration(id)).join('\n'),
      ...[...this.helpers].map((h) => HELPERS[h]),
      ...functions,
      block('void setup()', [...modes, ...start, ...setup]),
      block('void loop()', loop),
    ];
    return `${sections.filter((s) => s !== '').join('\n\n')}\n`;
  }

  private declaration(id: string): string {
    const type = this.varType(id);
    return `${type} ${this.varName(id)} = ${type === 'bool' ? 'false' : '0'};`;
  }

  /** La dirección de la LCD y el largo de las tiras valen para todo el programa, estén donde estén. */
  private readSettings(blocks: readonly BlockState[]): void {
    for (const b of allBlocks(blocks)) {
      if (b.type === 'elab_lcd_address') this.lcdAddress = field(b, 'ADDRESS') || '0x27';
      if (b.type === 'elab_strip_length') this.stripLength.set(field(b, 'PIN'), Math.min(200, Math.max(1, Math.round(Number(b.fields?.['COUNT'])) || 8)));
    }
  }

  // --- Variables y funciones ---

  private varName(id: string): string {
    return this.names.of(`v:${id}`, this.varNames.get(id) ?? 'dato');
  }

  private varType(id: string): NumType {
    const known = this.types.get(`v:${id}`);
    return known === undefined || known === 'int' ? 'long' : known;
  }

  private learn(key: string, type: NumType): void {
    const before = this.learned.get(key);
    this.learned.set(key, before === undefined ? type : wider(before, type));
  }

  private assign(b: BlockState, value: Expr | null): string {
    const id = variableId(b);
    if (!this.params.has(id)) this.globals.add(id);
    if (value) this.learn(`v:${id}`, value.type as NumType);
    return this.varName(id);
  }

  private functionCode(key: string, def: BlockState): string {
    const params = paramList(def);
    this.params = new Set(params.map((p) => p.id));
    this.returning = def.type === 'procedures_defreturn' ? key : null;
    const lines = this.statements(def, 'STACK');
    if (this.returning) lines.push(`return ${this.returned(def, 'RETURN').code};`);
    const result = this.returning ? this.returnType(key) : 'void';
    const args = params.map((p) => `${this.varType(p.id)} ${this.varName(p.id)}`).join(', ');
    this.params = new Set();
    this.returning = null;
    return [...comment(def), block(`${result} ${this.names.of(key, field(def, 'NAME'))}(${args})`, lines)].join('\n');
  }

  private returned(b: BlockState, input: string): Expr {
    const e = this.number(b, input);
    if (this.returning) this.learn(this.returning, e.type as NumType);
    return e;
  }

  private returnType(key: string): NumType {
    const known = this.types.get(key);
    return known === undefined || known === 'int' ? 'long' : known;
  }

  private call(b: BlockState): { readonly code: string; readonly key: string } | null {
    const name = extra(b)['name'];
    const key = functionKey(typeof name === 'string' ? name : field(b, 'NAME'));
    const def = this.functions.get(key);
    if (!def) return null;
    const args = paramList(def).map((p, i) => {
      const e = this.number(b, `ARG${i}`);
      this.learn(`v:${p.id}`, e.type as NumType);
      return e.code;
    });
    return { code: `${this.names.of(key, field(def, 'NAME'))}(${args.join(', ')})`, key };
  }

  // --- Pines y bibliotecas ---

  private pin(b: BlockState, name: string, use: PinUse, mode: PinMode | null): string {
    const pin = field(b, name);
    const uses = this.pinUses.get(pin) ?? new Set();
    this.pinUses.set(pin, uses.add(use));
    const before = this.pinModes.get(pin);
    // Si hace de entrada y de salida (con aviso), manda la salida; y el pull-up, sobre la entrada simple.
    if (mode && (before === undefined || before === 'INPUT' || mode === 'OUTPUT')) this.pinModes.set(pin, mode);
    return pin;
  }

  private checkPins(): void {
    const used = (use: PinUse) => [...this.pinUses].filter(([, u]) => u.has(use)).map(([p]) => p);
    for (const [pin, uses] of this.pinUses) {
      if (uses.has('in') && (uses.has('out') || uses.has('pwm') || uses.has('tone') || uses.has('servo'))) this.warnings.add(t('El pin {0} se usa a la vez como entrada y como salida.', { 0: pin }));
    }
    const pwm = used('pwm');
    if (used('servo').length > 0 && (pwm.includes('9') || pwm.includes('10'))) this.warnings.add(t('Con un servo, los pines 9 y 10 pierden el PWM: usa 3, 5, 6 u 11 para regular el brillo o la velocidad.'));
    if (used('tone').length > 0 && (pwm.includes('3') || pwm.includes('11'))) this.warnings.add(t('Mientras suena un zumbador, los pines 3 y 11 pierden el PWM: usa 5, 6, 9 o 10.'));
    if (this.begin.has('serial') && (this.pinUses.has('0') || this.pinUses.has('1'))) this.warnings.add(t('Los pines 0 y 1 son los del puerto serie: si los usas para otra cosa, los mensajes no llegarán bien.'));
  }

  private serial(): void {
    this.begin.set('serial', ['Serial.begin(9600);']);
  }

  private servo(b: BlockState): string {
    const pin = this.pin(b, 'PIN', 'servo', null);
    this.includes.add('Servo.h');
    const name = this.object(`servo:${pin}`, `servo${pin}`, (n) => `Servo ${n};`);
    this.begin.set(name, [`${name}.attach(${pin});`]);
    return name;
  }

  private dht(b: BlockState): string {
    const pin = this.pin(b, 'PIN', 'in', null);
    const model = field(b, 'MODEL') === 'DHT22' ? 'DHT22' : 'DHT11';
    this.includes.add('DHT.h');
    const name = this.object(`dht:${pin}`, `dht${pin}`, (n) => `DHT ${n}(${pin}, ${model});`);
    this.begin.set(name, [`${name}.begin();`]);
    return name;
  }

  private strip(b: BlockState): string {
    const pin = this.pin(b, 'PIN', 'out', null);
    this.includes.add('Adafruit_NeoPixel.h');
    const name = this.object(`strip:${pin}`, `tira${pin}`, (n) => `Adafruit_NeoPixel ${n}(${this.stripLength.get(pin) ?? 8}, ${pin}, NEO_GRB + NEO_KHZ800);`);
    this.begin.set(name, [`${name}.begin();`]);
    return name;
  }

  private lcd(): void {
    this.includes.add('LiquidCrystal_I2C.h');
    this.objects.set('lcd', `LiquidCrystal_I2C lcd(${this.lcdAddress}, 16, 2);`);
    this.begin.set('lcd', ['lcd.init();', 'lcd.backlight();']);
  }

  private object(key: string, wanted: string, declare: (name: string) => string): string {
    const name = this.names.of(key, wanted);
    if (!this.objects.has(key)) this.objects.set(key, declare(name));
    return name;
  }

  // --- Valores ---

  private value(b: BlockState, input: string): Expr | null {
    const link = b.inputs?.[input];
    const inner = link?.block && !isDisabled(link.block) ? link.block : link?.shadow;
    return inner ? this.expression(inner) : null;
  }

  /** Valor numérico de un hueco; vacío o con un texto, 0. */
  private number(b: BlockState, input: string, empty = 0): Expr {
    const e = this.value(b, input);
    if (e?.type === 'text') {
      this.warnings.add(t('Hay un texto donde hace falta un número: se usa 0.'));
      return literal(0);
    }
    return e ?? literal(empty);
  }

  private condition(b: BlockState, input: string): Expr {
    const e = this.value(b, input);
    return e && e.type !== 'text' ? e : atom('false', 'bool');
  }

  private expression(b: BlockState): Expr {
    switch (b.type) {
      case 'math_number': {
        const n = Number(b.fields?.['NUM']);
        return literal(Number.isFinite(n) ? n : 0);
      }
      case 'text':
        return { code: quote(String(b.fields?.['TEXT'] ?? '')), prec: P.atom, type: 'text', lo: 0, hi: 0 };
      case 'logic_boolean':
        return atom(field(b, 'BOOL') === 'TRUE' ? 'true' : 'false', 'bool');
      case 'variables_get': {
        const id = variableId(b);
        if (!this.params.has(id)) this.globals.add(id);
        return atom(this.varName(id), this.varType(id));
      }
      case 'math_arithmetic':
        return arithmetic(field(b, 'OP'), this.number(b, 'A'), this.number(b, 'B'));
      case 'math_modulo':
        return this.modulo(b);
      case 'math_single':
      case 'math_round':
        return this.mathFunction(b);
      case 'math_constrain':
        return this.constrain(b);
      case 'math_random_int':
        return this.random(b);
      case 'elab_map':
        return atom(`map(${['VALUE', 'FROM_LOW', 'FROM_HIGH', 'TO_LOW', 'TO_HIGH'].map((i) => this.number(b, i).code).join(', ')})`, 'long');
      case 'elab_compare': {
        const [sign, prec] = COMPARE[field(b, 'OP')] ?? ['==', P.equality];
        return { code: `${wrap(this.number(b, 'A'), P.add)} ${sign} ${wrap(this.number(b, 'B'), P.add)}`, prec, type: 'bool', lo: 0, hi: 1 };
      }
      case 'logic_operation': {
        const and = field(b, 'OP') !== 'OR';
        const prec = and ? P.and : P.or;
        const side = (input: string) => {
          const e = this.condition(b, input);
          // Entre paréntesis si mezcla «y» con «o», aunque C++ no los necesite: se lee mejor.
          return wrap(e, e.prec === prec ? prec : P.equality);
        };
        return { code: `${side('A')} ${and ? '&&' : '||'} ${side('B')}`, prec, type: 'bool', lo: 0, hi: 1 };
      }
      case 'logic_negate':
        return { code: `!${wrap(this.condition(b, 'BOOL'), P.unary)}`, prec: P.unary, type: 'bool', lo: 0, hi: 1 };
      case 'procedures_callreturn': {
        const call = this.call(b);
        return call ? atom(call.code, this.returnType(call.key)) : literal(0);
      }
      default:
        return this.reading(b);
    }
  }

  /** Bloques que leen algo de la placa. */
  private reading(b: BlockState): Expr {
    switch (b.type) {
      case 'elab_digital_read':
        return { code: `digitalRead(${this.pin(b, 'PIN', 'in', 'INPUT')}) == HIGH`, prec: P.equality, type: 'bool', lo: 0, hi: 1 };
      case 'elab_button': {
        const pin = this.pin(b, 'PIN', 'in', 'INPUT_PULLUP');
        if (field(b, 'WHEN') !== 'EDGE') return { code: `digitalRead(${pin}) == LOW`, prec: P.equality, type: 'bool', lo: 0, hi: 1 };
        this.helpers.add('justPressed');
        return atom(`recienPulsado(${pin})`, 'bool');
      }
      case 'elab_analog_read':
        return atom(`analogRead(${this.pin(b, 'PIN', 'in', null)})`, 'int', 0, 1023);
      case 'elab_millis':
        return { code: '(long)millis()', prec: P.unary, type: 'long', lo: 0, hi: LONG_MAX };
      case 'elab_distance': {
        const trig = this.pin(b, 'TRIG', 'out', 'OUTPUT');
        const echo = this.pin(b, 'ECHO', 'in', 'INPUT');
        this.helpers.add('distance');
        return atom(`distanciaCm(${trig}, ${echo})`, 'float');
      }
      case 'elab_dht':
        return atom(`${this.dht(b)}.${field(b, 'WHAT') === 'HUMIDITY' ? 'readHumidity' : 'readTemperature'}()`, 'float');
      case 'elab_serial_available':
        this.serial();
        return { code: 'Serial.available() > 0', prec: P.relational, type: 'bool', lo: 0, hi: 1 };
      case 'elab_serial_read':
        this.serial();
        return atom('Serial.parseInt()', 'long');
      default:
        this.warnings.add(t('Un bloque de este programa no se reconoce y se ha saltado ({0}).', { 0: b.type }));
        return literal(0);
    }
  }

  private modulo(b: BlockState): Expr {
    const a = this.number(b, 'DIVIDEND');
    const d = this.number(b, 'DIVISOR', 1);
    if (a.type === 'float' || d.type === 'float') return atom(`fmod(${a.code}, ${d.code})`, 'float');
    const type = wider(wider(a.type as NumType, d.type as NumType), 'int');
    return { code: `${wrap(a, P.mul)} % ${wrap(d, P.mul - 1)}`, prec: P.mul, type, lo: RANGE[type][0], hi: RANGE[type][1] };
  }

  private mathFunction(b: BlockState): Expr {
    const e = this.number(b, 'NUM');
    switch (field(b, 'OP')) {
      case 'ABS':
        // abs() es una macro que evalúa dos veces su argumento: con decimales, fabs().
        return e.type === 'float' ? atom(`fabs(${e.code})`, 'float') : atom(`abs(${e.code})`, wider(e.type as NumType, 'int'));
      case 'NEG':
        return { code: `-${wrap(e, P.atom)}`, prec: P.unary, type: wider(e.type as NumType, 'int'), lo: -e.hi, hi: -e.lo };
      case 'LN':
        return atom(`log(${e.code})`, 'float');
      case 'LOG10':
        return atom(`log10(${e.code})`, 'float');
      case 'EXP':
        return atom(`exp(${e.code})`, 'float');
      case 'POW10':
        return atom(`pow(10, ${e.code})`, 'float');
      case 'ROUND':
        return atom(`lround(${e.code})`, 'long');
      case 'ROUNDUP':
        return atom(`(long)ceil(${e.code})`, 'long');
      case 'ROUNDDOWN':
        return atom(`(long)floor(${e.code})`, 'long');
      default:
        return atom(`sqrt(${e.code})`, 'float');
    }
  }

  private constrain(b: BlockState): Expr {
    const [v, lo, hi] = [this.number(b, 'VALUE'), this.number(b, 'LOW'), this.number(b, 'HIGH')];
    const args = `${v.code}, ${lo.code}, ${hi.code}`;
    const type = [v, lo, hi].reduce<NumType>((w, e) => wider(w, e.type as NumType), 'int');
    // constrain() es una macro que repite su argumento: con un sensor lo leería hasta tres veces.
    if (/\w\(/.test(args)) {
      if (type === 'float') {
        this.helpers.add('clamp');
        return atom(`limitar(${args})`, 'float');
      }
      return { code: `(long)constrain(${args})`, prec: P.unary, type: 'long', lo: lo.lo, hi: hi.hi };
    }
    return atom(`constrain(${args})`, type, lo.lo, hi.hi);
  }

  private random(b: BlockState): Expr {
    const from = this.number(b, 'FROM');
    const to = this.number(b, 'TO');
    // El segundo límite de random() no se incluye; el del bloque, sí.
    const end = to.literal === undefined ? arithmetic('ADD', to, literal(1)) : literal(to.literal + 1);
    return atom(`random(${from.code}, ${end.code})`, 'long', from.lo, to.hi);
  }

  // --- Órdenes ---

  private statements(b: BlockState, input: string): string[] {
    const out: string[] = [];
    let next = b.inputs?.[input]?.block;
    while (next) {
      if (!isDisabled(next)) out.push(...comment(next), ...this.statement(next));
      next = next.next?.block;
    }
    return out;
  }

  private statement(b: BlockState): string[] {
    switch (b.type) {
      case 'variables_set': {
        const value = this.number(b, 'VALUE');
        return [`${this.assign(b, value)} = ${value.code};`];
      }
      case 'math_change': {
        const delta = this.number(b, 'DELTA');
        const name = this.assign(b, { ...delta, type: wider(delta.type as NumType, 'int') });
        return [delta.literal !== undefined && delta.literal < 0 ? `${name} -= ${literal(-delta.literal).code};` : `${name} += ${delta.code};`];
      }
      case 'controls_if':
        return this.ifBlock(b);
      case 'controls_repeat_ext':
        return this.repeat(b);
      case 'controls_whileUntil': {
        const cond = this.condition(b, 'BOOL');
        return [block(`while (${field(b, 'MODE') === 'UNTIL' ? `!${wrap(cond, P.unary)}` : cond.code})`, this.statements(b, 'DO'))];
      }
      case 'controls_for':
        return this.countLoop(b);
      case 'controls_flow_statements':
        return [field(b, 'FLOW') === 'CONTINUE' ? 'continue;' : 'break;'];
      case 'elab_every': {
        const last = this.names.fresh('ultimaVez');
        const time = this.milliseconds(b);
        return [`static unsigned long ${last} = 0;`, block(`if (millis() - ${last} >= ${wrap(time, P.add)})`, [`${last} = millis();`, ...this.statements(b, 'DO')])];
      }
      case 'elab_wait':
        return [`delay(${this.milliseconds(b).code});`];
      case 'elab_wait_until':
        return [`while (!${wrap(this.condition(b, 'BOOL'), P.unary)}) {`, '  // Espera sin hacer nada más.', '}'];
      case 'procedures_callnoreturn': {
        const call = this.call(b);
        return call ? [`${call.code};`] : [];
      }
      case 'procedures_ifreturn': {
        const cond = this.condition(b, 'CONDITION').code;
        return [block(`if (${cond})`, [this.returning ? `return ${this.returned(b, 'VALUE').code};` : 'return;'])];
      }
      default:
        return this.output(b);
    }
  }

  /** Bloques que mandan algo a la placa. */
  private output(b: BlockState): string[] {
    switch (b.type) {
      case 'elab_digital_write':
        return [`digitalWrite(${this.pin(b, 'PIN', 'out', 'OUTPUT')}, ${field(b, 'STATE') === 'LOW' ? 'LOW' : 'HIGH'});`];
      case 'elab_digital_set': {
        const on = this.condition(b, 'VALUE');
        return [`digitalWrite(${this.pin(b, 'PIN', 'out', 'OUTPUT')}, ${on.code});`];
      }
      case 'elab_toggle': {
        const pin = this.pin(b, 'PIN', 'out', 'OUTPUT');
        return [`digitalWrite(${pin}, !digitalRead(${pin}));`];
      }
      case 'elab_analog_write':
        return [`analogWrite(${this.pin(b, 'PIN', 'pwm', 'OUTPUT')}, ${this.number(b, 'VALUE').code});`];
      case 'elab_tone': {
        const pin = this.pin(b, 'PIN', 'tone', 'OUTPUT');
        const frequency = this.number(b, 'FREQUENCY').code;
        const ms = this.number(b, 'MS').code;
        // tone() no espera: sin la pausa, dos notas seguidas se pisarían.
        return [`tone(${pin}, ${frequency}, ${ms});`, `delay(${ms});`];
      }
      case 'elab_tone_on':
        return [`tone(${this.pin(b, 'PIN', 'tone', 'OUTPUT')}, ${this.number(b, 'FREQUENCY').code});`];
      case 'elab_no_tone':
        return [`noTone(${this.pin(b, 'PIN', 'tone', 'OUTPUT')});`];
      case 'elab_servo':
        return [`${this.servo(b)}.write(${this.number(b, 'ANGLE').code});`];
      case 'elab_motor': {
        const pins = [this.pin(b, 'EN', 'pwm', 'OUTPUT'), this.pin(b, 'IN1', 'out', 'OUTPUT'), this.pin(b, 'IN2', 'out', 'OUTPUT')];
        this.helpers.add('motor');
        return [`moverMotor(${pins.join(', ')}, ${this.number(b, 'SPEED').code});`];
      }
      case 'elab_serial_print': {
        this.serial();
        const value = this.value(b, 'TEXT');
        return [`Serial.${field(b, 'END') === 'SAME' ? 'print' : 'println'}(${value?.code ?? '""'});`];
      }
      case 'elab_lcd_print':
        return this.lcdPrint(b);
      case 'elab_lcd_clear':
        this.lcd();
        return ['lcd.clear();'];
      case 'elab_strip_set':
      case 'elab_strip_rgb':
      case 'elab_strip_all':
        return this.stripPaint(b);
      case 'elab_lcd_address':
      case 'elab_strip_length':
        // Ya se han leído: van en la declaración.
        return [];
      default:
        this.warnings.add(t('Un bloque de este programa no se reconoce y se ha saltado ({0}).', { 0: b.type }));
        return [];
    }
  }

  private lcdPrint(b: BlockState): string[] {
    this.lcd();
    const position = (input: string) => arithmetic1(this.number(b, input, 1));
    const link = b.inputs?.['TEXT'];
    const inner = link?.block && !isDisabled(link.block) ? link.block : link?.shadow;
    const text = inner?.type === 'text' ? lcdQuote(String(inner.fields?.['TEXT'] ?? '')) : (this.value(b, 'TEXT')?.code ?? '""');
    return [`lcd.setCursor(${position('COLUMN')}, ${field(b, 'ROW') === '2' ? 1 : 0});`, `lcd.print(${text});`];
  }

  private stripPaint(b: BlockState): string[] {
    const strip = this.strip(b);
    const color = b.type === 'elab_strip_rgb' ? ['RED', 'GREEN', 'BLUE'].map((c) => this.number(b, c).code).join(', ') : (COLORS[field(b, 'COLOR')] ?? '0, 0, 0');
    if (b.type === 'elab_strip_all') return [`${strip}.fill(${strip}.Color(${color}));`, `${strip}.show();`];
    return [`${strip}.setPixelColor(${arithmetic1(this.number(b, 'INDEX', 1))}, ${strip}.Color(${color}));`, `${strip}.show();`];
  }

  private milliseconds(b: BlockState): Expr {
    const time = this.number(b, 'TIME', 1);
    const seconds = field(b, 'UNIT') !== 'MS';
    if (time.literal !== undefined) return literal(Math.max(0, Math.round(time.literal * (seconds ? 1000 : 1))));
    return seconds ? arithmetic('MULTIPLY', time, literal(1000)) : time;
  }

  private ifBlock(b: BlockState): string[] {
    const more = Number(extra(b)['elseIfCount']) || 0;
    const lines: string[] = [];
    for (let i = 0; i <= more; i++) {
      lines.push(`${i === 0 ? '' : '} else '}if (${this.condition(b, `IF${i}`).code}) {`, ...indent(this.statements(b, `DO${i}`)));
    }
    if (extra(b)['hasElse'] === true) lines.push('} else {', ...indent(this.statements(b, 'ELSE')));
    return [...lines, '}'];
  }

  private repeat(b: BlockState): string[] {
    const times = this.number(b, 'TIMES');
    const i = this.names.fresh('vez');
    const head =
      times.literal === undefined
        ? // El número de veces se calcula una sola vez, aunque cambie dentro.
          `for (long ${i} = ${times.code}; ${i} > 0; ${i}--)`
        : `for (${times.literal > INT_MAX ? 'long' : 'int'} ${i} = 0; ${i} < ${Math.round(times.literal)}; ${i}++)`;
    return [block(head, this.statements(b, 'DO'))];
  }

  private countLoop(b: BlockState): string[] {
    const [from, to, by] = [this.number(b, 'FROM', 1), this.number(b, 'TO', 10), this.number(b, 'BY', 1)];
    const name = this.assign(b, [from, to, by].reduce((w, e) => ({ ...w, type: wider(w.type as NumType, e.type as NumType) }), literal(0)));
    // Con los dos límites escritos se sabe si cuenta hacia atrás; si no, cuenta hacia delante.
    const down = from.literal !== undefined && to.literal !== undefined && from.literal > to.literal;
    const size = by.literal === undefined ? by : literal(Math.abs(by.literal) || 1);
    const step = size.literal === 1 ? `${name}${down ? '--' : '++'}` : `${name} ${down ? '-=' : '+='} ${size.code}`;
    return [block(`for (${name} = ${from.code}; ${name} ${down ? '>=' : '<='} ${wrap(to, P.add)}; ${step})`, this.statements(b, 'DO'))];
  }
}

/** Posición contada desde 1 en el bloque y desde 0 en la biblioteca. */
const arithmetic1 = (e: Expr): string => (e.literal === undefined ? arithmetic('MINUS', e, literal(1)).code : String(Math.max(0, Math.round(e.literal) - 1)));

const isDisabled = (b: BlockState): boolean => (b.disabledReasons?.length ?? 0) > 0;
const indent = (lines: readonly string[]): string[] => lines.flatMap((l) => l.split('\n')).map((l) => `  ${l}`);
const block = (head: string, lines: readonly string[]): string => [`${head} {`, ...indent(lines), '}'].join('\n');

function field(b: BlockState, name: string): string {
  const v = b.fields?.[name];
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

function variableId(b: BlockState): string {
  const v = b.fields?.['VAR'];
  return typeof v === 'object' && v !== null && 'id' in v ? String(v.id) : '';
}

function comment(b: BlockState): string[] {
  const text = b.icons?.comment?.text?.trim();
  // Una barra al final uniría la línea siguiente al comentario.
  return text ? text.split(/\r?\n/).map((l) => `// ${l.replace(/\\+\s*$/, '')}`) : [];
}

function paramList(def: BlockState): readonly { readonly id: string }[] {
  const params = extra(def)['params'];
  return Array.isArray(params) ? params.flatMap((p: unknown) => (typeof p === 'object' && p !== null && 'id' in p ? [{ id: String(p.id) }] : [])) : [];
}

function* allBlocks(blocks: readonly BlockState[]): Generator<BlockState> {
  const pending = [...blocks];
  for (let b = pending.pop(); b; b = pending.pop()) {
    if (!isDisabled(b)) yield b;
    for (const link of [...Object.values(b.inputs ?? {}), b.next]) if (link?.block) pending.push(link.block);
  }
}

const sameTypes = (a: Types, b: Types): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/** Sketch de Arduino que hace lo que dicen los bloques. */
export function generateSketch(state: WorkspaceState): Generated {
  let types: Types = new Map();
  // Los tipos solo pueden ensancharse de una pasada a la siguiente, así que esto termina.
  for (;;) {
    const pass = new Pass(state, types);
    const code = pass.run();
    const learned = new Map(types);
    for (const [k, v] of pass.learned) learned.set(k, wider(learned.get(k) ?? 'bool', v));
    if (sameTypes(types, learned)) return { code, warnings: [...pass.warnings] };
    types = learned;
  }
}
