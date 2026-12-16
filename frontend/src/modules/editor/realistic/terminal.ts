/** Color del terminal de una etiqueta de red: rojo alimentación, negro tierra, azul señal. */
export function terminalColor(name: string): string {
  const n = name.trim().toUpperCase();
  if (/^(GND|TIERRA|MASA|VSS|COM|0V?|-|−)/.test(n)) return '#1f2937';
  if (/^(\+|VCC|VDD|VIN|VBAT|3V3|\d+(?:[.,]\d+)?V)/.test(n)) return '#dc2626';
  return '#2563eb';
}
