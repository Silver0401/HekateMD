export const LEARNABLE_FIELDS = [
  { key: "nombre", label: "Nombre" },
  { key: "apellidos", label: "Apellidos" },
  { key: "nombreCompleto", label: "Nombre completo" },
  { key: "fechaNacimiento", label: "Fecha de nacimiento" },
  { key: "sexo", label: "Sexo" },
  { key: "curp", label: "CURP" },
  { key: "telefono", label: "Teléfono" },
  { key: "correo", label: "Correo electrónico" },
  { key: "diagnostico", label: "Diagnóstico" },
  { key: "motivoConsulta", label: "Motivo de consulta" },
  { key: "notas", label: "Notas" }
] as const;

export type LearnableFieldKey = (typeof LEARNABLE_FIELDS)[number]["key"];

export function isLearnableFieldKey(value: unknown): value is LearnableFieldKey {
  return typeof value === "string" && LEARNABLE_FIELDS.some((field) => field.key === value);
}
