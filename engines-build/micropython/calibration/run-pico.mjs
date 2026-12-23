// Ejecuta un programa en el firmware oficial de la Pico, emulado ciclo a ciclo con rp2040js, y
// muestra lo que escribe. Uso: node run-pico.mjs <firmware.bin> <bootrom.mjs> <programa.py>
// Necesita `npm install rp2040js@1.4.4`; bootrom.mjs es demo/bootrom.ts de su repositorio.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ConsoleLogger, LogLevel, RP2040, USBCDC } from 'rp2040js';

const [firmware, bootrom, script] = process.argv.slice(2);
const NS_PER_CYCLE = 8; // 125 MHz
// rp2040js no cuenta los fallos de la caché de la flash (16 KB, 2 vías, líneas de 8 bytes): cada
// uno para el procesador unos 90 ciclos mientras se leen 8 bytes por QSPI a 62,5 MHz.
const MISS_CYCLES = 90;
const FLASH = 0x10000000;

const mcu = new RP2040();
mcu.logger = new ConsoleLogger(LogLevel.Error);
mcu.loadBootrom((await import(pathToFileURL(bootrom).href)).bootromB1);
mcu.flash.set(readFileSync(firmware), 0);
mcu.core.PC = FLASH;

const tags = new Int32Array(2048).fill(-1);
const oldest = new Uint8Array(1024);
let stall = 0;
function touch(address) {
  const line = address >>> 3;
  const set = line & 1023;
  const way = tags[2 * set] === line ? 0 : tags[2 * set + 1] === line ? 1 : -1;
  if (way >= 0) {
    oldest[set] = 1 - way;
    return;
  }
  tags[2 * set + oldest[set]] = line;
  oldest[set] = 1 - oldest[set];
  stall += MISS_CYCLES;
}
for (const name of ['readUint32', 'readUint16', 'readUint8']) {
  const read = mcu[name].bind(mcu);
  mcu[name] = (address) => {
    const a = address >>> 0;
    if (a >= FLASH && a < FLASH + 0x1000000) touch(a);
    return read(a);
  };
}

// El programa entra por la consola en modo «raw REPL», despacio para no desbordarla.
const cdc = new USBCDC(mcu.usbCtrl);
const queue = [];
let output = '';
let state = 'boot';
cdc.onDeviceConnected = () => queue.push(3, 1);
cdc.onSerialData = (bytes) => {
  for (const b of bytes) output += String.fromCharCode(b);
  if (state === 'boot' && output.includes('raw REPL; CTRL-B to exit\r\n>')) {
    state = 'run';
    output = '';
    queue.push(...readFileSync(script), 4);
  } else if (state === 'run' && output.split('\x04').length > 2) state = 'done';
};
for (let n = 0; state !== 'done'; n++) {
  if ((n & 0x1ffff) === 0) for (const b of queue.splice(0, 48)) cdc.sendSerialByte(b);
  if (mcu.core.waiting) mcu.clock.tick(Math.min(mcu.clock.nanosToNextAlarm, 1e6));
  else {
    const cycles = mcu.core.executeInstruction() + stall;
    stall = 0;
    mcu.clock.tick(cycles * NS_PER_CYCLE);
  }
}
console.log(output.replace(/^OK/, '').replaceAll('\x04', '\n'));
process.exit(0);
