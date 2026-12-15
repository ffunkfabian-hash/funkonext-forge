# Funkonext Forge — Fachmodul „Kleine Ersatzteile“ (`spare-parts@1.0.0`)

Dieses Dokument beschreibt Aufbau, zentrale Fundament-Erweiterungen, die 6 unterstützten Teilefamilien, Passungs- und Toleranzsemantik sowie bekannte Grenzen von **`spare-parts@1.0.0`** auf Core **`1.0.0`**.

---

## 1. Architektur & Registrierung

- **Modul-Paket:** `packages/modules/spare-parts` (`@funkonext/module-spare-parts`)
- **Zentrale Registrierung:** einmalig über `registerSparePartsModule(platform)` in `apps/api/src/app.ts` und `apps/worker/src/worker.ts` (`ModuleManifest` mit `internal://`-Einträgen und unveränderlichem `ModuleRelease` `spare-parts-1.0.0-r1`).
- **Einstiegsroute:** `/app/create/spare-parts` (nur für aktive verifizierte Mitglieder); Projekte öffnen regulär über `/app/projects/:projectId` im gemeinsamen `EditorShell` + `Viewport3D`.
- **API-Endpunkte unter `/api/v1`:**
  - `GET /api/v1/spare-parts/templates` (6 kuratierte Startvorlagen, alle 6 Familien)
  - `GET /api/v1/spare-parts/measurement-schemas` (6 definierte Messschemata)
  - `GET /api/v1/moderation/checklist/spare-parts` (fachliche Review-Checkliste)

---

## 2. Zentral ergänzte Core-Fähigkeiten

| Ergänzung | Datei | Zweck |
|---|---|---|
| **Eigentümerprüfung für `referenceObjectRevisionId` in Projektparametern** | `packages/core/src/services-workspace.ts` | Erzwingt `CORE.REF_OBJECT_FORBIDDEN` auch bei Referenz-IDs tief im Parameterobjekt; bindet alle referenzierten Messrevisionen automatisch in `DependencyManifest` & `inputDigest`. |
| **Remapping von `referenceObjectRevisionId` bei `importTransferPackage`** | `packages/core/src/services-workspace.ts` | Portabler Import (`forge-project.json`) legt neue private Referenzobjekte für das empfangende Konto an und biegt Parameter-IDs konsistent um. |
| **Datenschutzsicheres Referenz-Scrubbing & Remix-Remapping** | `packages/core/src/services-platform.ts` | `submitProject` ersetzt private `referenceObjectRevisionId` in der Veröffentlichungsrevision durch bereinigte Mess-Snapshots (ohne private Notizen/Fotos/Original-IDs); `remixPost` erstellt neue private Referenzen beim Remixenden. |
| **Allowlist für Passproben-Zielpfade & `spare-parts`-Anwendung** | `packages/core/src/services-workspace.ts` | Verhindert beliebige JSON-Patches (`CORE.FIT_PATH_FORBIDDEN`), unterstützt `/parameters/interface/fitDefinition/clearance/valueMm` und prüft `geometryDigest` in `checkTransferability`. |

---

## 3. Unterstützte Teilefamilien & Varianten (`spare-parts@1.0.0`)

1. **`cap` (Kappen & Hülsen):** `round_closed`, `round_sleeve` (ohne versteckten Boden), `rounded_rect_closed`, `rounded_rect_sleeve` — wandgeführt (`wall_thickness`) oder außenmaßgeführt (`outer_diameter`/`outer_dimensions`), 45°-Außenfase, weibliche Einführfase, optionale Entlastungsschlitze.
2. **`plug` (Stopfen):** `round_plug`, `rounded_rect_plug` — männliches Spiel (`D_model = D_ref - c_d` bzw. normaler Konturoffset nach innen), Anschlagflansch, verjüngte Spitzen-Einführfase, Sackloch-Tiefenprüfung.
3. **`foot` (Füße & Schutzgleiter):** `round_foot`, `rounded_rect_foot` — getrennte Aufnahmehöhe und Sohlendicke (`soleThicknessMm`), optionale verbreiterte Standfläche (`soleExtraWidthMm`), ebene Auflage bei `Z = 0`.
4. **`spacer` (Distanzstücke):** `round_spacer`, `rect_spacer` — exakte Funktionshöhe, massiv oder mit direkt/abgeleitet bemaßter Durchgangsöffnung (kein verstecktes Extra-Schraubenspiel), optionale Senkung mit wirksamer Auflagehöhe.
5. **`knob` (Bedienknöpfe):** `round_shaft_knob`, `d_shaft_knob` — echter Normal-Offset auf D-Kontur (`outerDiameterMm` + verpflichtende `flatHeightMm`), dekorative Griffrippen & Positionsmarkierung strikt außerhalb der Funktionsaufnahme.
6. **`handle` (Einfache Griffe):** `push_on_handle`, `bridge_handle` — Bügelgriff mit festem `holeCenterDistanceMm` unabhängig vom Griffquerschnitt (`gripWidthMm`/`gripThicknessMm`).

---

## 4. Bekannte Grenzen (ehrlich ausgewiesen)

1. **Keine Gewinde, Rastnasen oder Freiformflächen** und keine Fotogrammetrie-Rekonstruktion aus Einzelbildern.
2. **Keine Traglast-, Antirutsch-, Presspassungs- oder Normteil-Zertifizierung:** Alle Vorlagen sind ausdrücklich als Demonstrations-Konstruktionswerte gekennzeichnet.
3. **Slicer & physischer Druck:** Automatisierte Prüfungen decken Schema, exakte 3D-Geometrie, Sehnenabweichung (`<= 0,015 mm` im Export-Profil mit 96 Segmenten) und STL-/3MF-Formate ab. `checks.slicer` und `checks.physical_print` bleiben ohne reale externe Ausführung auf `not_run`.
