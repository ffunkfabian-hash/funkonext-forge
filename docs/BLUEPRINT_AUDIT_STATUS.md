# Funkonext Forge – Etappe 0: Ist-Analyse & P0-Abnahmeplan

**Datum:** 16.12.2026 · **Branch:** `main`  
**Geprüft gegen:** `Funkonext_Forge_Blueprint_Audit_und_Ausbauauftrag.md`

## 1. Verifizierter Ist-Zustand im Repository

| Bereich | Verifizierter Stand | Nachweis (Pfad) |
|---|---|---|
| **Core-Vertrag** | `1.0.0`, SQLite (`node:sqlite`, Migrationen `001`–`013`), Fastify-API (133 Routen + OpenAPI 3.1), Cookie-Auth, CSRF, TOTP-MFA, Rollen (`guest`, `user`, `moderator`, `admin`), Audit-Log, Content-Safety-Guard & EU-DSA Notice-and-Takedown | `packages/contracts/`, `packages/core/`, `apps/api/src/app.ts` |
| **Hosting, Storage & SEO** | Render Free Docker-Container (`Dockerfile`, `apps/api/src/server.ts`), privater Supabase-Storage-Sync, optional Cloudinary Free für WebP-Fotos, dynamische `robots.txt`, `sitemap.xml` (mit Google Image Sitemap), serverseitige HTML-Meta/OG/JSON-LD-Injektion (`WebApplication`, `3DModel`, `FAQPage`, `CollectionPage`, `BreadcrumbList`) | `Dockerfile`, `apps/api/src/server.ts`, `apps/api/src/seo.ts`, `apps/web/src/seo-client.ts`, `docs/DEPLOYMENT_GUIDE.md` |
| **Geometrie-Kernel & 3D-Vorschau** | `manifold-3d@4.0.0` (WASM CSG), `opentype.js@2.0.2`, `dejavu-fonts-ttf@2.37.3`, `qrcode@1.5.4`, `jsqr@1.4.0`, `fflate@0.8.4`, binärer STL- & 3MF-1.2.3-Exporter (`unit="millimeter"`), 40 CC0-1.0-Vektor-Icons, serverseitiger 3D-Studio-PNG-Vorschaurenderer (`v5`, 2× SSAA, SSAO, Kontaktschatten, LRU-Cache) | `packages/geometry/src/` |
| **Module & Katalog** | 13 Module (`core-reference-coupon`, `labels`, `spare-parts`, `swap-tags`, `stamp-craft`, `hinge-box`, `brick-builder`, `gadgets-3d`, `din-signs`, `organizer-systems`, `tabletop-games`, `keychain-tags`, `cabinet-planner`; letzteres ohne Katalogeintrag, eigene Seite `/schrank`, siehe `docs/KEYCHAIN_UEBERNAHME.md` › „Etappe 7 im Einzelnen“), **8.137 druckfertige Modelle** in **12 Kategorien** (0 nicht baubar), verfeinerter Social Hub (Likes, Für dich/Gefolgt/Top/Empfehlungen, Top-Maker & Folgen-System, strukturierte Druck-Galerie/Makes mit Drucker, Filament & Passform-Feedback, Nutzer-Kollektionen, Speichern, Melden — weiterhin 100 % ohne Kommentare) | `packages/modules/`, `apps/api/src/catalog-library.ts` |
| **Gast-/Mitglied-Policy** | Gäste sehen alles: Home, Kollektionen, FAQ, Rechtstexte, jede Vorlage mit ihren Werten und als Drehansicht aus Bildern (`/api/v1/public/collections/:slug/customizer|preview|spin`, ohne eigene Werte und ohne Modelldaten), Schrank-Vorlagen und Paracord-Anleitungen. **Ändern, Speichern und Herunterladen braucht ein bestätigtes Konto** (sonst 401/403, geprüft in `tests/anmeldeschranke.test.ts`). Mitglieder: Anpassen und Export, Profil, Teilen, Community, Druckprofile, Messobjekte. | `apps/api/src/app.ts`, `apps/web/src/PublicCustomizerView.tsx` |
| **Prüfstand vor Ausbau** | `typecheck`: PASS · `check:boundaries`: PASS · `vitest`: 41/41 PASS · Chrome-E2E (320–1440 px): PASS (0 Errors) · **G3 (Slicer) & G4 (Realdruck): noch offen (nicht erfunden!)** | `tests/`, `scripts/verify-web-e2e.ts` |

## 2. P0-Maßnahmenplan & Akzeptanzkriterien (verbindlich umgesetzt in Etappe 1–5)

