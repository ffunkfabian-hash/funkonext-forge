# Funkonext Forge — Realdruck- & Slicer-Abnahmeprotokoll (G3 & G4)

> **Wichtiger Grundsatz (Audit-Regel G1–G4):**  
> Automatisierte Tests im Repository prüfen **G1 (Geometrie/Manifold/3MF/STL)** und **G2 (Druckbarkeits-Heuristik, Bauraum, Wandstärke, Z=0-Auflage)**.  
> **G3 (Slicer-Prüfung)** und **G4 (Realdruck & Funktionsprüfung)** können **ausschließlich** durch echte Slicer-Läufe und reale 3D-Drucke abgenommen werden. Dieses Protokoll dokumentiert die verbindlichen Prüfschritte für die Erst-Kalibrierung auf **Bambu Lab A1 mini** und **Bambu Lab P1S/X1C**.

---

## Status-Übersicht der Qualitätsstufen

| Stufe | Bezeichnung | Aktueller Stand | Nachweis |
|---|---|---|---|
| **G1** | Geometrie & Export (Manifold, wasserdicht, 0 Degenerate Faces, 3MF/STL/SVG/DXF) | **Automatisiert geprüft (CI / Vitest)** | `tests/expansion-audit.test.ts` |
| **G2** | Druckbarkeits- & Bauraum-Regeln (A1 mini 176 mm, P1S 250 mm, Wandstärke, Z=0) | **Automatisiert geprüft (CI / Vitest)** | `evaluatePrintabilityG2` |
| **G3** | Slicer-Prüfung (Bambu Studio / OrcaSlicer / PrusaSlicer, 0 Floating Regions, 0 Supports) | **OFFEN (lokal im Slicer prüfen)** | Tabelle unten |
| **G4** | Realdruck & Funktionsprobe (Steckkraft, Scharnierlauf, Klemmkraft, Stempelabdruck) | **OFFEN (Praxisdruck durch Fabian)** | Tabelle unten |

---

## Gemeinsame Druck-Standardprofile für die Erstprüfung

- **Referenzdrucker 1:** Bambu Lab A1 mini (0,4 mm Düse, Textured PEI Plate, Bauraum 180×180×180 mm, Nutzfläche 176×176 mm)
- **Referenzdrucker 2:** Bambu Lab P1S / X1C (0,4 mm Düse, Textured PEI Plate, Bauraum 256×256×256 mm, eingehaust)
- **Standard-Layerhöhe:** `0,20 mm` (für Pilzkopf-Wechselsystem `0,12–0,16 mm` empfohlen)
- **Wandlinien:** `2–3` (Arachne oder Classic mit `Detect thin walls` aktiv)
- **Stützstrukturen (Supports):** **AUS** (alle Passproben & Kernmodule sind supportfrei ausgelegt)

---

## Checkliste der 4 Pflicht-Passproben (vor Großdrucken)

### 1. Pilzkopfverschluss (`fnx.conn.mushroom-lock@1.0.0`) — 22 × 22 mm Testpad (5×5 vs. 4×4 versetzte Pins)
- **Vorlage / Modus:** `swap-tags` → `outputMode = "test_pad"` (oder Kollektion `pilzkopf-wechselanhaenger`)
- **Empfohlenes Material:** PETG oder TPU 95A (PLA nur für Einzeltest, spröder beim wiederholten Klick)
- **Empfohlene Layerhöhe:** `0,12 mm` oder `0,16 mm`
- **G3 (Slicer-Prüfung):**
  - [ ] 0 Stützstrukturen, 0 schwebende Bereiche gemeldet
  - [ ] Pilzköpfe (10-eckig rund, Ø 2,70 mm, Raster 3,50 mm) werden sauber mit mindestens 2 Perimeter-Ringen geslict
- **G4 (Realdruck-Abnahme):**
  - [ ] Beide Hälften lassen sich bündig Kante-auf-Kante mit deutlichem Klick-Gefühl zusammendrücken
  - [ ] Hält beim Schütteln zuverlässig zusammen, lässt sich ohne Werkzeug/Bruch wieder abziehen
  - [ ] Mindestens 10 Steckzyklen ohne abbrechende Stiele überstanden
- **Kalibrier-Anpassung:** Zu schwer / bricht → `snapStrength = "light"` (geringere Überdeckung `+0,15 mm`) oder PETG statt PLA; zu locker → `snapStrength = "firm"` (`+0,28 mm`).

### 2. Maker's Mark Handstempel (`fnx.conn.stamp-bayonet@1.0.0`) — Kupplungs-Passprobe & Abdruck
- **Vorlage / Modus:** `stamp-craft` → `craftKind = "makers_mark"`, `outputMode = "coupling_test"` danach `"complete"`
- **Empfohlenes Material:** PLA (Kopf/Griff) oder TPU 95A (Stempelkopf für weiche Oberflächen)
- **G3 (Slicer-Prüfung):**
  - [ ] Stempelkopf liegt flach auf der Rückseite, Relief zeigt nach oben (`+Z`), keine Supports nötig
  - [ ] Griff druckt stehend stabil ohne Supports
  - [ ] `previewImpression` ist vor dem Export **deaktiviert** (Relief ist spiegelverkehrt!)
