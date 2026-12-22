import type { I2cDevice } from './i2c.js';
import type { PixelScreen } from './peripherals.js';

const WIDTH = 128;
const HEIGHT = 64;
const PAGES = HEIGHT / 8;

/**
 * Bytes de argumento de cada orden que los lleva. Hay que contarlos todos, también los de las
 * órdenes sin efecto visible (reloj, precarga...), para no tomar un argumento por una orden.
 */
const ARGUMENTS: Readonly<Record<number, number>> = {
  0x20: 1, // Modo de direccionamiento.
  0x21: 2, // Columnas de inicio y fin.
  0x22: 2, // Páginas de inicio y fin.
  0x26: 6, // Desplazamiento horizontal.
  0x27: 6,
  0x29: 5, // Desplazamiento diagonal.
  0x2a: 5,
  0x81: 1, // Contraste.
  0x8d: 1, // Bomba de carga.
  0xa3: 2, // Zona del desplazamiento vertical.
  0xa8: 1, // Filas en uso.
  0xd3: 1, // Desplazamiento vertical fijo.
  0xd5: 1, // Reloj.
  0xd9: 1, // Precarga.
  0xda: 1, // Conexión de las filas.
  0xdb: 1, // Nivel VCOMH.
};

type Addressing = 'horizontal' | 'vertical' | 'page';
const ADDRESSING: readonly Addressing[] = ['horizontal', 'vertical', 'page'];

/**
 * Pantalla OLED de 128×64 puntos (SSD1306). Cada transacción empieza con un byte de control:
 * D/C dice si lo que sigue son órdenes o datos, y Co si solo vale para el byte siguiente. Los
 * datos llenan la memoria gráfica, 8 páginas de 128 columnas con 8 puntos en vertical por
 * byte (el bit 0, arriba). La imagen solo se ve con la pantalla encendida y la bomba de carga
 * activada, que es la que genera la tensión del panel en estos módulos.
 */
export class Ssd1306 implements I2cDevice {
  readonly address: number;
  readonly #powered: () => boolean;
  readonly #ram = new Uint8Array(WIDTH * PAGES);
  /** El próximo byte es de control. */
  #control = true;
  #data = false;
  #single = false;
  /** Orden a la espera de sus argumentos. */
  #command: number[] = [];

  #mode: Addressing = 'page';
  #column = 0;
  #page = 0;
  #columns: [number, number] = [0, WIDTH - 1];
  #pages: [number, number] = [0, PAGES - 1];
  /** Columna con la que empieza cada página en el modo de páginas. */
  #pageColumn = 0;

  #on = false;
  #pump = false;
  #allOn = false;
  #inverted = false;
  #mirrorX = false;
  #mirrorY = false;
  #startLine = 0;
  #offset = 0;
  #rows = HEIGHT;
  #contrast = 0x7f;

  constructor(address: number, powered: () => boolean) {
    this.address = address;
    this.#powered = powered;
  }

  powered(): boolean {
    return this.#powered();
  }

  begin(): void {
    this.#control = true;
  }

