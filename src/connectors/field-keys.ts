export const LEARNABLE_FIELDS = [
  { key: "nombre", label: "Nombre" },
  { key: "apellidos", label: "Apellidos" },
  { key: "apellidoPaterno", label: "Apellido paterno" },
  { key: "apellidoMaterno", label: "Apellido materno" },
  { key: "nombreCompleto", label: "Nombre completo" },
  { key: "fechaNacimiento", label: "Fecha de nacimiento" },
  { key: "edad", label: "Edad (años)" },
  { key: "sexo", label: "Sexo" },
  { key: "curp", label: "CURP" },
  { key: "estadoCivil", label: "Estado civil" },
  { key: "ocupacion", label: "Ocupación" },
  { key: "escolaridad", label: "Escolaridad" },
  { key: "telefono", label: "Teléfono" },
  { key: "monedero", label: "Monedero del Ahorro" },
  { key: "correo", label: "Correo electrónico" },
  { key: "diagnostico", label: "Diagnóstico" },
  { key: "cie", label: "CIE-10 (códigos)" },
  { key: "motivoConsulta", label: "Motivo de consulta" },
  { key: "notas", label: "Nota clínica (texto completo)" },
  { key: "resumen", label: "Resumen de la nota" }
] as const;

export type LearnableFieldKey = (typeof LEARNABLE_FIELDS)[number]["key"];

/** Claves que la vista clínica sí envía. Cronos no tiene correo ni motivo de consulta separados. */
const UNAVAILABLE_KEYS: ReadonlySet<string> = new Set(["correo", "motivoConsulta"]);
export const PAYLOAD_FIELDS = LEARNABLE_FIELDS.filter((field) => !UNAVAILABLE_KEYS.has(field.key));

export function isLearnableFieldKey(value: unknown): value is LearnableFieldKey {
  return typeof value === "string" && LEARNABLE_FIELDS.some((field) => field.key === value);
}
