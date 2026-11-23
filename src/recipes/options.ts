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
  const group = sexGroup(wanted);
  if (!group) return null;
  // Primero por texto visible (no ambiguo), luego por valor si el texto no dice nada.
  return options.find((option) => sexGroup(option.text) === group)
    ?? options.find((option) => !sexGroup(option.text) && sexGroup(option.value) === group)
    ?? null;
}