- **G4 (Realdruck-Abnahme):**
  - [ ] D-Zapfen des Wechselgriffs (4,6 mm Länge) rastet verdrehsicher in der D-Buchse des Stempelkopfs ein (ohne Gewalt, ohne Wackeln)
  - [ ] Testabdruck in Knete / Modelliermasse ist **richtig herum lesbar** (Bogenschrift + Symbol sauber abgebildet)
- **Kalibrier-Anpassung:** Zapfen zu eng → `clearanceMm` von `0,25` auf `0,30 mm`; zu locker → `0,20 mm`.

### 3. Hinge Box (`fnx.conn.hinge-knuckle@1.0.0`) — 25 mm Testscharnier & Klappbox
- **Vorlage / Modus:** `hinge-box` → `outputMode = "test_hinge"` (ca. 5 Min Druckzeit), danach `hinge-box-klassisch`
- **Empfohlenes Material:** PLA oder PETG
- **G3 (Slicer-Prüfung):**
  - [ ] Komplette aufgeklappte 180°-Box passt auf Bambu A1 mini (`≤ 176 × 176 mm`)
  - [ ] Spalt zwischen Scharniergliedern im Slicer-Layer-Preview klar als Luftspalt sichtbar (`hingeClearanceMm = 0,35 mm`)
  - [ ] Face-Down-Deckelmotiv liegt exakt auf Layer 1–3 (`Z = 0..0,6 mm`)
- **G4 (Realdruck-Abnahme):**
  - [ ] Testscharnier lässt sich nach dem Druck leicht lösen („Break-Free“) ohne Bruch
  - [ ] Deckel schließt sauber bis 0°, Schnapp-Clip rastet spürbar ein und lässt sich wieder öffnen
  - [ ] Mindestens 20 Öffnungszyklen ohne Rissbildung
- **Kalibrier-Anpassung:** Scharnier verklebt → `hingeClearanceMm` auf `0,40–0,45 mm` erhöhen; zu wackelig → `0,28–0,30 mm`.

### 4. 8-mm-Klemmbausteine (`fnx.conn.brick-8mm@1.0.0`) — 2 × 2 Kalibrierpaar
- **Vorlage / Modus:** `brick-builder` → `mode = "calibration_pair"` (Kollektion `klemmbaustein-kalibrierpaar-2x2`)
- **Empfohlenes Material:** PLA (geringste Schrumpfung) oder PETG
- **G3 (Slicer-Prüfung):**
  - [ ] Beide 2×2-Steine liegen plan bei `Z = 0`, 0 Supports
  - [ ] Unterseiten-Röhre (`Ø 6,51 mm`) und Wand (`1,5 mm`) sauber geslict
- **G4 (Realdruck-Abnahme):**
  - [ ] Beide Steine lassen sich bündig aufeinanderdrücken
  - [ ] Eigengewicht + leichtes Schütteln hält sicher („Clutch Power“), aber kinderfreundlich trennbar
  - [ ] Optional: Stecktest gegen vorhandenen Standard-8-mm-Stein dokumentieren
- **Kalibrier-Anpassung:** Zu locker → `studDiameterMm` in `+0,02 mm`-Schritten erhöhen (z. B. `4,84` / `4,86 mm`); zu stramm → `−0,02 mm` (z. B. `4,80` / `4,78 mm`).

---

## Zusätzliche Funktionsprüfungen (Plotter & Alltagsteile)

### 5. Musterwalze / Prägeordner + 2D-Plotter-Schnittbogen (`stamp-craft` → `pattern_roller`)
- **G3 (2D-CAM / Plotter-Prüfung):**
  - [ ] Heruntergeladene `…-Plotter.svg` bzw. `…-Plotter.dxf` öffnet maßhaltig 1:1 (`85 × 55 mm` Visitenkarte oder `148 × 105 mm` Klappkarte)
  - [ ] Ebenen `CUT`, `SCORE_FOLD`, `EMBOSS_REF` und `ALIGNMENT_MARKS` sind getrennt anwählbar
- **G4 (Praxistest):**
  - [ ] Geplottete Karte (250–300 g/m² Karton) passt exakt in die Ausrichtkante des 3D-gedruckten Prägeordners bzw. unter die Musterwalze

