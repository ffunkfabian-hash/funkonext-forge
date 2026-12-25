# Modul anschließen — Funkonext Forge (Core Contract `1.0.0`)

Dieses Dokument beschreibt verbindlich, wie die Fachmodule **`labels`** (Masterprompt 02) und **`spare-parts`** (Masterprompt 03) sowie spätere Generatoren an das gemeinsame Fundament angeschlossen werden — **ohne** eigenes Login, eigenes Projektformat, eigenen Exportdialog oder eigenes Moderationssystem.

## 1. Freigegebene Core-Version
- **`CORE_CONTRACT_VERSION`:** `1.0.0`
- **Einheiten & Koordinatensystem:** `mm` · `RH_Z_UP` (XY zentriert, Unterseite primäres Bauteil bei `Z = 0`)
- **Geometrie-Engine:** `manifold-3d@4.0.0` + `opentype.js@2.0.2` + `fflate@0.8.4` (`3MF Core Spec 1.2.3`)

## 2. Paketort & Paketgrenzen
- Beschriftungen: `packages/modules/labels` (`moduleId: "labels"`)
- Kleine Ersatzteile: `packages/modules/spare-parts` (`moduleId: "spare-parts"`)
- Erlaubte Importe laut `scripts/check-boundaries.mjs`: `@funkonext/contracts`, `@funkonext/core`, `@funkonext/geometry`, `@funkonext/ui`.
- **Verboten:** Eigene Kontotabellen, eigene Storage-Pfade, eigene Export-Endpunkte oder Importe aus dem Altprojekt `FORGE_ThreeJS`.

## 3. Pflichtartefakte je Fachmodul
1. **Parameterschema (JSON Schema Draft 2020-12)** in `packages/contracts` oder im Modul mit stabiler `schemaVersion` (SemVer).
2. **`ModuleManifest` & unveränderlicher `ModuleRelease`**:
   ```json
   {
     "moduleId": "labels",
     "moduleVersion": "1.0.0",
     "compatibleCoreRange": ">=1.0.0 <2.0.0",
     "schemaVersion": "1.0.0",
     "parameterSchemaRef": "internal://schemas/labels-parameters.json",
     "editorEntry": "internal://modules/labels/editor",
     "validateEntry": "internal://modules/labels/validate",
     "buildEntry": "internal://modules/labels/build",
     "templateProvider": "internal://modules/labels/templates",
     "moderationChecklistRef": "internal://checklists/labels",
     "supportedExports": ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"]
   }
   ```
3. **Validator (`validateParameters`)**: liefert strukturierte `StructuredIssue[]` mit Präfix `LABEL.*` bzw. `SPARE.*` und JSON-Pointer `fieldPaths`.
4. **Konstruktion (`buildGeometry`)**: nutzt `packages/geometry` (`getManifoldWasm`, `extrudeTextManifold`, `computeOffsetPrismaticContour`, `validateGeometryParts`), liefert `GeometryResult` inkl. `svgTopView` und kennzeichnet Kaufteile strikt als `role: "hardware_reference"`. Modelle entstehen in einem Thread ohne Datenbank: Nennen die Parameter private Dateien oder Messobjekte eines Mitglieds, **muss** das Modul sie in `loadPrivateData` mit den Rechten von `request.actorUserId` lesen und in `buildGeometry` nur das übergebene `privateData` verwenden. Solche Modelle werden nicht zwischengespeichert.
5. **UI-Slot in `EditorShell`**: liefert nur `parameterSlot` (nutzt `DimensionInput`, `ParameterField`, `MeasurementDiagram`) — Speichern, Konflikte, Revisionen, Passproben, ExportDialog und Einreichung kommen unverändert aus Core & `packages/ui`.
6. **Moderations-Checkliste**: versionierte Liste fachlicher Prüfpunkte für `ModerationService`.
7. **Startseite `/app/create/…`**: Eintrag in `apps/web/src/generators.tsx` und in der Routenliste von `packages/ui/src/helpers.ts`, sonst zeigt der direkte Aufruf „Seite nicht gefunden“.

## 4. Konformitätsprüfung vor Aktivierung
Jedes neue Modul muss bestehen:
1. `platform.registry.register(moduleImpl)` ohne Schema-/Release-Fehler.
2. `await platform.registry.runConformanceCheck(moduleId, moduleVersion)` -> `passed === true`.
3. `npm run check:boundaries` + `npm run typecheck` + `npm test`.
4. Einreichungs-, Remix- und öffentlicher Kollektions-Veröffentlichungsweg über `CommunityService` / `ModerationService` / `CatalogService`.

## Texte in anderen Sprachen

- Texte stehen auf Deutsch im Quelltext und sind zugleich der Schlüssel. Die Übersetzung setzt `packages/ui/src/i18n` beim Zeichnen ein; außerhalb von JSX (Seitentitel, eigenes DOM) nimmt man `tr("…")` aus `@funkonext/contracts`.
- Neue Texte gehören in `packages/contracts/src/locales/en.json`, Titel und Beschreibungen von Katalogmodellen in `en-catalog.json`. Wechselnde Teile heißen `{0}`, `{1}` …; Emojis vorn und Pfeile hinten bleiben weg.
- `npx tsx scripts/i18n-texts.ts` nennt fehlende Texte, `tests/i18n.test.ts` schlägt bei Lücken fehl.
- Exportdateien heißen nach dem Text auf dem Modell, sonst nach dem Titel. Welche Felder das sind, steht in `printedTexts` (`packages/contracts/src/export-name.ts`); ein neues Modul mit Text trägt sich dort ein.
- Zahlen und Daten formatiert man mit `textLocale()` statt `"de-DE"`. Anzeigenamen, Kommentare und Nachrichten von Mitgliedern bekommen `translate="no"`.
- `LegalPages.tsx` bleibt absichtlich deutsch.
