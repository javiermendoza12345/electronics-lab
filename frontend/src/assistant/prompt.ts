import type { ComponentDefinition, PropertyDef } from '@elab/component-sdk';
import { MAX_PARTS, isBuildable } from './recipe';

/**
 * Instrucciones para el modelo de lenguaje. Son texto y no dependen de ningún servicio: sirven
 * igual para una API, para un modelo local o para pegarlas en un chat. Van siempre en español,
 * como el catálogo; se pide que los textos de la respuesta sigan el idioma de la descripción.
 */

const property = (p: PropertyDef): string => {
  switch (p.type) {
    case 'number': {
      const range = [p.min === undefined ? '' : `mín ${p.min}`, p.max === undefined ? '' : `máx ${p.max}`].filter(Boolean).join(', ');
      return `${p.key} (${[p.unit, `por defecto ${p.default}`, range].filter(Boolean).join(', ')})`;
    }
    case 'enum':
      return `${p.key} (${p.options.join(' | ')})`;
    case 'boolean':
      return `${p.key} (true | false)`;
    case 'string':
      return `${p.key} (texto)`;
  }
};

/** Una línea por pieza: tipo, nombre, terminales y propiedades. */
export function catalogLine(def: ComponentDefinition): string {
  const pins = def.pins.map((p) => (p.label === p.id || p.label === '' || p.label.replace('−', '-') === p.id ? p.id : `${p.id} (${p.label})`)).join(', ');
  const props = def.properties.map(property).join('; ');
  return `- ${def.typeId}: ${def.name}. Terminales: ${pins}.${props === '' ? '' : ` Propiedades: ${props}.`}`;
}

const EXAMPLE = {
  title: 'LED con resistencia',
  explanation: 'La resistencia limita la corriente del LED a unos 14 mA.',
  analysis: 'op',
  parts: [
    { ref: 'V1', type: 'power.dc-voltage', props: { voltage: 5 } },
    { ref: 'R1', type: 'passive.resistor', props: { resistance: 220 } },
    { ref: 'D1', type: 'semiconductor.led', props: { color: 'rojo' } },
  ],
  nets: [
    { name: 'VCC', pins: ['V1.+', 'R1.1'] },
    { name: 'LED', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'V1.-'] },
  ],
};

export function recipePrompt(description: string, types: readonly ComponentDefinition[]): string {
  return `Diseña un circuito electrónico para un simulador educativo a partir de la descripción del final.

Responde solo con un objeto JSON, sin texto alrededor, con estos campos:
- "title": nombre corto del circuito.
- "explanation": de una a cuatro frases sobre cómo funciona y por qué has elegido esos valores.
- "analysis": "op" (tensiones continuas), "tran" (señales en el tiempo), "ac" (respuesta en frecuencia), "digital" (solo piezas logic.) o "interactive" (hay una placa programable, pulsadores o mandos que mover).
- "stop": solo con "tran" o "digital", cuántos segundos simular.
- "parts": piezas, cada una con "ref" (R1, D1…), "type" y "props" (solo los valores que cambian; números en unidades básicas: 10 kΩ es 10000 y 100 nF es 1e-7).
- "nets": conexiones. Cada una une todos los terminales de "pins", escritos "REF.TERMINAL". Un terminal aparece en una sola conexión.
- "programs": solo si hay placas, una lista de {"board": "U1", "source": "programa completo"}.

Reglas:
- Usa solo los tipos, terminales y propiedades del catálogo. Máximo ${MAX_PARTS} piezas.
- La conexión de 0 V se llama GND y es obligatoria, salvo en los circuitos de piezas logic. No añadas piezas de tierra.
- No indiques posiciones ni cables: los calcula el simulador. No uses protoboard.
- Las piezas logic. no se pueden mezclar con las demás.
- Todo LED lleva su resistencia en serie, y toda bobina de relé o motor que conmute un transistor, su diodo en antiparalelo.
- Une la alimentación y la masa de cada sensor, módulo o integrado. No dejes entradas al aire.
- Las placas Arduino y el ATtiny85 se programan en C++ de Arduino (bibliotecas: Wire, SPI, SoftwareSerial, EEPROM, Servo, LiquidCrystal, LiquidCrystal_I2C, Stepper, DHT, OneWire, DallasTemperature, Keypad, MFRC522, Adafruit_MPU6050, RTClib, Adafruit_NeoPixel). La Raspberry Pi Pico y el ESP32, en MicroPython (módulos: machine, time, neopixel, dht, onewire, ds18x20, asyncio y lcd_i2c, con LCD(i2c, dirección), move_to(columna, fila) y putstr(texto)).
- Escribe los textos en el idioma de la descripción.
- Si no se puede hacer con estas piezas, responde {"cannot": "motivo y alternativa"}.

Ejemplo de respuesta:
${JSON.stringify(EXAMPLE)}

Catálogo:
${types.filter((d) => isBuildable(d) && d.typeId !== 'power.ground').map(catalogLine).join('\n')}

Descripción del circuito:
${description.trim()}
`;
}

/** Mensaje para que el modelo corrija su respuesta; `builds` si el circuito se monta pero no iría bien. */
export function repairPrompt(problems: readonly string[], builds = false): string {
  return `${builds ? 'El circuito que has respondido se puede construir, pero no funcionaría bien' : 'El circuito que has respondido no se puede construir'}:
${problems.map((p) => `- ${p}`).join('\n')}

Corrígelo y responde de nuevo solo con el objeto JSON completo, con los mismos campos y reglas.
`;
}

