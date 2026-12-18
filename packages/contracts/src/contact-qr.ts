/** Contact details inside a QR code (MECARD): phones offer to save the contact after scanning. */
export interface ContactCard {
  name: string;
  job: string;
  phone: string;
  email: string;
  website: string;
}

export const EMPTY_CONTACT: ContactCard = { name: "", job: "", phone: "", email: "", website: "" };

const FIELDS: ReadonlyArray<readonly [key: keyof ContactCard, tag: string, maxLength: number]> = [
  ["name", "N", 60],
  ["phone", "TEL", 30],
  ["email", "EMAIL", 80],
  ["website", "URL", 100],
  ["job", "NOTE", 60],
];

const escapeField = (raw: string) => raw.replace(/([\\;,":])/g, "\\$1");

export function isContactPayload(payload: unknown): payload is string {
  return typeof payload === "string" && payload.startsWith("MECARD:");
}

/** `MECARD:N:Alex Beispiel;TEL:+49 30 1234;;` — empty fields are left out to keep the code coarse. */
export function buildContactPayload(contact: Partial<ContactCard>): string {
  const parts = FIELDS.flatMap(([key, tag, maxLength]) => {
    let value = String(contact[key] ?? "").replace(/\s+/g, " ").trim();
    value = [...value].slice(0, maxLength).join("");
    if (key === "phone") {
      // +49 (0)30: the zero in brackets is only dialled within the country
      if (/^(?:\+|00)/.test(value)) value = value.replace(/\(\s*0\s*\)/, "");
      value = value.replace(/[^\d+*#]/g, "");
    }
    if (key === "website" && value && !/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
    return value ? [`${tag}:${escapeField(value)}`] : [];
  });
  return `MECARD:${parts.join(";")};;`;
}

/** Reads the fields back, so that a saved card can be edited again. */
export function parseContactPayload(payload: string): ContactCard {
  const contact = { ...EMPTY_CONTACT };
  if (!isContactPayload(payload)) return contact;
  for (const [, tag, value] of payload.slice(7).matchAll(/([A-Z]+):((?:\\.|[^\\;])*)(?:;|$)/g)) {
    const field = FIELDS.find(([, t]) => t === tag);
    if (field && !contact[field[0]]) contact[field[0]] = value!.replace(/\\(.)/g, "$1");
  }
  return contact;
}

/** Finds name, job, phone, e-mail and website in the texts printed on a card. */
export function contactFromTexts(texts: readonly string[]): ContactCard {
  const contact = { ...EMPTY_CONTACT };
  const blocks = texts.map((text) => {
    const rest: string[] = [];
    for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      if (/^\S+@\S+\.\S+$/.test(line)) contact.email ||= line;
      else if (/^[+(]?\d[\d\s()/.+-]{4,}$/.test(line)) contact.phone ||= line;
      else if (/^(?:https?:\/\/)?(?:[\p{L}\d-]+\.)+\p{L}{2,}(?:\/\S*)?$/u.test(line)) contact.website ||= line;
      else rest.push(line);
    }
    return rest;
  }).filter((rest) => rest.length > 0);
  // A name may run over two lines of its own text block; with a single block the first line is the name
  contact.name = (blocks.length > 1 ? blocks[0]!.join(" ") : blocks[0]?.[0]) ?? "";
  contact.job = (blocks.length > 1 ? blocks[1]!.join(" ") : blocks[0]?.slice(1).join(" ")) ?? "";
  return contact;
}
