# Funkonext Forge — Fachmodul „Beschriftungen und Schilder“ (`labels@1.0.0`)

Dieses Dokument beschreibt Aufbau, zentrale Fundament-Erweiterungen, Geometriedefinitionen, Prüfungen und bekannte Grenzen des ersten produktiven Fachmoduls **`labels@1.0.0`** auf dem gemeinsamen Fundament **Core `1.0.0`**.

---

## 1. Architektur & Paketgrenzen

- **Modul-Paket:** `packages/modules/labels` (`@funkonext/module-labels`)
- **Registrierung:** einmalig in der zentralen `ModuleRegistry` (`registerLabelsModule(platform)` in `apps/api/src/app.ts` und `apps/worker/src/worker.ts`)
- **Einstiegsroute:** `/app/create/labels` (nur für angemeldete, aktive Mitglieder); gespeicherte Projekte öffnen sich regulär über `/app/projects/:projectId` im gemeinsamen `EditorShell` + `Viewport3D`.
- **API-Endpunkte:** ausschließlich unter `/api/v1`:
  - `GET /api/v1/labels/fonts` (kuratierter Schriftkatalog)
  - `GET /api/v1/labels/templates` (12 parametrische Startvorlagen, davon 5 Visitenkarten)
  - `POST /api/v1/labels/svg-report` (sichere SVG-Importprüfung mit `SvgImportReport`)
  - `POST /api/v1/labels/batches/csv-preview` & `POST /api/v1/labels/batches/csv-run` (CSV-Seriendienst über `BatchService`)
  - `GET /api/v1/batches/:batchId/download` (Batch-ZIP-Download)
  - `GET /api/v1/moderation/checklist/:moduleId` (modulspezifische Moderations-Prüfliste)

---

## 2. Zentral ergänzte Fundament-Fähigkeiten (wiederverwendbar für weitere Module)

Gemäß Masterprompt 01 & 02 wurden alle übergreifenden Fähigkeiten zentral im Fundament statt modulspezifisch ergänzt:

| Fähigkeit | Zentraler Ort | Nutzung |
|---|---|---|
| **Kuratierter Schriftkatalog & Multi-Line-Shaping** (`dejavu-fonts-ttf@2.37.3`, `opentype.js@2.0.2`, NFC-Normalisierung, `shrink_to_fit`, kein Systemfont-Fallback) | `packages/geometry/src/fonts.ts` | `labels` + zukünftige Module mit Beschriftungen |
| **Sicheres SVG-2D-Subset & `SvgImportReport`** (`path`, `rect`, `circle`, `ellipse`, `polygon`, `polyline`, alle Pfadbefehle, `<g transform>`, `fill`/`display`/`visibility` samt Vererbung, `fill-rule`, Ablehnung von `<script>`/`on*`/`foreignObject`/DTD/externen URLs/`<image>`/`<text>`) | `packages/geometry/src/svg-geometry.ts` | `labels` (Logos & Konturen) + zukünftige 2D-Profile |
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

## 5. Prüfungen und Verhalten der Generatoren

