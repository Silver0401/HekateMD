/**
 * Identificador aleatorio que funciona también en páginas http:// no seguras.
 * `crypto.randomUUID()` solo existe en contextos seguros; los content scripts
 * heredan el contexto de la página, así que en un portal http lanzaba
 * TypeError y el grabador no registraba ningún paso.
 */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
