/**
 * Textos que devuelve el corrector. El español es el idioma de origen y la clave de cada
 * mensaje; la corrección se ejecuta en un Worker, así que el idioma llega con cada petición.
 */
export type VerifyLang = 'es' | 'en';

export const VERIFY_EN: Readonly<Record<string, string>> = {
  ' a los {0}': ' at {0}',
  '(sin datos)': '(no data)',
  'A los {0} ms, %QX0.{1} está activada; se esperaba desactivada.': 'At {0} ms, %QX0.{1} is on; it was expected to be off.',
  'A los {0} ms, %QX0.{1} está desactivada; se esperaba activada.': 'At {0} ms, %QX0.{1} is off; it was expected to be on.',
  'A los {0} s, {1}; se esperaba entre {2} y {3}.': 'At {0} s, {1}; expected between {2} and {3}.',
  'A los {0}, el LED conduce {1}: se esperaba apagado.': 'At {0}, the LED conducts {1}: it was expected to be off.',
  'A los {0}, el LED conduce {1}: se esperaba encendido.': 'At {0}, the LED conducts {1}: it was expected to be on.',
  'A los {0}, {1} está en {2}; se esperaba {3}.': 'At {0}, {1} is {2}; expected {3}.',
  'A los {0}, {1} {2}; se esperaba {3}.': 'At {0}, {1} {2}; expected {3}.',
  'Columna de {0} en la tabla de verdad: {1}; se espera {2}.': 'Column of {0} in the truth table: {1}; expected {2}.',
  'Comprobación no analógica.': 'Not an analog check.',
  'El LED conduce {0}: está apagado.': 'The LED conducts {0}: it is off.',
  'El LED conduce {0}: está encendido.': 'The LED conducts {0}: it is on.',
  'El LED parpadea a {0}; {1}.': 'The LED blinks at {0}; {1}.',
  'El PLC y el proceso se comportan como se espera.': 'The PLC and the process behave as expected.',
  'El circuito tiene un error: {0}': 'The circuit has an error: {0}',
  'El circuito tiene {0} errores; el primero: {1}': 'The circuit has {0} errors; the first one: {1}',
  'El guion supera el tiempo máximo de simulación.': 'The script exceeds the maximum simulation time.',
  'El instrumento marca {0}; se esperaba {1}.': 'The instrument reads {0}; expected {1}.',
  'El monitor serie muestra {0}; se esperaba entre {1} y {2}.': 'The serial monitor shows {0}; expected between {1} and {2}.',
  'El monitor serie no ha recibido ningún número.': 'The serial monitor has not received any number.',
  'El monitor serie no muestra «{0}». Recibido: «{1}».': 'The serial monitor does not show “{0}”. Received: “{1}”.',
  'El programa de {0} no es válido: {1}': 'The program of {0} is not valid: {1}',
  'El programa no compila: {0}': 'The program does not compile: {0}',
  'El programa y el circuito se comportan como se espera.': 'The program and the circuit behave as expected.',
  'El proyecto no tiene configurado el análisis transitorio.': 'The project does not have the transient analysis set up.',
  'El proyecto no tiene programa de PLC.': 'The project has no PLC program.',
  'El simulador digital se detuvo: {0}': 'The digital simulator stopped: {0}',
  'El simulador no pudo resolver el circuito: {0}': 'The simulator could not solve the circuit: {0}',
  'En {0} el LED no llega a parpadear dos veces ({1}); {2}.': 'In {0} the LED does not blink twice ({1}); {2}.',
  'Error de ejecución: {0}': 'Runtime error: {0}',
  'Falta el componente que se comprueba.': 'The component being checked is missing.',
  'Falta el instrumento {0} o no está conectado.': 'Instrument {0} is missing or not connected.',
  'La placa {0} no tiene un programa cargado.': 'Board {0} has no program loaded.',
  'La comprobación automática no ejecuta programas de MicroPython ({0}).': 'The automatic check does not run MicroPython programs ({0}).',
  'No hay lectura de {0}.': 'There is no reading from {0}.',
  'No se encuentra el LED {0}.': 'LED {0} was not found.',
  'No se encuentra el actuador {0}.': 'Actuator {0} was not found.',
  'Sin resultado.': 'No result.',
  'Sin simulación.': 'No simulation.',
  'alto (HIGH)': 'high (HIGH)',
  'bajo (LOW)': 'low (LOW)',
  'el agua rebosada': 'the overflowed water',
  'el motor gira a': 'the motor turns at',
  'el nivel': 'the level',
  'el zumbador recibe': 'the buzzer gets',
  'entre {0} y {1}': 'between {0} and {1}',
  'entre {0} y {1} rpm': 'between {0} and {1} rpm',
  'la bobina del relé conduce': 'the relay coil conducts',
  'la posición de la cabina': 'the car position',
  'la velocidad': 'the speed',
  'las cajas caídas': 'the number of dropped boxes',
  'las cajas recogidas': 'the number of collected boxes',
  'las maniobras peligrosas': 'the number of dangerous moves',
  'los conflictos de verdes': 'the number of green conflicts',
  'piso {0}': 'floor {0}',
  'se esperaba entre {0} y {1}': 'expected between {0} and {1}',
  'se queda apagado o casi': 'it stays off or almost off',
  'se queda encendido': 'it stays on',
  'un valor indeterminado': 'an undetermined value',
  '{0} % de la nominal': '{0} % of nominal',
  '{0} marca {1}{2}; se espera {3}.': '{0} reads {1}{2}; expected {3}.',
  '{0} muestra {1} a los {2}; se espera {3}.': '{0} shows {1} at {2}; expected {3}.',
  '{0} de su potencia': '{0} of its power',
  'cerrado': 'closed',
  'abierto': 'open',
  'el aparato recibe': 'the appliance gets',
  'el contactor está': 'the contactor is',
  '{0} vale {1}': '{0} is {1}',
  '{0} vale {1} a los {2}; se espera {3}.': '{0} is {1} at {2}; expected {3}.',
  '{0} {1}; se espera {2}.': '{0} {1}; expected {2}.',
};

let current: VerifyLang = 'es';

/** Idioma de los textos de la corrección en curso (la corrección es síncrona). */
export function useVerifyLanguage(lang: VerifyLang): void {
  current = lang;
}

/** Traduce el texto y sustituye `{0}`, `{1}`… por los argumentos. */
export function say(es: string, ...args: readonly (string | number)[]): string {
  const text = current === 'en' ? (VERIFY_EN[es] ?? es) : es;
  return text.replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)] ?? ''));
}

/** Número con los separadores del idioma. */
export const number = (v: number, maximumFractionDigits = 3): string => v.toLocaleString(current, { maximumFractionDigits });
