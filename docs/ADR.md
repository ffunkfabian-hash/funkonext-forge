# Architekturentscheidungen (ADR) — Funkonext Forge (Core Contract 1.0.0)

Alle Entscheidungen gelten verbindlich für das gemeinsame Fundament sowie die Fachmodule `labels` und `spare-parts`.

## ADR-001: Modularer Monolith im TypeScript-Monorepo
- **Entscheidung:** TypeScript 5.9.3 Monorepo mit strikten Paketgrenzen (`scripts/check-boundaries.mjs`): `packages/contracts`, `packages/geometry`, `packages/core`, `packages/ui`, `apps/worker`, `apps/api`, `apps/web`, sowie zukünftige Fachmodule unter `packages/modules/labels` und `packages/modules/spare-parts`.
- **Begründung:** Ein Konto, ein Datenmodell, eine API (`/api/v1`), ein Designsystem; keine Microfrontends oder modul-eigene Backends. Paketgrenzen verhindern, dass `core` fachliche Moduldetails importiert oder Altcode referenziert wird.

## ADR-002: Verbindliche Geometriepipeline (`manifold-3d` + `opentype.js` + `fflate`)
- **Entscheidung:** `manifold-3d@4.0.0` (Apache-2.0) als deterministischer 2-Manifold-CSG-Kern (WASM), `opentype.js@2.0.2` (MIT) + `dejavu-fonts-ttf@2.37.3` (permissive Lizenz, weitergebbar) für echte Schriftkonturen mit Innenräumen, `fflate@0.8.4` (MIT) für echte **3MF Core Spec 1.2.3**-Archive (`unit="millimeter"`, `basematerials`) und ZIP-Projektpakete.
- **Nachweis:** Erfolgreich belegt über `npm run test:geometry-poc` (`50 × 26 × 5.8 mm`, `6344.39 mm³` gegen analytisch `6344.14 mm³`, Innenkonturen von `AÖB`, `hardware_reference` sicher aus STL/3MF ausgeschlossen, windungsunabhängiges prismatisches `CrossSection.evenOdd().offset()`).
- **Bekannte Grenzen:** Sehr hohe Segmentzahlen oder stark selbstüberschneidende Fremd-SVGs werden durch Rechen- und Punktlimits im isolierten Worker begrenzt.

## ADR-003: Relationale Persistenz mit Transaktions-Outbox (`node:sqlite`, Postgres-fähig)
- **Entscheidung:** Eingebautes `node:sqlite` (`DatabaseSync`, WAL, `PRAGMA foreign_keys = ON`, geordnete SQL-Migrationen, atomare Transaktionen, Outbox-Tabelle `domain_events`) als lokal sofort lauffähige, reproduzierbare relationale Datenbank. Alle Services kapseln Datenzugriffe über das gemeinsame `ForgeDatabase`-Repository, sodass für gehostete Produktion ein Postgres-Adapter nahtlos anschließbar ist.
- **Privater Objektspeicher:** `LocalPrivateObjectStore` speichert Asset- und Exportbytes außerhalb öffentlicher Webverzeichnisse unter opaken Schlüsseln (`sha256` + UUID), getrennt von `originalFilename`.

## ADR-004: Authentifizierung, Sitzungen, MFA & Zentrale Autorisierung (`PolicyService`)
- **Entscheidung:** E-Mail/Passwort mit OWASP-konformem `crypto.scrypt` (N=16384, r=8, p=1, 16-Byte-Salt, zeitkonstantem Vergleich), E-Mail-Verifikation, Passwort-Reset ohne MFA-Entfernung, serverseitig widerrufbaren HttpOnly/SameSite-Cookie-Sitzungen + CSRF-Token-Prüfung, sowie TOTP RFC 6238 + einmaligen Wiederherstellungscodes für privilegierte Team-Aktionen (`moderator`/`admin`).
- **Autorisierung:** Jede API-, Datei-, Export- und Jobaktion prüft `PolicyService.authorize(...)` mit Rolle, Kontozustand, MFA-Stand, Eigentümerschaft, Ressource, Version, aktiver Maßnahme (zeitpunktbasiert ohne Abhängigkeit von Ablaufjobs) und Zuständigkeit.
- **Freigaben und MFA:** Ein Freigabe-Code öffnet genau die freigegebene Revision, nie das ganze Projekt. Ein bestehendes MFA-Secret lässt sich nur aus einer per Code bestätigten Sitzung ersetzen und gilt weiter, bis der erste Code des neuen eingegeben ist. Wer erstmals nachweist, dass ihm die Adresse eines nie bestätigten Kontos gehört (Google-Login, Passwort-Reset), übernimmt es ohne alte Zugänge.
- **Limits:** Fehlversuche zählen je Konto und Anschluss sowie mit höherer Grenze je Konto insgesamt. Die Kontogrenze gilt nicht für Anschlüsse, von denen sich der Inhaber seit dem letzten Neustart vollständig angemeldet hat. Bekannte Grenze: Während eines verteilten Angriffs muss er von einem neuen Anschluss aus bis zu 5 Minuten (Passwort) oder 15 Minuten (Code) warten.

## ADR-005: Frontend-Stack & Code-Splitting
- **Entscheidung:** React 19.3.1 + Vite 8.4.3 + Three.js 0.187.0 (`Viewport3D` im gemeinsamen `packages/ui`).
- **Leistung & Trennung:** Öffentliche Routen (`/`, `/collections`, `/collections/:slug`, `/faq`, `/auth/*`) laden per `React.lazy` keinen Editor- und keinen Three.js-Code.
