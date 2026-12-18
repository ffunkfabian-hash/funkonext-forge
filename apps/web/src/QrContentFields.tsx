import React from "react";
import { buildContactPayload, contactFromTexts, isContactPayload, parseContactPayload, type ContactCard } from "@funkonext/contracts";
import { Button, ParameterField } from "@funkonext/ui/primitives";

const CONTACT_FIELDS: Array<{ key: keyof ContactCard; label: string; type: string; maxLength: number }> = [
  { key: "name", label: "Name", type: "text", maxLength: 60 },
  { key: "job", label: "Beruf oder Firma", type: "text", maxLength: 60 },
  { key: "phone", label: "Telefon", type: "tel", maxLength: 30 },
  { key: "email", label: "E-Mail", type: "email", maxLength: 80 },
  { key: "website", label: "Webseite", type: "url", maxLength: 100 },
];

const withScheme = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

/** Inhalt eines QR-Codes: Link oder Text, oder ein Kontakt, den das Handy nach dem Scannen speichern kann. */
export function QrContentFields({ idPrefix, payload, texts, onPayload }: {
  idPrefix: string;
  payload: string;
  /** Texte auf dem Schild, aus denen sich der Kontakt übernehmen lässt. */
  texts: string[];
  onPayload: (payload: string) => void;
}) {
  const isContact = isContactPayload(payload);
  const [draft, setDraft] = React.useState<ContactCard>(() => parseContactPayload(payload));
  const sent = React.useRef(payload);
  // Eigene Eingaben bleiben beim Tippen unverändert stehen, nur Änderungen von außen laden neu.
  React.useEffect(() => {
    if (payload !== sent.current) {
      sent.current = payload;
      setDraft(parseContactPayload(payload));
    }
  }, [payload]);

  const send = (next: string) => {
    sent.current = next;
    onPayload(next);
  };
  const sendContact = (contact: ContactCard) => {
    setDraft(contact);
    send(buildContactPayload(contact));
  };

  return (
    <>
      <ParameterField id={`${idPrefix}-kind`} label="Beim Scannen">
        <select
          id={`${idPrefix}-kind`}
          className="fnx-select"
          value={isContact ? "contact" : "link"}
          onChange={(e) => (e.target.value === "contact" ? sendContact(contactFromTexts(texts)) : send(withScheme(draft.website || "www.example.com")))}
        >
          <option value="link">Webseite öffnen oder Text zeigen</option>
          <option value="contact">Kontakt speichern</option>
        </select>
      </ParameterField>
      {isContact ? (
        <>
          <div className="fnx-grid fnx-grid-2">
            {CONTACT_FIELDS.map(({ key, label, type, maxLength }) => (
              <ParameterField key={key} id={`${idPrefix}-${key}`} label={label}>
                <input
                  id={`${idPrefix}-${key}`}
                  className="fnx-input"
                  type={type}
                  maxLength={maxLength}
                  autoComplete="off"
                  value={draft[key]}
                  onChange={(e) => sendContact({ ...draft, [key]: e.target.value })}
                />
              </ParameterField>
            ))}
          </div>
          <div>
            <Button size="sm" onClick={() => sendContact(contactFromTexts(texts))}>Aus den Texten übernehmen</Button>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--fnx-text-muted)" }}>
            Diese Angaben stehen im Code und sind für jeden lesbar, der ihn scannt. Je weniger drinsteht, desto gröber und sicherer druckbar wird er.
          </p>
        </>
      ) : (
        <ParameterField id={`${idPrefix}-payload`} label="Inhalt des QR-Codes" hint="Link mit https:// oder kurzer Text">
          <input id={`${idPrefix}-payload`} className="fnx-input" maxLength={300} value={payload} onChange={(e) => send(e.target.value)} />
        </ParameterField>
      )}
    </>
  );
}
