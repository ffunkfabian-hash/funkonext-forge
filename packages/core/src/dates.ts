/** A point in time as members read it: "24. Dezember 2026 um 15:30 Uhr". */
export function germanDateTime(iso: string): string {
  return `${new Date(iso).toLocaleString("de-DE", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" })} Uhr`;
}