- **3MF:** Farbkörper, deren Begrenzungsboxen sich berühren, bilden ein Druckobjekt mit mehreren Bestandteilen (`groupTouchingParts`). Getrennte Teile hält der Generator auf mindestens einer Achse 0,1 mm auseinander.
- **Baugruppenprüfung** (`validatePartAssembly`, immer in den Qualitäten `standard` und `export`, in der Vorschau nur bis 6000 Dreiecke, `PREVIEW_ASSEMBLY_MAX_TRIANGLES`): meldet überschnittene Farbkörper, schwebende Teile und lose Bruchstücke als Warnung.
- **Begrenzte Eingaben:** Die Grenzen stehen in `packages/contracts/src/platform-foundation.ts` und gelten für Oberfläche und Generator. Weicht der verwendete Wert von der Eingabe ab, erscheint `…PARAMETER_CLAMPED` oder, bei Klappbox, Wechselschild, Stempel und Klemmbaustein, eine Bereichssperre. Unlesbare Zahlen („abc“, „1.000,5“) meldet `…PARAMETER_UNREADABLE` bzw. `…PARAMETER_CLAMPED`; gebaut wird dann mit dem Standardwert.
- **Grenzen je Produkt:** Stempel und Backformen haben innerhalb der allgemeinen Grenzen engere je Produkt (`STAMP_CRAFT_KIND_PARAMETER_BOUNDS`). Wird ein Maß dadurch verändert, erscheint `CRAFT.PARAMETER_CLAMPED`. Handstempel, in denen die Griffaufnahme keine 1,2 mm Wand behält, sperrt `CRAFT.STAMP_TOO_SMALL` mit der Mindestgröße der Form.
- **Text:** passt er auch in kleinster Schrift nicht, sperrt `…TEXT_OVERFLOW` den Export. Zeichen, die es in der Schrift nicht gibt (zum Beispiel 日本 oder viele Emoji), sperrt `CORE.FONT_MISSING_GLYPHS` in allen Modulen.
- **Piktogramm-Codes:** E001 ist Notausgang links, E002 rechts (ISO 7010). Frühere Versionen hatten beide vertauscht, deshalb warnt der CSV-Import mit `SIGN.CSV_CODE_REASSIGNED`. Andere frühere Codes (`legacyCodes`) gelten weiter.
- **Katalogmaße:** `apps/api/src/catalog-dimensions.json` enthält die gemessenen Maße aller Einträge. Nach jeder Änderung an einem Generator oder am Katalog neu erzeugen: `npx tsx scripts/measure-catalog.ts` (etwa 2,5 Minuten). `tests/catalog-library.test.ts` schlägt fehl, wenn Maß und Geometrie auseinanderlaufen.
- **SVG-Import:** Gebaut werden nur sichtbare, gefüllte Flächen. Inhalte von `defs`, `clipPath`, `mask` und `symbol` sowie Verborgenes bleiben weg. Linien ohne Füllung, `<use>`, Beschnitt und beschädigte Pfade meldet `LABEL.SVG_UNSUPPORTED_FEATURE` mit einem Hinweis zur Abhilfe.
- **Skådis:** Die Haken passen in ein 5 mm dickes Brett mit 5×15-mm-Schlitzen im 40-mm-Raster (`SKADIS_HANGER`, 5,3 mm Spalt). `tests/review-geometry.test.ts` hängt jede Hakenart rechnerisch ein.
- **Stützen:** Ohne Stützen drucken Gridfinity-Boxen, Bodengitter, J-Haken, Kabelclips, Kabelschilder und die Tischklemme (sie liegt auf dem Rücken). Doppelgabel, Ringhalter, Doppelhaken und die Skådis-Ablage brauchen welche; das meldet `ORG.SUPPORT_NEEDED`, und `supportFree` in den Metadaten ist dann `false`.
- **Gridfinity:** Boxen stapeln in ganzen Einheiten von 7 mm, die Frontschrift liegt unter der Auflage.
- **Klemmbausteine:** Über 1,5 mm Wandstärke bekommt die Wand unten Aussparungen für die Noppen des Steins darunter.
- **Wechselschild:** Beim Bajonett begrenzt der Generator das Spiel so, dass der Kopf je Seite mindestens 0,35 mm greift. Zwei Magnete müssen in Breite und Länge passen, sonst sperrt `LABEL.SWAP_MAGNET_TOO_LARGE`.
- **Klappbox:** Die Scharnierachse liegt auf halber Höhe von Boden plus Deckel. Arme oberhalb des eigenen Randes müssen im Spalt bleiben, sonst schließt die Box nicht. `tests/catalog-library.test.ts` klappt jede Form in mehreren Größen rechnerisch zu. `BOX.SNAP_FINGER_STRESS` warnt, wenn sich der Verschlussfinger rechnerisch um mehr als 1,5 % dehnt (er steht beim Druck und biegt sich quer zu den Schichten, wo PLA und PETG weit unter ihren üblichen 2 bis 3 % nachgeben), `BOX.SNAP_FINGER_WEAK`, wenn er bei sehr hohem Deckel kaum hält. Ein Scharnierglied ist höchstens 10 mm lang, weil der Bolzen darin frei überbrückt gedruckt wird; breite Boxen bekommen deshalb mehr Glieder. An den runden Gelenkgliedern gibt es kleine Überhänge über 45°, die ohne Stützen gedruckt werden.
- **Schablonen:** Innenteile werden mit 1,4 mm breiten Stegen gehalten. Geht das nicht, sperrt `CRAFT.STENCIL_LOOSE_ISLANDS` den Export.

