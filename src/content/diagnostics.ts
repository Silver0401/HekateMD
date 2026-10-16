export interface FormFieldStructure {
  tag: "input" | "select" | "textarea";
  type: string | null;
  id: string | null;
  name: string | null;
  frame: number | null;
}

export interface FormStructure {
  capturedAt: string;
  url: string;
  fields: FormFieldStructure[];
}

export function captureFormStructure(root: Document = document, url = location.href): FormStructure {
  const fields: FormFieldStructure[] = [];
  collectFields(root, null, fields);
  let frame = 0;
  for (const element of Array.from(root.querySelectorAll("iframe"))) {
    try {
      if (element.contentDocument) collectFields(element.contentDocument, frame, fields);
    } catch {
      // Cross-origin frames are intentionally excluded: their structure needs explicit host access.
    }
    frame += 1;
  }
  return { capturedAt: new Date().toISOString(), url, fields };
}

function collectFields(root: Document, frame: number | null, fields: FormFieldStructure[]): void {
  for (const element of Array.from(root.querySelectorAll("input, select, textarea"))) {
    const tag = element.tagName.toLowerCase() as FormFieldStructure["tag"];
    fields.push({ tag, type: tag === "input" ? element.getAttribute("type") ?? "text" : null, id: element.id || null, name: element.getAttribute("name"), frame });
  }
}
