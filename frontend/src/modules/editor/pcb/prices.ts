/**
 * Precios de referencia por unidad, en dólares, copiados de las tiendas en diciembre de 2026.
 * Las tiendas no dejan consultar sus precios desde una página sin servidor (piden clave de
 * API), así que son orientativos: el usuario puede poner el suyo y cada pieza enlaza a la
 * búsqueda en las tiendas. Lo que no se pudo comprobar no lleva precio.
 */

export type SupplierId = 'tayda' | 'lcsc' | 'digikey' | 'mouser';

export const SUPPLIERS: Readonly<Record<SupplierId, { readonly name: string; readonly search: (q: string) => string }>> = {
  tayda: { name: 'Tayda', search: (q) => `https://www.taydaelectronics.com/catalogsearch/result/?q=${encodeURIComponent(q)}` },
  lcsc: { name: 'LCSC', search: (q) => `https://www.lcsc.com/search?q=${encodeURIComponent(q)}` },
  digikey: { name: 'DigiKey', search: (q) => `https://www.digikey.com/en/products/result?keywords=${encodeURIComponent(q)}` },
  mouser: { name: 'Mouser', search: (q) => `https://www.mouser.com/c/?q=${encodeURIComponent(q)}` },
};

export interface RefPrice {
  readonly usd: number;
  readonly supplier: SupplierId;
  /** Código de la pieza en la tienda. */
  readonly sku: string;
}

const tayda = (usd: number, sku: string): RefPrice => ({ usd, sku, supplier: 'tayda' });
const lcsc = (usd: number, sku: string): RefPrice => ({ usd, sku, supplier: 'lcsc' });

/** Mismo valor nominal, sin depender del redondeo de los decimales. */
const isValue = (value: number, nominal: number): boolean => Math.abs(value - nominal) < nominal * 1e-6;

/** Precio de una pieza según su tipo, su modelo o color y su valor. */
export function refPrice(typeId: string, variant: string, value: number): RefPrice | undefined {
  switch (typeId) {
    case 'passive.resistor':
      return tayda(0.015, '');
    case 'passive.capacitor':
      // Discos cerámicos de 50 V: 100 pF a 100 nF al mismo precio; 150 y 220 nF, al doble.
      if (value > 46e-12 && value < 101e-9) return tayda(0.01, isValue(value, 100e-9) ? 'A-553' : '');
      return value > 149e-9 && value < 221e-9 ? tayda(0.02, '') : undefined;
    case 'passive.capacitor-electrolytic':
      return ({ '10': tayda(0.02, 'A-4534'), '100': tayda(0.3, 'A-8966'), '220': tayda(0.25, 'A-8403'), '1000': tayda(0.08, 'A-7857') } as Record<string, RefPrice>)[String(Math.round(value * 1e6))];
    case 'passive.potentiometer':
      return isValue(value, 10_000) ? lcsc(0.2412, 'C48997944') : undefined;
    case 'semiconductor.diode':
      return ({ '1N4148': tayda(0.01, 'A-157'), '1N4007': lcsc(0.0264, 'C2985028') } as Record<string, RefPrice>)[variant];
    case 'semiconductor.led':
      return ({ rojo: tayda(0.05, 'A-8000'), verde: tayda(0.05, 'A-8001'), amarillo: tayda(0.03, 'A-1583'), azul: tayda(0.03, 'A-3005'), blanco: tayda(0.05, 'A-8003') } as Record<string, RefPrice>)[variant];
    case 'semiconductor.led-rgb':
      return variant === 'cátodo' ? tayda(0.27, 'A-1103') : undefined;
    case 'semiconductor.npn':
      return ({ '2N2222': lcsc(0.0309, 'C358533'), '2N3904': tayda(0.02, 'A-111') } as Record<string, RefPrice>)[variant];
    case 'semiconductor.pnp':
      return tayda(0.02, 'A-117');
    case 'semiconductor.nmos':
      return tayda(0.12, 'A-114');
    case 'semiconductor.timer-555':
      return tayda(0.25, 'A-249');
    case 'analog.opamp':
      return lcsc(0.3984, 'C273645');
    case 'power.regulator-7805':
      return { usd: 1.08, sku: '497-1443-5-ND', supplier: 'digikey' };
    case 'electromechanical.pushbutton':
      return tayda(0.04, 'A-7946');
    case 'electromechanical.relay':
      return lcsc(0.4442, 'C35449');
    case 'sensor.ldr':
      return lcsc(0.0461, 'C10081');
    default:
      return undefined;
  }
}
