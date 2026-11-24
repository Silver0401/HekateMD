// Secciones de la historia clínica, en el orden del portal real (SOM_Plus).
// Cada sección se guarda con su botón "Guardar" y el servidor recarga la
// página mostrando la siguiente, igual que un postback de WebForms.

const checks = (prefix, labels) => labels.map((label, index) => ({ name: `chk${prefix}${index + 1}`, label }));

export const SECTIONS = [
  {
    // Alta de paciente nuevo: nombre, apellidos y fecha llegan llenos (de la ventana de datos básicos).
    id: "identificacion",
    title: "Datos de identificación",
    kind: "identificacion",
    fixed: [
      { name: "txtNombre", label: "Nombre(s)", key: "nombre" },
      { name: "txtApPaterno", label: "Apellido paterno", key: "apPaterno" },
      { name: "txtApMaterno", label: "Apellido materno", key: "apMaterno" },
      { name: "txtFechaNac", label: "Fecha de nacimiento", key: "fechaNac" }
    ],
    fields: [
      { name: "ddlSexo", label: "Sexo", type: "select", required: true, options: [["", "Seleccione"], ["H", "Hombre"], ["M", "Mujer"]] },
      { name: "txtCorreo", label: "Correo electrónico", required: true },
      { name: "txtTelefono", label: "Teléfono", required: true },
      { name: "txtCurp", label: "CURP" },
      { name: "ddlEstadoCivil", label: "Estado civil", type: "select", options: [["", "Seleccione"], ["S", "Soltero(a)"], ["C", "Casado(a)"], ["U", "Unión libre"], ["V", "Viudo(a)"]] },
      { name: "txtOcupacion", label: "Ocupación" }
    ]
  },
  {
    id: "app",
    title: "Antecedentes Personales Patológicos",
    kind: "checks",
    checks: checks("APP", [
      "Enfermedades cardiorrespiratorias",
      "Enfermedades endocrinas",
      "Enfermedades gastrointestinales",
      "Enfermedades renales",
      "Enfermedades neurológicas",
      "Enfermedades hematológicas",
      "Enfermedades infecciosas"
    ]),
    notes: "Observaciones"
  },
  {
    id: "ahf",
    title: "Antecedentes Heredofamiliares",
    kind: "checks",
    checks: checks("AHF", ["Diabetes mellitus", "Hipertensión arterial", "Cáncer", "Cardiopatías", "Enfermedad renal", "Enfermedad mental", "Otros"]),
    notes: "Observaciones"
  },
  {
    id: "apnp",
    title: "Antecedentes Personales No Patológicos",
    kind: "checks",
    checks: checks("APNP", ["Tabaquismo", "Alcoholismo", "Toxicomanías", "Actividad física regular", "Alimentación adecuada", "Esquema de vacunación completo", "Vivienda con servicios básicos"]),
    notes: "Observaciones"
  },
  {
    id: "consulta",
    title: "Consulta",
    kind: "consulta",
    alertModal: true,
    confirmModal: true,
    tipo: { name: "ddlTipoConsulta", label: "Tipo de consulta", type: "select", options: [["", "Seleccione"], ["1", "PRIMERA VEZ"], ["2", "NUEVO PADECIMIENTO"], ["3", "SUBSECUENTE"], ["4", "CONTROL"]] },
    texts: [
      { name: "txtMotivo", label: "Motivo de consulta" },
      { name: "txtPEEA", label: "Padecimiento actual (PEEA)" }
    ],
    vitals: [
      { name: "txtTA", label: "T/A" },
      { name: "txtFC", label: "FC" },
      { name: "txtFR", label: "FR" },
      { name: "txtTemp", label: "Temp." },
      { name: "txtPeso", label: "Peso (kg)" },
      { name: "txtTalla", label: "Talla (cm)" }
    ],
    groups: [
      {
        title: "Exploración física",
        checks: checks("EF", [
          "Consciente y orientado", "Cabeza sin alteraciones", "Pupilas isocóricas normorreflécticas", "Faringe sin alteraciones",
          "Cuello sin adenomegalias", "Tórax con buena entrada de aire", "Ruidos cardiacos rítmicos", "Abdomen blando depresible",
          "Peristalsis presente", "Extremidades sin edema", "Pulsos periféricos presentes", "Piel y mucosas hidratadas",
          "Llenado capilar < 2 s", "Marcha sin alteraciones"
        ])
      },
      {
        title: "Interrogatorio por aparatos y sistemas (IPAS)",
        checks: checks("IPAS", [
          "Síntomas generales negados", "Cardiovascular negado", "Respiratorio negado", "Digestivo negado", "Genitourinario negado",
          "Endocrino negado", "Neurológico negado", "Musculoesquelético negado", "Piel y anexos negado", "Psíquico negado"
        ])
      }
    ],
    closing: [
      { name: "txtDiagnostico", label: "Diagnóstico" },
      { name: "txtCie", label: "CIE-10" },
      { name: "txtPlan", label: "Plan y tratamiento", multiline: true }
    ]
  }
];

// Pacientes que ya existen en SOM al arrancar. Estados de la tarjeta del buscador:
//  monedero → sin avisos (tiene Monedero del Ahorro): ConsultaMedica directo
//  permitir → «Es necesario registrar…» + «Permitir sin MDA»
//  forzado  → solo «Es necesario registrar…» (SOM ya no deja pasar sin monedero)
export const SEED = [
  { nombre: "JUAN", apPaterno: "PEREZ", apMaterno: "LOPEZ", fechaNac: "1985-03-12", estado: "monedero" },
  { nombre: "MARIA", apPaterno: "GARCIA", apMaterno: "HERNANDEZ", fechaNac: "1990-07-25", estado: "forzado" },
  { nombre: "PEDRO", apPaterno: "RAMIREZ", apMaterno: "SOTO", fechaNac: "1978-11-02", estado: "permitir" }
];

/** Consultas sin monedero que SOM permite antes de forzarlo. */
export const LIMITE_SIN_MDA = 3;
