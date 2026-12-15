# Funkonext Forge – Etappe 0: Ist-Analyse & P0-Abnahmeplan

**Datum:** 15.12.2026 · **Branch:** `feat/forge-expansion-v2` (Basis: `main @ a6a340f`)  
**Geprüft gegen:** `Funkonext_Forge_Blueprint_Audit_und_Ausbauauftrag.md`

## 1. Verifizierter Ist-Zustand im Repository

| Bereich | Verifizierter Stand | Nachweis (Pfad) |
|---|---|---|
| **Core-Vertrag** | `1.0.0`, SQLite (`node:sqlite`, Migrationen `001`–`005`), Fastify-API, Cookie-Auth, CSRF, TOTP-MFA, Rollen (`guest`, `user`, `moderator`, `admin`), Audit-Log | `packages/contracts/`, `packages/core/`, `apps/api/src/app.ts` |
| **Hosting & Storage** | Render Free Docker-Container (`Dockerfile`, `apps/api/src/server.ts`), privater Supabase-Storage-Sync (`SupabaseSqliteSync` + `SupabaseBackedObjectStore`), optional Cloudinary Free (25 GB) für WebP-Bilder | `Dockerfile`, `packages/core/src/cloud-sync.ts`, `docs/DEPLOYMENT_GUIDE.md` |
| **Geometrie-Kernel** | `manifold-3d@4.0.0` (WASM CSG), `opentype.js@1.3.4`, `dejavu-fonts-ttf@2.37.3`, `qrcode@1.5.4`, `jsqr@1.4.0`, binärer STL- & 3MF-1.2.3-Exporter (`unit="millimeter"`) | `packages/geometry/src/` |
| **Bestehende Module** | 1. `core-reference-coupon@1.0.0` (Referenzkörper)<br>2. `labels@1.0.0` (5 Schildfamilien, 7 Vorlagen, QR, SVG, CSV-Serie)<br>3. `spare-parts@1.0.0` (6 Familien, 6 Vorlagen, Messprofile, Passproben)<br>4. `swap-tags@1.0.0` (4 Wechsel-Stecksysteme: Pilzkopf, Schwalbenschwanz, Bajonett, Magnet; 6 Vorlagen) | `packages/modules/labels/src/`, `packages/modules/spare-parts/src/` |
| **Gast-/Mitglied-Policy** | Gäste: Home, Kollektionen, FAQ, Rechtstexte, **zustandsloser kostenloser Kollektions-Customizer** (`/api/v1/public/collections/:slug/customizer|preview|export`). Mitglieder: Cloud-Projekte, Profil, Teilen, Community, Druckprofile, Messobjekte. | `apps/api/src/app.ts`, `apps/web/src/PublicCustomizerView.tsx` |
| **Prüfstand vor Ausbau** | `typecheck`: PASS · `check:boundaries`: PASS · `vitest`: 41/41 PASS · Chrome-E2E (320–1440 px): PASS (0 Errors) · **G3 (Slicer) & G4 (Realdruck): noch offen (nicht erfunden!)** | `tests/`, `scripts/verify-web-e2e.ts` |

## 2. P0-Maßnahmenplan & Akzeptanzkriterien (verbindlich umgesetzt in Etappe 1–5)

| P0-Thema | Konkrete Umsetzung | Akzeptanzbedingung / Test |
|---|---|---|
| **G1–G4 Prüfkette getrennt** | `QualityGateSummary` (`g1Geometry`, `g2Printability`, `g3Slicer`, `g4Physical`) in `packages/contracts/src/platform-foundation.ts`. G3/G4 bleiben ehrlich `not_run` ohne dokumentierten Nachweis. | Unit-Test prüft Trennung G1 vs. G2 und ehrliche G3/G4-Markierung. |
| **Drucker-/Material-Engine** | Zentrale Profile (`bambu-a1-mini` 180×180×180 / nutzbar 176×176, `bambu-p1s` 256³, `prusa-mk4`, `generic-220`) + `evaluatePrintabilityG2`. | Blocker bei >176 mm (z. B. 220-mm-Torten-Schablone oder große 180°-Hinge-Box auf A1 mini); Warnung bei ASA auf offenem Drucker. |
| **Connector-Registry** | Versionierte `CONNECTOR_REGISTRY` (`packages/contracts/src/connectors.ts`) für 8 Schnittstellen (4 Stecksysteme + Stempel-Bajonett + Knuckle-Scharnier + Walzen-Kern + 8-mm-Noppenstein) inkl. Teststück-Spezifikation. | Registry-Integritätstest + Kalibrier-Passproben-Export je kritischem Mechanismus. |
| **Risikoklassen & Piktogramm-Rechte** | `RiskClass` mit neutralen Hinweisen (kein unbelegtes „lebensmittelecht“, „kindersicher“ oder „ISO-zertifiziert“). 100 % eigene CC0-1.0 Vektor-Icons (`packages/geometry/src/icons.ts`, `isOfficialNormSign: false`). | Jedes Icon trägt explizite CC0-Lizenz; Risikohinweis wird im UI & Export-Manifest angezeigt. |
| **Sichere Eingaben & 2D-Plotter-Export** | Strikte Parameter-Normalisierung, NaN/Infinity-Fuzzing, begrenzte Polygon-/Pin-Zahlen; sauberer Millimeter-SVG & R12-DXF Exporter (`packages/geometry/src/plotter-export.ts`). | Parameter-Fuzzing-Test + SVG-ViewBox/mm- & DXF-Layer-Validierung. |
| **Connector-Graph im Klemmbaustein-Builder** | Diskrete Noppen-Belegung, Kollisionsprüfung, **Erkennung frei schwebender / unverbundener Steine**, BOM, farbgruppierte Druckplatten, 2×2-Kalibrierpaar (männlich + weiblich). | Unit-Test bestätigt Kollisions-Blocker, Floating-Warnung, BOM-Summe & 3MF-Export. |
| **Praxisdruck-Protokoll (G3/G4)** | Reproduzierbare Druck- & Slicer-Abnahmeanleitung (`docs/PHYSICAL_TEST_PROTOCOL.md`) inkl. 1-Klick-Testkörpern für Fabian (A1 mini / P1S). | Keine erfundenen Slicer-/Realdruck-Behauptungen im Code oder UI. |

## 3. Verifizierter Abschlussstand auf `feat/forge-expansion-v2`

- **Typecheck (`npm run typecheck`):** PASS (0 Fehler)
- **Paketgrenzen & Build (`npm run build`):** PASS (`check:boundaries` grün, `ExpansionStudioViews` sauber im Lazy-Chunk 9,96 kB gzip, Three.js auf öffentlichen Seiten `false`)
- **Vitest (`npm test`):** **5/5 Testdateien · 55/55 Tests PASS** (inkl. `tests/expansion-audit.test.ts` mit 14 Audit-/Geometrie-/Plotter-/Connector-Graph-/Fuzzing-Tests)
- **Headless Chrome E2E (`npx tsx scripts/verify-web-e2e.ts`):** **PASS · `exceptions=0 consoleErrors=0`** (Gast-Nav exakt `Home / Kollektionen / FAQ`, 5 Breakpoints 320–1440 px, **37 kuratierte Kollektionsvorlagen**, alle Studios inkl. interaktivem Klemmbaustein-Builder Grid + Connector-Graph + BOM geprüft)
- **Offene physische Gates (ehrlich dokumentiert):** **G3 (Slicer)** und **G4 (Realdruck auf Bambu A1 mini / P1S)** sind als `not_run` markiert und in `docs/PHYSICAL_TEST_PROTOCOL.md` abnahmebereit hinterlegt.