### 6. Pflanzenschild, Barista-Schablone & Schiebeschild
- [ ] **Pflanzenschild:** Lässt sich ohne Abknicken in Blumenerde stecken (PETG/ASA empfohlen für Balkon/Garten)
- [ ] **Barista-Schablone:** Passt sauber über den gemessenen Tassenrand; keine gelösten Inneninseln (Stege halten!)
- [ ] **Schiebeschild (Frei/Besetzt):** Schieber gleitet sauber in der Schwalbenschwanz-Nut ohne herauszufallen

### 7. 3D-Körper & Gadgets (`fnx.conn.gadget-snap-cage@1.0.0` · `gadgets-3d`)
- **Vorlagen:** `gadget-spielwuerfel-d6-snap-kaefig`, `gadget-schachfigur-springer-caddy`, `gadget-gyro-fidget-3-ringe-clip`, `gadget-signalpfeife-akustik-holster`, `gadget-einkaufschip-1eur-quick-release`
- **G3 (Slicer-Prüfung):**
  - [ ] Würfel, Schachfigur, Pfeife, Chip & Gyro drucken komplett **ohne Stützstrukturen** plan auf `Z = 0`
  - [ ] Bei `removable_holder` liegen Objekt & Halter sauber getrennt nebeneinander; beim Gyro ist der `0,38 mm` Ringspalt im Layer-Preview deutlich sichtbar
- **G4 (Realdruck-Abnahme):**
  - [ ] **Würfel + Snap-Käfig:** Würfel lässt sich mit dem Daumen von unten aus dem Käfig drücken, sauber würfeln und wieder hörbar einrasten
  - [ ] **Schachfigur + Sockel-Caddy:** Figur sitzt fest im Caddy und steht entnommen plan auf dem Brett
  - [ ] **Gyro-Fidget:** Alle Ringe drehen sich nach kurzem Lösen frei um 360°, ohne herauszufallen
  - [ ] **Signalpfeife:** Klarer, lauter Pfeifton bei leichtem Anblasen (3 Perimeter für luftdichte Kammer)
  - [ ] **Chip mit Schiebehalter:** Chip rastet hörbar ein, fällt beim Schütteln nicht heraus und lässt sich mit dem Daumen lösen. Nach 50 Wechseln keine Risse an den Schienen. Klemmt er → `coinSideClearanceMm` um `0,05 mm` erhöhen
  - [ ] **Schrauberknauf:** Ein ¼″-Bit sitzt ohne Wackeln und lässt sich wieder herausziehen
  - [ ] **Rückseitenteile:** Zapfen passt ohne Kraft in die Aufnahme. Steckzapfen halten und brechen beim Einstecken nicht, sonst `Spiel der Zapfen` um `0,05 mm` ändern. Einschmelzmuttern drücken sich vorn nicht durch
- **Kalibrier-Anpassung:** Käfig/Caddy zu stramm → `holderClearanceMm` von `0,30` auf `0,36 mm` erhöhen; Gyro verklebt → `gyroClearanceMm` auf `0,42–0,45 mm`.

### 8. Spiele, Pillendosen, Pillenteiler und Visitenkarten
- [ ] **Beschwerter Pokerchip:** Druckpause liegt auf der richtigen Schicht, die Unterlegscheibe sitzt bündig
- [ ] **Kartenbox und Würfelturm:** Deckel hält und lässt sich abziehen, der Turm steht ohne Wackeln in der Schale, kein Würfel bleibt stecken
- [ ] **Pillendose:** Deckel gleitet ohne Werkzeug, rastet vorn ein und fällt kopfüber nicht heraus. Klemmt er → `pillFitMm` von `0,20` auf `0,25–0,30 mm`
- [ ] **Pillenteiler:** Klinge sitzt fest, Schneide steht mittig über dem Schlitz, Schraube drückt die Klinge nicht schief. Nur mit Handschuhen oder Zange montieren
- [ ] **Visitenkarte:** QR-Code mit iPhone und Android scannen, der Kontakt lässt sich speichern. Schrift ab 4 mm ist lesbar

---

## Abnahme-Log (von Fabian nach echten Drucken auszufüllen)

| Datum | Drucker & Düse | Material | Prüfling | Parameter-Anpassung | G3 Slicer | G4 Realdruck | Notizen |
|---|---|---|---|---|---|---|---|
| _offen_ | Bambu A1 mini (0,4) | PETG | Pilzkopf 22×22 Testpad (5×5/4×4) | — | ⬜ | ⬜ | |
| _offen_ | Bambu A1 mini (0,4) | PLA | Maker's Mark Kupplung | — | ⬜ | ⬜ | |
| _offen_ | Bambu A1 mini (0,4) | PLA | Hinge Box 25 mm Test | — | ⬜ | ⬜ | |
| _offen_ | Bambu A1 mini (0,4) | PLA | Klemmbaustein 2×2 Paar | — | ⬜ | ⬜ | |
| _offen_ | Bambu P1S (0,4) | PLA/PETG | Prägeordner + Plotter SVG | — | ⬜ | ⬜ | |
