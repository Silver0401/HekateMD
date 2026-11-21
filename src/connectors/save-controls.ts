import { visibleText } from "./selectors";

/**
 * Palabras de un botón que guarda o envía en el sistema destino. HEKATE nunca
 * pulsa estos controles: al grabar se vuelven una pausa y al reproducir el
 * usuario los pulsa a mano. Se buscan en el texto visible, `alt` de imágenes,
 * `title` e id/name (WebForms: btnGuardar, imgGrabar, lnkGuardar).
 */
const SAVE_WORDS = /(guardar|grabar|enviar|firmar|finalizar|concluir|registrar|aceptar|confirmar|terminar|save|submit)/;

export function controlText(element: Element): string {
  if (element instanceof HTMLInputElement) {
    return (element.value || element.getAttribute("alt") || element.getAttribute("aria-label") || element.title || "").trim();
  }
  const text = visibleText(element);
  if (text) return text;
  const image = element.querySelector("img[alt], input[type=image][alt]");
  return (image?.getAttribute("alt") || element.getAttribute("title") || image?.getAttribute("title") || "").trim();
}

export function isSaveControl(element: Element): boolean {
  const signals = [controlText(element), element.id, element.getAttribute("name") ?? ""];
  return signals.some((value) => SAVE_WORDS.test(normalize(value)));
}

/** Envía el formulario: submit e image (asp:ImageButton). En WebForms casi todos los botones lo son. */
export function isSubmitControl(element: Element): boolean {
  const tag = element.tagName.toUpperCase();
  const type = (element as HTMLInputElement | HTMLButtonElement).type;
  return (tag === "INPUT" && (type === "submit" || type === "image")) || (tag === "BUTTON" && type === "submit");
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-MX");
}