## 6. Spiele, Pillendosen und Visitenkarten

- **Spiele & Figuren (`tabletop-games`):** `tabletop-games.ts` (Generator), `tabletop-shapes.ts` (Formen und Würfel), `tabletop-custom.ts` (eigene Figuren). Baukasten und Zeichnung liegen in `packages/contracts/src/game-objects.ts`; Editor und Generator nutzen dieselben Funktionen, deshalb zeigt die Zeichenfläche genau den gedruckten Umriss.
- **Stützenfrei:** Ragt ein Baukasten-Teil über das darunter hinaus, ergänzt `buildFigureStack` eine 45°-Schräge.
- **Druckplatten:** Passt ein Set nicht aufs Bett, teilt `layoutPlate` es auf. Jede Platte wird einzeln heruntergeladen.
- **Pillendose (`organizerFamily: "pill_box"`, `pill-care.ts`):** ein Deckel je Tag in einer schrägen Führung, `pillFitMm` ist das Spiel je Seite. Das erste Fach des Tages liegt hinten und wird beim Ziehen zuerst frei.
- **Pillenteiler (`pill_cutter`):** für Trapezklingen aus dem Teppichmesser. Hersteller nennen 60–62 mm Länge, 18,7–19 mm Höhe und 0,6–0,65 mm Dicke, die Maße sind einstellbar. Geklemmt wird mit einer Schraube M3 × 16.
- **Kontakt-QR-Code:** `packages/contracts/src/contact-qr.ts` schreibt und liest das Format MECARD. Leere Felder fehlen im Code, damit seine Module groß bleiben.

## 7. Zeichenfenster, Schriften und Druckhilfe

- **Zeichenfenster:** `apps/web/src/DesignWindow.tsx` bedient Schilder, Visitenkarten und gezeichnete Spielobjekte. Das Rechnen mit Rahmen steht ohne Oberfläche in `design-model.ts`; `labelAdapter` und `drawingAdapter` übersetzen zwischen Fenster und Parametern.
- **Maßgeblich ist der Generator:** Er liefert `designItems`, `designOutline` und `designBorder` als Metadaten mit. Das Fenster zeigt damit genau den gedruckten Umriss und verschiebt ihn beim Ziehen nur mit.
- **Formen auf Schildern:** `shapeBlocks` mit `knockout` (Aussparung) und `group`. Die Außenkontur kann jede geeignete Form der Bibliothek sein (`outline.kind: "shape"`).
- **Formenbibliothek:** `packages/contracts/src/shape-library.ts`, selbst gezeichnet, jede Form auf einem Feld von 100 × 100.
- **Schriften:** `packages/geometry/src/fonts.ts`. Fehlt einer Schrift ein Zeichen, springt DejaVu Sans ein. Alle Generatoren mit Text nehmen `textFontId` an; eine unbekannte Kennung ergibt die Standardschrift. Neue Schrift: Paket in `packages/geometry/package.json`, Eintrag in `FONT_FAMILIES` (`fonts.ts`), danach `npm run font-samples` und `npm run licenses` ausführen und die Liste in `LegalPages.tsx` ergänzen.
- **Rückgängig:** `apps/web/src/history.tsx`. Schnelle Änderungen innerhalb von 700 ms zählen als ein Schritt, jede Aktion im Zeichenfenster als eigener.
- **Material und Farbwechsel:** `packages/ui/src/print-help.ts` schätzt aus Volumen und Oberfläche, ohne Stützen und Spülabfall. Ein Farbwechsel nach Höhe wird nur vorgeschlagen, wenn die Farben übereinanderliegen.

## 8. Schlüsselanhänger

Das Modul `keychain-tags` übernimmt den Ebenen-Kern der Keychain Forge. Was schon da ist und was noch kommt, steht in `docs/KEYCHAIN_UEBERNAHME.md`.

