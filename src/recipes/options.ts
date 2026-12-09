/**
 * Elegir la opción de un combo a partir del valor de Cronos. Orden: valor
 * exacto → texto exacto (sin acentos/mayúsculas) → equivalencias de sexo.
 * Cronos guarda "Masculino" | "Femenino" | "Intersexual" (registros viejos:
 * "Masc" | "Fem"); los portales usan Hombre/Mujer, H/M, F/M, etc. Una letra
 * sola ("M") es ambigua y solo se usa si el texto de la opción lo confirma.
 */
export interface OptionLike {
  value: string;
  text: string;
}

const FEMALE = new Set(["femenino", "fem", "mujer", "female", "f"]);
const MALE = new Set(["masculino", "masc", "hombre", "male", "h"]);

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLocaleLowerCase("es-MX");
}

export function sexGroup(value: string): "female" | "male" | null {
  const text = normalizeText(value).replace(/[.\s]+$/, "");
  if (FEMALE.has(text)) return "female";
  if (MALE.has(text)) return "male";
  return null;
}

export function matchOption<T extends OptionLike>(options: T[], wanted: string): T | null {
  const target = normalizeText(wanted);
  const exactValue = options.find((option) => option.value === wanted);
  if (exactValue) return exactValue;
  const exactText = options.find((option) => normalizeText(option.text) === target);
  if (exactText) return exactText;
  // "Soltero" ↔ "Soltero(a)" / "Soltero/a": sin paréntesis ni terminación de género.
  const wantedBase = baseText(wanted);
  const sameBase = options.filter((option) => option.value && baseText(option.text) === wantedBase);
  if (wantedBase && sameBase.length === 1) return sameBase[0]!;
  // Cronos guarda «Soltera», «Casada», «Viuda», «Divorciada»; SOM solo tiene la forma masculina.
  const masculine = wantedBase.replace(/a$/, "o");
  if (masculine !== wantedBase) {
    const gendered = options.filter((option) => option.value && baseText(option.text) === masculine);
    if (gendered.length === 1) return gendered[0]!;
  }
  // Prefijo único (≥4 letras): "Union" → "Unión libre".
  if (wantedBase.length >= 4) {
    const prefixed = options.filter((option) => option.value && baseText(option.text).startsWith(wantedBase));
    if (prefixed.length === 1) return prefixed[0]!;
  }
  const group = sexGroup(wanted);
  if (!group) return null;
  // Primero por texto visible (no ambiguo), luego por valor si el texto no dice nada.
  return options.find((option) => sexGroup(option.text) === group)
    ?? options.find((option) => !sexGroup(option.text) && sexGroup(option.value) === group)
    ?? null;
}

function baseText(value: string): string {
  return normalizeText(value).replace(/\([^)]*\)/g, "").replace(/\s*\/\s*[ao]\b/g, "").replace(/\s+/g, " ").trim();
}