| P0-Thema | Konkrete Umsetzung | Akzeptanzbedingung / Test |
|---|---|---|
| **G1–G4 Prüfkette getrennt** | `QualityGateSummary` (`g1Geometry`, `g2Printability`, `g3Slicer`, `g4Physical`) in `packages/contracts/src/platform-foundation.ts`. G3/G4 bleiben ehrlich `not_run` ohne dokumentierten Nachweis. | Unit-Test prüft Trennung G1 vs. G2 und ehrliche G3/G4-Markierung. |
| **Drucker-/Material-Engine** | Herstellerunabhängige Profile nach Druckbettgröße (Vorgabe `universal-180`, nutzbar 176³; dazu `generic-220`, `generic-256`, `generic-300`, `prusa-mk4`) oder eigene Maße als `custom:BreitexTiefexHöhe` + `evaluatePrintabilityG2`. `bambu-a1-mini` und `bambu-p1s` bleiben für ältere Projekte gültig. | Blocker bei >176 mm (z. B. 220-mm-Torten-Schablone oder große 180°-Hinge-Box auf einem 180-mm-Bett); Warnung bei ASA auf offenem Drucker. |
| **Connector-Registry** | Versionierte `CONNECTOR_REGISTRY` (`packages/contracts/src/connectors.ts`) für 9 Schnittstellen (4 Stecksysteme + Stempel-Bajonett + Knuckle-Scharnier + Walzen-Kern + 8-mm-Noppenstein + Herausnehmbarer 3D-Gadget-Snap-Käfig) inkl. Teststück-Spezifikation. | Registry-Integritätstest + Kalibrier-Passproben-Export je kritischem Mechanismus. |
| **Risikoklassen & Piktogramm-Rechte** | `RiskClass` mit neutralen Hinweisen (kein unbelegtes „lebensmittelecht“, „kindersicher“ oder „ISO-zertifiziert“). 100 % eigene CC0-1.0 Vektor-Icons (`packages/geometry/src/icons.ts`, `isOfficialNormSign: false`). | Jedes Icon trägt explizite CC0-Lizenz; Risikohinweis wird im UI & Export-Manifest angezeigt. |
| **Sichere Eingaben & 2D-Plotter-Export** | Strikte Parameter-Normalisierung, NaN/Infinity-Fuzzing, begrenzte Polygon-/Pin-Zahlen; sauberer Millimeter-SVG & R12-DXF Exporter (`packages/geometry/src/plotter-export.ts`). | Parameter-Fuzzing-Test + SVG-ViewBox/mm- & DXF-Layer-Validierung. |
| **Connector-Graph im Klemmbaustein-Builder** | Diskrete Noppen-Belegung, Kollisionsprüfung, **Erkennung frei schwebender / unverbundener Steine**, BOM, farbgruppierte Druckplatten, 2×2-Kalibrierpaar (männlich + weiblich). | Unit-Test bestätigt Kollisions-Blocker, Floating-Warnung, BOM-Summe & 3MF-Export. |
| **Praxisdruck-Protokoll (G3/G4)** | Reproduzierbare Druck- & Slicer-Abnahmeanleitung (`docs/PHYSICAL_TEST_PROTOCOL.md`) inkl. 1-Klick-Testkörpern für Fabian (A1 mini / P1S). | Keine erfundenen Slicer-/Realdruck-Behauptungen im Code oder UI. |

## 3. Verifizierter Abschlussstand auf `main`

- **Typecheck (`npm run typecheck`):** PASS (0 Fehler)
- **Paketgrenzen & Build (`npm run build`):** PASS (`check:boundaries` grün, Three.js auf öffentlichen Seiten `false`)
- **Vitest (`npm test`):** **5/5 Testdateien · 61/61 Tests PASS** (inkl. 3D-Manifold-Prüfung für alle 14 3D-Gadgets + 7 Hinge Boxes mit `0,0000 mm³` Überlappung, Maker-Folgen & Druck-Galerie/Makes, Content-Safety/DSA-Takedown, 3D-PNG-Thumbnails & Technical SEO `robots.txt` / `sitemap.xml` / JSON-LD)
- **Gesamt-Katalog-Audit:** **5.409 / 5.409 Modelle** über 9 Kategorien mit **0 Validierungs-Blockern**, **0 doppelten Slugs**, **0 offenen API/Frontend-Brüchen**, **5 Sprachen × 82 Keys (0 fehlend)**
- **Headless Chrome E2E (`npx tsx scripts/verify-web-e2e.ts`):** **PASS · `exceptions=0 consoleErrors=0`** (Gast-Nav exakt `Home / Kollektionen / FAQ`, 5 Breakpoints 320–1440 px, Mobile/Tablet-Studios, alle Generatoren & Community Hub geprüft)
- **Offene physische Gates (ehrlich dokumentiert):** **G3 (Slicer)** und **G4 (Realdruck auf Bambu A1 mini / P1S)** sind als `not_run` markiert und in `docs/PHYSICAL_TEST_PROTOCOL.md` abnahmebereit hinterlegt.
