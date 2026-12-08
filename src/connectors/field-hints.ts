import type { LearnableFieldKey } from "./field-keys";

/** Textos de validación que SOM pone junto al campo («Requerido», «*»): no sirven como nombre. */
const GENERIC_LABEL = /^(\*+|requerido|obligatorio|campo (requerido|obligatorio)|required)\s*\*?$/i;

/** El texto sirve como nombre del campo (no vacío ni genérico). */
export function meaningful(value: string | null | undefined): string {
  const text = value?.trim().replace(/\s+/g, " ") ?? "";
  return text && !GENERIC_LABEL.test(text) ? text : "";
}

/** Nombre legible desde el id/name de WebForms: ctl00$MainContent$txtAvisoFechaNacimiento → «Aviso Fecha Nacimiento». */
export function fieldNameLabel(id: string | null | undefined, name?: string | null): string {
  const raw = id || name || "";
  const parts = raw.split(/[$_]/).filter((part) => part && !/^(MainContent|ContentPlaceHolder\d*|ctl\d+|\d+)$/i.test(part));
  const last = parts.pop() ?? "";
  const bare = last.replace(/^(txt|ddl|chk|cbx|rbl|rdb|lst|lbl|hdn|cmb|sel|tb)(?=[A-Z])/, "");
  return bare.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").trim();
}

/** Dato de Cronos que probablemente va en el campo, por su etiqueta y su id/name. */
export function suggestedKey(signals: string): LearnableFieldKey | null {
  // Separa camelCase de ids (FechaNacimiento → fecha nacimiento) antes de buscar pistas.
  const normalized = signals.replace(/([a-z])([A-Z])/g, "$1 $2").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-MX");
  const hints: Array<[RegExp, LearnableFieldKey]> = [
    [/curp/, "curp"], [/estado ?civil/, "estadoCivil"], [/ocupacion/, "ocupacion"], [/escolaridad/, "escolaridad"], [/nacimiento|f\.? ?nac\b/, "fechaNacimiento"], [/\bedad\b/, "edad"], [/sexo|genero/, "sexo"],
    [/telefono|celular|\btel\b/, "telefono"], [/\bcie\b|cie-?10/, "cie"], [/diagnostico/, "diagnostico"],
    [/nota|evolucion|padecimiento|subjetivo|historia|\bpeea\b/, "notas"], [/resumen/, "resumen"],
    [/paterno/, "apellidoPaterno"], [/materno/, "apellidoMaterno"], [/apellido/, "apellidos"], [/nombre completo|paciente/, "nombreCompleto"], [/nombre/, "nombre"]
  ];
  return hints.find(([pattern]) => pattern.test(normalized))?.[1] ?? null;
}
