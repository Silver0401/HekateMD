// Secciones de la historia clínica, en el orden del portal real (SOM_Plus).
// Cada sección se guarda con su botón "Guardar" y el servidor recarga la
// página mostrando la siguiente, igual que un postback de WebForms.

const checks = (prefix, labels) => labels.map((label, index) => ({ name: `chk${prefix}${index + 1}`, label }));

export const SECTIONS = [
  {
    id: "identificacion",
    title: "Datos de identificación",
    kind: "fields",
    phoneModal: true,
    fields: [
      { name: "txtNombre", label: "Nombre(s)" },
      { name: "txtApPaterno", label: "Apellido paterno" },
      { name: "txtApMaterno", label: "Apellido materno" },
      { name: "txtFechaNac", label: "Fecha de nacimiento (dd/mm/aaaa)" },
      { name: "ddlSexo", label: "Sexo", type: "select", options: [["", "Seleccione"], ["H", "Hombre"], ["M", "Mujer"]] },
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

export const PATIENTS = [
  { id: "1", label: "PACIENTE PRUEBA UNO (ficticio)" },
  { id: "2", label: "PACIENTE PRUEBA DOS (ficticio)" }
];
