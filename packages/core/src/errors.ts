import type { StructuredIssue } from "@funkonext/contracts";

/** Fehler, die der Nutzer sehen soll, beginnen mit einem Code: "CORE.ASSET_NOT_FOUND: Datei nicht gefunden." */
const CODED_MESSAGE = /^((?:CORE|LABEL|SPARE|BOX|CRAFT|BRICK|SWAP|GADGET|SIGN|ORG|GAME|CABINET|PROJECT)\.[A-Z0-9_]+)(?::\s*([\s\S]*))?$/;

export const UNEXPECTED_ERROR_TEXT = "Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.";

/** Texte für Codes, die ohne eigene Meldung geworfen werden. */
const DEFAULT_TEXTS: Record<string, string> = {
  "CORE.ACCOUNT_NOT_FOUND": "Dieses Konto wurde nicht gefunden.",
  "CORE.APPEAL_NOT_FOUND": "Dieser Einspruch wurde nicht gefunden oder ist schon entschieden.",
  "CORE.ASSET_NOT_FOUND": "Diese Datei wurde nicht gefunden.",
  "CORE.BATCH_MODULE_UNSUPPORTED": "Für diese Art von Projekt gibt es keine CSV-Serien.",
  "CORE.BATCH_NOT_FOUND": "Diese Serie wurde nicht gefunden.",
  "CORE.CASE_NOT_FOUND": "Dieser Moderationsfall wurde nicht gefunden.",
  "CORE.COLLECTION_NOT_FOUND": "Diese Kollektion wurde nicht gefunden.",
  "CORE.DECISION_NOT_FOUND": "Diese Entscheidung wurde nicht gefunden.",
  "CORE.FIT_DELTA_UNSUPPORTED_QUANTITY": "Dieses Maß lässt sich mit einer Passprobe nicht anpassen.",
  "CORE.FIT_TEST_NOT_FOUND": "Diese Passprobe wurde nicht gefunden.",
  "CORE.FIT_VARIANT_NOT_FOUND": "Diese Variante der Passprobe wurde nicht gefunden.",
  "CORE.FORBIDDEN_OWNERSHIP": "Darauf hast du keinen Zugriff.",
  "CORE.JOB_NOT_FOUND": "Dieser Export wurde nicht gefunden.",
  "CORE.MODERATION_CONFLICT": "Dieser Fall wurde inzwischen bearbeitet. Bitte lade die Liste neu.",
  "CORE.POST_NOT_FOUND": "Dieser Beitrag wurde nicht gefunden.",
  "CORE.PRINT_PROFILE_NOT_FOUND": "Dieses Druckprofil wurde nicht gefunden.",
  "CORE.PROJECT_NOT_FOUND": "Dieses Projekt wurde nicht gefunden oder ist für dich nicht freigegeben.",
  "CORE.REF_OBJECT_NOT_FOUND": "Dieses Referenzobjekt wurde nicht gefunden.",
  "CORE.REVISION_NOT_FOUND": "Diese Version ist nicht mehr verfügbar.",
  "CORE.SHARE_NOT_FOUND": "Dieser Freigabe-Link ist ungültig, abgelaufen oder wurde widerrufen.",
  "CORE.STORAGE_MISSING": "Die gespeicherte Datei ist nicht mehr vorhanden.",
  "CORE.STYLE_NOT_FOUND": "Diese Stilvorlage wurde nicht gefunden.",
  "CORE.SUBMISSION_NOT_FOUND": "Diese Einreichung wurde nicht gefunden.",
  "CORE.TICKET_NOT_FOUND": "Diese Support-Anfrage wurde nicht gefunden.",
};

export interface DescribedError {
  code: string;
  message: string;
  /** False: nicht für den Nutzer geschrieben. `message` ist dann ein allgemeiner Satz, die Einzelheiten gehören ins Log. */
  expected: boolean;
}

/** Trennt Meldungen für den Nutzer von Fehlern des Programms, deren Text er nie sehen soll. */
export function describeError(err: unknown): DescribedError {
  const { message, code } = (err ?? {}) as { message?: unknown; code?: unknown };
  const inMessage = CODED_MESSAGE.exec(typeof message === "string" ? message : "");
  const ownCode = typeof code === "string" && CODED_MESSAGE.test(code) ? code : undefined;
  const found = ownCode ?? inMessage?.[1];
  if (!found) return { code: "CORE.INTERNAL_ERROR", message: UNEXPECTED_ERROR_TEXT, expected: false };
  const text = inMessage ? inMessage[2]?.trim() : typeof message === "string" ? message : "";
  return { code: found, message: text || DEFAULT_TEXTS[found] || "Das hat nicht geklappt. Bitte versuche es erneut.", expected: true };
}

/** Eingabefehler mit einem Satz für den Nutzer; Einzelheiten je Feld stehen in `issues`. */
export function invalidInput(message: string, issues?: StructuredIssue[]): Error {
  return Object.assign(new Error(message), { statusCode: 400, ...(issues ? { issues } : {}) });
}

/** Fehlerarten, deren Text aus dem Programm stammt. Andere zitieren Eingaben ("Unexpected token … in JSON"). */
const PROGRAM_ERRORS = new Set(["TypeError", "RangeError", "ReferenceError"]);

/** Eine Zeile fürs Log: Art, Meldung und Fundstelle, aber keine Eingaben des Nutzers. */
export function logUnexpectedError(where: string, err: unknown): void {
  const e = err instanceof Error ? err : new Error("kein Error-Objekt");
  const code = (e as { code?: unknown }).code;
  const showText = PROGRAM_ERRORS.has(e.name) || code === "ERR_SQLITE_ERROR";
  const text = showText ? e.message.replace(/^(Cannot use 'in' operator)[\s\S]*$/, "$1").split("\n")[0]!.slice(0, 200) : "";
  const at = (e.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.trim());
  console.error(`[error] ${where}: ${e.name}${typeof code === "string" ? ` (${code})` : ""}${text ? `: ${text}` : ""} | ${at.join(" < ")}`);
}
