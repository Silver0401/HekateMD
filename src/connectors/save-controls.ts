import { visibleText } from "./selectors";

/**
 * Palabras de un botón que guarda o envía en el sistema destino. HEKATE nunca
 * pulsa estos controles: al grabar se vuelven una pausa y al reproducir el
 * usuario los pulsa a mano.
 */
const SAVE_WORDS = /\b(guardar|grabar|enviar|firmar|finalizar|concluir|registrar|aceptar|confirmar|terminar)\b/;

export function controlText(element: Element): string {
  if (element instanceof HTMLInputElement) return (element.value || element.getAttribute("aria-label") || element.title || "").trim();
  return visibleText(element) || element.getAttribute("title") || "";
}

export function isSaveControl(element: Element): boolean {
  return SAVE_WORDS.test(normalize(controlText(element)));
}

/** Botón que envía el formulario: en WebForms casi todos los botones lo son. */
export function isSubmitControl(element: Element): boolean {
  return (element.tagName.toUpperCase() === "INPUT" || element.tagName.toUpperCase() === "BUTTON") && (element as HTMLInputElement | HTMLButtonElement).type === "submit";
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-MX");
}