- **Aufbau:** Datentyp und Grenzen in `packages/contracts/src/keychain-tags.ts`, Geometrie in `keychain-build.ts`, Prüfung und Freigabe in `keychain-tags.ts`, übernommene Vorlagen in `keychain-designs.ts`, Startvorlagen in `keychain-templates.ts`.
- **Schriftzug oder Entwurf:** `family: "word"` baut den Anhänger aus einem Wort (Kontur, Kapsel, Platte). `family: "design"` besteht aus frei bearbeitbaren Ebenen.
- **Größe ändern:** `scaleTagLayers` vergrößert den Entwurf, Öse, Bohrungen und Skalen behalten ihr Maß.
- **QR-Codes:** Jeder Code wird zurückgelesen. `TAG.QR_COVERED` meldet, wenn Schrift, ein anderes Teil, der freie Ring oder der Rand ihn verdeckt, `TAG.QR_CONTRAST` zu schwache oder vertauschte Farben.
- **Rückseite:** `setTagSocket` (`packages/contracts/src/tag-rear.ts`) legt eine Aufnahme aus gewöhnlichen Ebenen in die Rückseite, `rearModuleModel` baut das Teil dazu. Mit `rearModule` druckt es neben dem Anhänger mit, seine Höhe richtet sich nach dem Umriss. Schriftzüge bekommen dafür eine volle Grundform (`fitWordToSocket`).
- **Rechenzeit:** `TAG.TOO_INTRICATE` lehnt überladene Entwürfe ab, bevor sie den Server minutenlang belegen. Für Aufsätze gilt eine eigene, engere Grenze, weil sie räumlich aus allen anderen Farben geschnitten werden.

## 9. Schrank Forge

Das Modul `cabinet-planner` (`packages/modules/labels/src/cabinet-planner.ts`, Planlogik in `packages/contracts/src/cabinet-plan.ts`) baut die Teile eines Schrankplans für die Seite `/schrank`. Es steht nicht im Katalog. Herkunft, Messvergleich und Grenzen stehen in `docs/KEYCHAIN_UEBERNAHME.md` › „Etappe 7 im Einzelnen“.

- **Grenzen:** höchstens 60 Module, 200 Druckteile (Kacheln der Bodenmatte mitgezählt) und 150.000 Dreiecke je Plan, nutzbares Druckbett mindestens 100 × 100 mm. Pläne darüber lehnt `parseCabinetPlan` ab, die Schnittstelle antwortet mit 422. Die Dreiecke zählt `cabinetTriangleEstimate` vor dem Bauen aus den Werten der Module; für Schilder steht die Zahl der Konturpunkte je Zeichen in der erzeugten Tabelle `cabinet-label-costs.ts` (`npm run cabinet-label-costs` nach einer Änderung der Schriften, `tests/cabinet-geometry.test.ts` zählt an der Schrift nach). Das Modul zählt die Schilder vor dem Bauen selbst mit der Schrift (`CABINET_TRIANGLE_GUARD`, 165.000) und liefert darüber den Blocker `CABINET.PLAN_INVALID` statt Teilen.
- **Rechen-Thread:** Die 3D-Montage kommt als fertiges JSON aus dem Rechen-Thread (`previewJson`), das Druckpaket samt STL, 3MF und ZIP ebenso (`cabinetPackage` → `buildCabinetPackage`); der Thread des Servers reicht nur Bytes durch (unter 100 ms für den größten erlaubten Plan, im Test gemessen). Vorschauen der Schrank Forge werden nicht zwischengespeichert. Eine einzelne Datei (`entry`) baut nur ihre Teile.
- **Zugriffslimits je Anschluss:** 60 3D-Ansichten und 6 Druckpakete je Minute (Passprobe und einzelne Dateien über 30.000 Dreiecke zählen als Paket), dazu höchstens zwei Pakete zugleich je Server (429 `CABINET.RATE_LIMIT` bzw. `CABINET.BUSY`, jeweils mit einem Satz für die Seite). Begründung und Messwerte in `docs/KEYCHAIN_UEBERNAHME.md` › „Etappe 7 im Einzelnen“.
