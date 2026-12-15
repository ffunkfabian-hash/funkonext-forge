# Funkonext Forge — Fachmodul „Beschriftungen und Schilder“ (`labels@1.0.0`)

Dieses Dokument beschreibt Aufbau, zentrale Fundament-Erweiterungen, Geometriedefinitionen, Prüfungen und bekannte Grenzen des ersten produktiven Fachmoduls **`labels@1.0.0`** auf dem gemeinsamen Fundament **Core `1.0.0`**.

---

## 1. Architektur & Paketgrenzen

- **Modul-Paket:** `packages/modules/labels` (`@funkonext/module-labels`)
- **Registrierung:** einmalig in der zentralen `ModuleRegistry` (`registerLabelsModule(platform)` in `apps/api/src/app.ts` und `apps/worker/src/worker.ts`)
- **Einstiegsroute:** `/app/create/labels` (nur für angemeldete, aktive Mitglieder); gespeicherte Projekte öffnen sich regulär über `/app/projects/:projectId` im gemeinsamen `EditorShell` + `Viewport3D`.
- **API-Endpunkte:** ausschließlich unter `/api/v1`:
  - `GET /api/v1/labels/fonts` (kuratierter Schriftkatalog)
  - `GET /api/v1/labels/templates` (7 parametrische Startvorlagen)
  - `POST /api/v1/labels/svg-report` (sichere SVG-Importprüfung mit `SvgImportReport`)
  - `POST /api/v1/labels/batches/csv-preview` & `POST /api/v1/labels/batches/csv-run` (CSV-Seriendienst über `BatchService`)
  - `GET /api/v1/batches/:batchId/download` (Batch-ZIP-Download)
  - `GET /api/v1/moderation/checklist/:moduleId` (modulspezifische Moderations-Prüfliste)

---

## 2. Zentral ergänzte Fundament-Fähigkeiten (wiederverwendbar für weitere Module)

Gemäß Masterprompt 01 & 02 wurden alle übergreifenden Fähigkeiten zentral im Fundament statt modulspezifisch ergänzt:

| Fähigkeit | Zentraler Ort | Nutzung |
|---|---|---|
| **Kuratierter Schriftkatalog & Multi-Line-Shaping** (`dejavu-fonts-ttf@2.37.3`, `opentype.js@1.3.4`, NFC-Normalisierung, `shrink_to_fit`, kein Systemfont-Fallback) | `packages/geometry/src/fonts.ts` | `labels` + zukünftige Module mit Beschriftungen |
| **Sicheres SVG-2D-Subset & `SvgImportReport`** (`path`, `rect`, `circle`, `ellipse`, `polygon`, `<g transform>`, `fill-rule`, Ablehnung von `<script>`/`on*`/`foreignObject`/DTD/externen URLs/`<image>`/`<text>`) | `packages/geometry/src/svg-geometry.ts` | `labels` (Logos & Konturen) + zukünftige 2D-Profile |
| **QR-Code-Geometrie & digitaler Rücklesetest** (`qrcode@1.5.4`, 4-Modul-Ruhezone, unabhängiger `jsqr@1.4.0`-Decode aus gerasterter Geometrie) | `packages/geometry/src/qr.ts` | `labels` + Kennzeichnungsmodule |
| **RFC-4180 CSV-Parser, kollisionsfreie Dateinamen & Formelschutz** | `packages/core/src/csv.ts` | `BatchService` für alle Module |
| **Eigentümergebundene Asset-Auflösung & Asset-Remapping beim Projektimport** | `packages/core/src/services-workspace.ts` | Portabler Transfer (`ProjectTransferPackage`) & Fremd-Asset-Sperre (`CORE.ASSET_FORBIDDEN`) |
| **Passproben-Anwendung für `normal_offset`** (`/parameters/marking/clearanceNormalMm`, `/parameters/mounting/clearanceNormalMm`) | `packages/core/src/services-workspace.ts` (`FitTestService`) | `labels` (Einlagen, Halter, Ständer) & Ersatzteile |

---

## 3. Verbindliche Geometriedefinitionen

- **Einheit & Koordinaten:** Millimeter (`mm`), `RH_Z_UP`, Plattenunterseite bei `Z = 0`, Vorderseite bei `Z = size.thicknessMm`.
- **Senkkegel (`countersink`):** `angleDeg` ist der **volle Öffnungswinkel** $\alpha$; Tiefe $h = \frac{D - d}{2 \tan(\alpha / 2)}$, beginnend exakt an der Plattenoberseite `Z = size.thicknessMm` (unabhängig von erhabener Beschriftung).
- **Geneigter Ständerschlitz (`stand`):** `angleDeg` $\in (0, 90]$ gegenüber der horizontalen Standfläche; `slotDepthMm` wird **entlang der geneigten Einschubachse** gemessen (`blockHeight = baseThicknessMm + slotDepthMm * sin(angleDeg)`).
- **Bündige Einlage (`flush_inlay`) & Halter/Ständer:** `clearanceNormalMm` ist der geometrische **Normal-Konturabstand pro Seite** (`CrossSection.offset(-clearanceNormalMm)` für Einlagen, Gesamtspiel $= 2 \times \text{clearanceNormalMm}$).
- **Schablonen (`stencil`):** Modus `through_cut`; jede eingeschlossene Insel (`A`, `B`, `O` usw.) wird per `CrossSection.decompose()` geprüft. Ohne verbindende automatische oder manuelle Stege blockiert `LABEL.STENCIL_ISLAND_UNCONNECTED`.
- **QR-Codes:** `moduleWidthMm = widthMm / (N + 8)` mit geschützter 4-Modul-Ruhezone auf allen vier Seiten; nur 90°-Drehungen; nur `raised` und `flush_inlay`.

---

## 4. Bekannte Grenzen (Version 1.0.0)

1. **Kein physischer Druckscan / Slicer-Lauf im Server:** Der automatische QR-Prüfschritt führt einen echten digitalen Rücklesetest aus der gerasterten 2D-Geometrie durch (`jsqr`). `checks.slicer` und `checks.physical_print` bleiben ehrlich auf `not_run`.
2. **Kein SVG-`<text>`-Rendering und keine Raster-Vektorisierung:** SVG-Text muss vor dem Upload in Pfade umgewandelt sein; `<image>` wird bewusst mit klarem Importbericht abgelehnt.
3. **Einschubhalter-Kontur:** In Version 1 auf `rectangle` und `rounded_rectangle` beschränkt (Einschuböffnung oben `+Y`).
4. **RTL-/komplexe Ligatur-Skripte (Arabisch/Hebräisch):** Die aktuelle `opentype.js`-Shaping-Strecke deckt lateinische Schriften inkl. Umlauten, Akzenten und kombinierenden NFC-Zeichen ab; komplexe BiDi-Formung ist als Ausbaupunkt markiert.