  write(value: number): boolean {
    if (this.#control) {
      this.#single = (value & 0x80) !== 0;
      this.#data = (value & 0x40) !== 0;
      this.#control = false;
      return true;
    }
    if (this.#data) this.#store(value);
    else this.#receive(value);
    if (this.#single) this.#control = true;
    return true;
  }

  /** Registro de estado: el bit 6 indica que la pantalla está apagada. */
  read(): number {
    return this.#on ? 0 : 0x40;
  }

  end(): void {
    // Una orden puede repartirse entre varias transacciones: no se descarta nada.
  }

  // ───────────────────────── Datos ─────────────────────────

  #store(value: number): void {
    const segment = this.#mirrorX ? WIDTH - 1 - this.#column : this.#column;
    this.#ram[this.#page * WIDTH + segment] = value;
    switch (this.#mode) {
      case 'horizontal':
        if (this.#nextColumn()) this.#nextPage();
        break;
      case 'vertical':
        if (this.#nextPage()) this.#nextColumn();
        break;
      default:
        this.#column = (this.#column + 1) % WIDTH;
        if (this.#column === 0) this.#column = this.#pageColumn;
    }
  }

  /** Avanza una columna dentro de la ventana; devuelve si ha vuelto al principio. */
  #nextColumn(): boolean {
    const wrap = this.#column === this.#columns[1];
    this.#column = wrap ? this.#columns[0] : (this.#column + 1) % WIDTH;
    return wrap;
  }

  #nextPage(): boolean {
    const wrap = this.#page === this.#pages[1];
    this.#page = wrap ? this.#pages[0] : (this.#page + 1) % PAGES;
    return wrap;
  }

  // ───────────────────────── Órdenes ─────────────────────────

  #receive(value: number): void {
    this.#command.push(value);
    const [code = 0, a = 0, b = 0] = this.#command;
    if (this.#command.length <= (ARGUMENTS[code] ?? 0)) return;
    this.#command = [];
    if (code in ARGUMENTS) this.#configure(code, a, b);
    else this.#execute(code);
  }

  /** Órdenes con argumentos. */
  #configure(code: number, a: number, b: number): void {
    switch (code) {
      case 0x20:
        this.#mode = ADDRESSING[a & 3] ?? 'page';
        break;
      case 0x21:
        this.#columns = [a & 0x7f, b & 0x7f];
        this.#column = a & 0x7f;
        break;
      case 0x22:
        this.#pages = [a & 7, b & 7];
        this.#page = a & 7;
        break;
      case 0x81:
        this.#contrast = a;
        break;
      case 0x8d:
        this.#pump = (a & 0x04) !== 0;
        break;
      case 0xa8:
        // La hoja de datos no admite menos de 16 filas.
        if ((a & 0x3f) >= 15) this.#rows = (a & 0x3f) + 1;
        break;
      case 0xd3:
        this.#offset = a & 0x3f;
        break;
    }
  }

  /** Órdenes de un solo byte. */
  #execute(code: number): void {
    if (code < 0x10) this.#setPageColumn((this.#pageColumn & 0x70) | code);
    else if (code < 0x20) this.#setPageColumn(((code & 7) << 4) | (this.#pageColumn & 0x0f));
    else if (code >= 0x40 && code < 0x80) this.#startLine = code & 0x3f;
    else if (code >= 0xb0 && code < 0xb8) this.#page = code & 7;
    else if (code >= 0xc0 && code < 0xd0) this.#mirrorY = (code & 8) !== 0;
    else if (code === 0xa0 || code === 0xa1) this.#mirrorX = code === 0xa1;
    else if (code === 0xa4 || code === 0xa5) this.#allOn = code === 0xa5;
    else if (code === 0xa6 || code === 0xa7) this.#inverted = code === 0xa7;
    else if (code === 0xae || code === 0xaf) this.#on = code === 0xaf;
  }

  #setPageColumn(column: number): void {
    this.#pageColumn = column;
    this.#column = column;
  }

  // ───────────────────────── Imagen ─────────────────────────

  #lit(x: number, y: number): boolean {
    // El panel va montado girado: con A1 y C8, como lo inician las bibliotecas, se ve derecho.
    const com = this.#mirrorY ? y : HEIGHT - 1 - y;
    const row = (com + this.#offset) % HEIGHT;
    if (row >= this.#rows) return false;
    if (this.#allOn) return true;
    const line = (row + this.#startLine) % HEIGHT;
    const byte = this.#ram[(line >> 3) * WIDTH + (WIDTH - 1 - x)] ?? 0;
    return ((byte >> (line & 7)) & 1) !== Number(this.#inverted);
  }

  /** Lo que se ve en la pantalla. */
  view(): { readonly screen: PixelScreen } {
    const bits = new Uint8Array((WIDTH * HEIGHT) / 8);
    if (this.#on && this.#pump && this.powered()) {
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const i = (y * WIDTH + x) >> 3;
          if (this.#lit(x, y)) bits[i] = (bits[i] ?? 0) | (0x80 >> (x & 7));
        }
      }
    }
    return { screen: { width: WIDTH, height: HEIGHT, bits, brightness: 0.35 + (0.65 * this.#contrast) / 255 } };
  }
}
