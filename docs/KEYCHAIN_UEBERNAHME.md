# Übernahme der Keychain Forge

Alles aus dem Vorgängerprojekt **Keychain Forge 1.44** (`G:\FORGE_ThreeJS\FORGE_ThreeJS`, nur lesen) kommt in die Funkonext Forge. Das geschieht in Etappen. Jede hat ihren eigenen Branch, funktioniert für sich und ist getestet. Dieses Dokument ist zugleich die Übergabe an die nächste Sitzung.

## Grundsatz

- Die alten Entwürfe bestehen aus Ebenen: Körper, Durchbruch, Schnittmenge, Farbfläche, Einlage, Gravur, Relief. Das Modul `keychain-tags` baut genau dieses Format nach. Dadurch bleiben alle Vorlagen Ebene für Ebene bearbeitbar.
- Vorlagen werden nicht abgetippt. Die alten Generatoren liefen einmal durch, das Ergebnis liegt gepackt in `packages/modules/labels/src/designs/keychain-designs.json.gz`.
- Maßstab ist der alte Rechenkern: Volumen und Außenmaße müssen übereinstimmen (`tests/keychain-tags.test.ts`, `tests/keychain-parts.test.ts`).
- Es gibt keine Importe aus dem Altprojekt, die Prüfung `check:boundaries` überwacht das.

## Bestand und Stand

| Bereich der Keychain Forge | Menge | Etappe | Stand |
|---|---|---|---|
| Ebenen-Kern mit 6 Körperprofilen und 8 Aufsatzprofilen | | 1 | übernommen |
| Anhänger mit Schrift: Kontur, Kapsel, Platte | | 1 | übernommen |
| Freier Designer für Anhänger | | 1 | übernommen, im vorhandenen Gestaltungsfenster |
| Motivwelten, zehn Serien | 520 | 1 | übernommen |
| Industrial Shield samt Relief und früheren Entwürfen | 115 | 1 | übernommen als bearbeitbare Konturen |
| FORGE Standard und Contour Works | 32 | 1 | übernommen als bearbeitbare Konturen |
| Studio-Edition | 62 | 1 | übernommen |
| Ordnen & greifen, Messen & nachzeichnen, Markieren & finden | 270 | 1 | übernommen |
| Buchstaben, Schilder, persönliche Marken, Praktisches, QR | 36 | 1 | übernommen |
| Montageschilder und Schilder für Rückseitenmodule | 16 | 1 | übernommen |
| Ösenschutz und Stegprüfung | | 1 | übernommen |
| Einkaufschip-Halter mit Rastschienen | 12 | 2 | übernommen, Familie `coin_slide` in `gadgets-3d` |
| Rückseitenmodule: Kabelbinder, Gurt, Clip, Magnet, Wand | 5 × 3 | 2 | übernommen, geklebt, verschraubt oder gesteckt |
| 3D-Körper und Gadgets | 40 | 2 | 29 übernommen, 11 gab es schon, siehe unten |
| Symbolbibliothek: Fluent Emoji (MIT), Material Icons (Apache 2.0) | 3.692 | 3 | 3.497 übernommen, siehe unten |
| 28 Schriftfamilien samt fett und kursiv | | 3 | übernommen, jetzt 44 Familien in allen Generatoren |
| Befestigungen im Editor: Laschen, Bandstege, Schrauben, Magnete | 12 Arten, 14 Positionen | 3 | übernommen, auch für Schriftzüge |
| Kanten mit Radius und Fase | | 3 | übernommen, Vorder- und Rückseite getrennt |
| „Überrasch mich“ und Seeder mit Mustern | 32 Formen, 9 Muster | 4 | übernommen, mit Konto |
| Namensserien für Anhänger samt Druckplatten | | 4 | übernommen, Druckplatten auch für Schilder und Organizer |
| Bild und SVG nachzeichnen | | 4 | übernommen |
| Alte `.forge.json`-Projekte öffnen | | 4 | übernommen |
| Druckdiagnose mit Ein-Klick-Korrektur, Passprobe für Ösen | | 5 | übernommen, die Steckpassprobe für Rückseitenteile als zwei Vorlagen |
| Inhaltsprüfung für Texte und Formen | | 5 | übernommen für Anhänger |
| Paracord-Werkstatt (Archiv, Stand 1.23) | 13 Techniken | 6 | übernommen unter `/paracord`, siehe unten |
| Schrank Forge (1.39 bis 1.44) | 10 Module, 6 Vorlagen | 7 | nachgebaut unter `/schrank` aus den Abnahmeunterlagen, siehe unten |

Konten, Freigaben, Moderation und Projektablage hat die Funkonext Forge bereits selbst. Sie werden nicht übernommen.

## 3D-Körper im Einzelnen

29 Formen sind als Familie `body` in `gadgets-3d` übernommen, jede mit oder ohne Öse, in drei Farben und in der Größe verstellbar. Nur Schrauberknauf und Einkaufswagen-Griff behalten ihr Maß, weil sie passen müssen. Nicht noch einmal gebaut sind elf Formen, die es schon gab: zwei Spielwürfel, Spielfigur (Halma), sechs Schachfiguren, Signalpfeife und Handyständer.

Bewusst anders als im Original:

- **Fußball:** Die Fünfecke lagen dort verdreht zu den Sechsecken. Jetzt sind es 12 Fünfecke und 20 Sechsecke mit gleichen Kanten.
- **Kurzhantel:** liegt auf einer Fläche statt auf einer Kante.
- **Stehende Ösen** sitzen bei großen Körpern so hoch, dass ein Schlüsselring mit 25 mm durchpasst. Vorher konnten sie im Material verschwinden. Bei der Katze gilt das schon in Originalgröße (2,5 mm höher).
- **Liegende Ösen** reichen bis zum Druckbett, vorher begannen sie in der Luft.
- **Klemmhalter für alle Körper** gibt es nicht mehr. Er fasste die Körper nur seitlich und hielt sie nicht sicher. Dafür gibt es die feste Öse.
- **Namen:** „Zauberwürfel“ heißt Rasterwürfel, „Olympia-Hantelscheibe“ heißt Hantelscheibe.
- **Druckhinweise:** Kabelspule, Rennwagen und Sternenpreis brauchen Stützen, Kreisel und Kugelhantel einen Rand. Das steht in der Beschreibung und im Editor.

## Etappe 3 im Einzelnen

**Symbole.** Die Bibliothek liegt gepackt in `packages/geometry/src/symbols/symbol-library.json.gz`, die Suche läuft auf dem Server (`/api/v1/public/symbols`) und versteht Deutsch und Englisch. Weggelassen sind Firmenlogos und Markenzeichen sowie doppelte Zeichnungen, zusammen 195. Ein Teil der Piktogramme trägt noch englische Namen.

**Schriften.** Fett und Kursiv gibt es bei jeder Familie, deren Schriftpaket diese Schnitte enthält. Die bisherigen Kennungen sind unverändert, alte Projekte sehen also gleich aus. Neue Schrift: Paket in `packages/geometry/package.json`, Eintrag in `FONT_FAMILIES`, danach `npm run font-samples` und das Lizenzskript.

**Befestigungen** (`packages/contracts/src/tag-mounts.ts`) sind normale Ebenen mit der Rolle `fastener`. `mount` merkt sich Art und Position, dadurch wandern sie beim Ändern der Breite mit. Bei übernommenen Vorlagen ohne `mount` erkennt der Editor beides aus Name und Lage. Bei Schriftzügen sucht der Rechenkern die Stelle, weil nur er den Umriss kennt. Anders als im Original:

- Neue Schraubenlöcher halten 2,6 statt 2,4 mm Abstand zum Rand, sonst warnt die Druckprüfung.
- Motive rücken nicht von selbst in die Mitte, wenn die Öse einer Befestigung weicht.
- Löcher und Taschen an einem Schriftzug, der den Buchstaben folgt, stellen die Grundform auf Kapsel um. Zwischen den Buchstaben ist dafür kein Platz.
- Tasche und Aufnahme für Rückseitenmodule gibt es nur einzeln, beide brauchen die Mitte der Rückseite.

**Kanten** (`packages/contracts/src/tag-edges.ts`) liegen im Parameter `edges`. Ganze Ränder sind als solche gespeichert und überstehen jede Formänderung. Einzelne Kanten hängen an ihrem Mittelpunkt; gibt es ihn nicht mehr, steht ein Hinweis im Editor. Radien entstehen in Stufen von 0,2 mm, also einer Druckschicht. Sie beginnen dort, wo Profil oder Fase des ganzen Körpers enden. Zu große Maße verkleinert der Rechenkern und sagt es, ebenso wenn eine Kante ein Motiv am Rand abschneidet.

## Etappe 4 im Einzelnen

**Überrasch mich** (`packages/modules/labels/src/keychain-surprise.ts`) nimmt eine der 32 FORGE-Formen, ändert Länge, Breite und Öse leicht und legt ein Muster und bis zu sechs Löcher in das Feld. Dieselbe Nummer mit derselben Auswahl ergibt immer denselben Anhänger. Jede Eigenschaft hat ihre eigene Zufallsfolge, deshalb ändert eine neue Auswahl nur diese eine. Passt etwas nicht, gibt zuerst der Zufall nach und dann die Zahl der Löcher. Anders als im Original:

- Nummern reichen von 0 bis 999.999, damit man sie weitersagen kann. Alte Startwerte ergeben andere Anhänger.
- Waben und Quadrate füllen das Feld, statt einzeln darin zu stehen.

Wer an den Maßen oder der Reihenfolge der Zufallszahlen etwas ändert, ändert auch, was hinter den Nummern steckt. Gespeicherte Projekte betrifft das nicht, sie enthalten die fertigen Ebenen.

**Namensserien** (`packages/modules/labels/src/keychain-series.ts`) laufen über die vorhandenen CSV-Serien. „Name“ ersetzt den ersten Text, „QR“ den ersten Code. Gibt es keine Spalte „Name“, zählen „Text“, „Beschriftung“, „Vorname“ und „Titel“. Jede weitere Spalte lässt sich als Platzhalter in einen Text oder Code schreiben, zum Beispiel `{Nummer}`. Nicht genutzte Spalten nennt die Oberfläche. Fehlt eine Spalte, ein Schriftzeichen oder ist ein Text zu lang, wird die Zeile nicht gedruckt und der Grund genannt. Ist eine Zelle leer, entfällt der Text oder der QR-Code, der nur aus ihr besteht. Tabellen dürfen höchstens 100 Spalten haben.

**Druckplatten** (`packages/geometry/src/print-plates.ts`) sind im Serien-ZIP zusätzliche 3MF-Dateien, passend zum Drucker des Projekts. Gleiche Stücke sind darin nur einmal gespeichert, gleiche Farben teilen sich ein Material. Das Archiv fasst 60 MB. Passt nicht alles hinein, bleiben die Druckplatten und die Einzeldateien entfallen (`singleFiles: false` im `batch-manifest.json`). Dort stehen jetzt auch Warnungen zu gedruckten Stücken, bei allen Serien. Ebenfalls für alle Serien gilt die Grenze von 100 Spalten. Neu in den Antworten der Schnittstelle sind `notes` (Hinweise zur ganzen Tabelle, in der Vorschau und unter `previewSummary`) und `rowRemarks` (Zeilen, die mit Hinweis gedruckt wurden); bei Schildern und Organizern bleibt `notes` leer.

**Bild nachzeichnen** (`packages/geometry/src/image-trace.ts`, `apps/web/src/TraceUpload.tsx`) steht im Gestaltungsfenster unter „Einfügen“. Der Browser liest die Bildgröße aus dem Dateikopf (höchstens 50 Megapixel), verkleinert ein PNG-, JPG-, WebP- oder GIF-Bild auf höchstens 320 Pixel und teilt es mit einem Regler in hell und dunkel. Durchsichtiges zählt als hell. Zum Server geht nur dieses Schwarz-Weiß-Bild mit 1 Bit je Pixel, höchstens 13 KB. Er folgt den Pixelkanten, vereinfacht die Umrisse und kürzt sie auf höchstens 2400 Punkte; zuerst bleiben die großen Umrisse. SVG-Dateien bis 2 MB liest derselbe sichere Leser wie beim SVG-Import: Skripte, Links und eingebettete Bilder werden nicht gelesen. Zu stark verschlungene Pfade lehnt er ab. Beides rechnet ein eigener Rechen-Thread, höchstens 60 Anfragen je Minute (`POST /api/v1/public/design/trace`). Vor dem Hochladen bestätigt man, die Rechte am Bild zu haben.

**Alte Projekte öffnen** (`packages/modules/labels/src/keychain-forge-file.ts`) geht im Studio über den Satz unter „Neu erstellen“ (`POST /api/v1/projects/import-keychain-forge`, Datei höchstens 5 MB). Gelesen werden Studio-Entwürfe, auch im ältesten Format ohne Hülle, Namensserien, FORGE-Anhänger und Einkaufschips. Die Umrisse werden 1:1 übernommen; Entwürfe aus den übernommenen Vorlagen ergeben dieselben Ebenen wie die Vorlage. Schriftzüge füllt das alte Studio Buchstabe für Buchstabe nach Umlaufzahl und vereinigt sie; das geschieht beim Öffnen einmal, danach ist der Schriftzug eine Ebene mit sauberen Umrissen. Hat ein Entwurf mehr als 24.000 Punkte, werden die großen Umrisse gleichmäßig ausgedünnt; Umrisse mit höchstens 8 Punkten bleiben, wie sie sind. FORGE-Anhänger behalten Länge, Breite und Lochgröße; Langloch und verbreiterte Öse gibt es nicht, darauf weist ein Hinweis hin. Farbflächen werden eigene Ebenen derselben Wirkung über ihrer Ebene, eine spätere über einer früheren; gleichfarbige Nachbarn teilen sich eine Ebene, wenn sie sich nicht überdecken. Ein erhabenes QR-Muster wird eine Relief-Ebene. Befestigungen, abgerundete Kanten und 3D-Körper gibt es so nicht mehr; die Oberfläche sagt, was fehlt. Eine Namensserie ohne eigene Vorlage wird ein Schriftzug; mit Vorlage verliert die Vorlage wie im Original ihre Textebenen und bekommt rechts der Öse eine Textebene „Serienbeschriftung“. Fehlt der Serie „fett“, wird die normale Schrift genommen. Das alte Muster wie `Team {team}: {name}` wird zu `Team {Team}: {Name}`. Die Namen stehen danach als Tabelle mit den Spalten Name, QR, Anzahl, Nummer, Team und Datum unter „Namensserie“ bereit, fehlende Nummern wie früher nach der Zeile gezählt. QR-Codes der Serie setzt man selbst als QR-Ebene mit `{QR}`; ein Hinweis sagt das. Kaputte oder fremde Dateien lehnt die Schnittstelle mit 422 und einem verständlichen Satz ab; Schlüssel wie `__proto__` werden verworfen, Ebenen, Umrisse und Punkte sind begrenzt wie im Gestaltungsfenster. Texte prüft dieselbe Prüfung wie bei jedem neuen Projekt. Gelesen wird erst nach der Anmeldung, höchstens zehn Dateien je Minute und im Rechen-Thread, sofern einer läuft (auf kleinen Servern wie Render rechnet wie bei allen Formen der Hauptprozess). Die Schriftzüge einer Datei haben zusammen höchstens 24.000 Punkte (sie werden nicht ausgedünnt, sondern abgelehnt) und teilen sich eine Obergrenze für die Suche nach Kreuzungen; zu verschlungene werden abgelehnt.

## Etappe 5 im Einzelnen

**Korrekturen mit einem Klick** (`packages/modules/labels/src/keychain-build.ts`): Findet die Druckprüfung eines der folgenden Probleme, schlägt sie für die Ebene, die es verursacht, eine Änderung vor:

- Ein Durchbruch teilt den Anhänger: ausblenden.
- Neben einer Öse bleiben weniger als 2,5 mm oder neben einem anderen Durchbruch weniger als 1,2 mm stehen: an die nächste Stelle verschieben, an der genug Material bleibt und die ebenso weit von allen anderen Teilen entfernt ist, auch von Aufsätzen, QR-Codes, Gravuren der Rückseite und Befestigungen. Die Öse selbst wird nie ausgeblendet.
- Ein Aufsatz ragt über den Rand: an die nächste Stelle verschieben, an der er ganz auf dem Anhänger liegt.
- Ein QR-Code ist verdeckt: an die nächste freie Stelle verschieben.
- Eine gezeichnete Form hat Linien, die feiner als die Düse sind: ihren Umriss gerade so weit verbreitern, dass keine mehr zu fein ist.

Gesucht wird auf einem Raster von mindestens 0,5 mm, die nächste Stelle zuerst. Höchstens vier Vorschläge stehen gleichzeitig unter der Vorschau und im Gestaltungsfenster (`metadata.printFixes`). Befestigungen, feste Teile und Aufnahmen für Rückseitenteile bleiben, wo sie sind. Jeder Vorschlag merkt sich, was er ersetzt (`was`, einen Umriss als Prüfsumme); wurde die Ebene inzwischen anders geändert, verschwindet er, bis die neue Prüfung da ist. Ein Klick lässt sich wie jede Änderung rückgängig machen. Texte werden nicht verstärkt, dafür gibt es fettere Schriften.

**Passprobe für die Öse** (`tagEyeProbe` in `packages/contracts/src/keychain-tags.ts`): Angemeldete legen im Editor einen kleinen Streifen als eigenes Projekt an. Er trägt die Öse dreimal: wie eingestellt, um einen Schritt und um zwei Schritte größer (Schritt 0,1, 0,2 oder 0,3 mm), jeweils mit der Größe darunter. Dicke, Farben und Drucker übernimmt er vom Anhänger. **Steckpassprobe** (`pressGaugeModels` in `packages/contracts/src/tag-rear.ts`): zwei Vorlagen unter „Montage und Module“, eine Passleiste 52 × 29 × 4,4 mm mit fünf nummerierten Lochpaaren (Spiel −0,3 bis +0,1 mm in Schritten von 0,1 mm, wie das Original bei der Vorgabe −0,1 mm) und ein Prüfstecker mit denselben Federzapfen wie die Rückseitenteile. Bei „Gesteckt, ohne Werkzeug“ verlinkt der Editor beide und nennt die Spiele. Anders als im Original ist die Schrittweite fest, und das gewählte Spiel trägt man selbst ein.

**Gesperrte Formen** (`packages/geometry/src/shape-guard.ts`): Wie im Original wird jede Ebene geprüft, mit ihren Löchern, dann alle Ebenen derselben Wirkung zusammen und der fertige Grundkörper. Strenger als im Original werden farbige Aufsätze wie eine eigene Wirkung geprüft und alle sichtbaren Teile zusammen, Durchbrüche eingeschlossen; Gravuren der Rückseite zählen dabei zu den Gravuren. Erkannt werden Hakenkreuze, zwei Siegrunen nebeneinander und eine eindeutige Silhouette, gedreht, gespiegelt und verzerrt; Vergleichsformen und Schwellen sind die des Originals (`cad/content_guard.py`). Nur drei der 24 Hakenkreuz-Vorlagen fehlen (`MAX_CROSS_AREA`): Sie bedecken mehr als 3,2 ihres Quadrats von 4, eine davon das ganze, und sperrten im Original schon eine Platte mit zwei Laschen oder mit Zinnen. Bei 80 Prüfformen urteilt die Übernahme wie das Original; von 555 Hakenkreuzen verschiedener Arm- und Hakenbreite, die das Original sperrt, sperren die verbliebenen Vorlagen jedes. Keiner der 1.059 Anhänger im Katalog wird gesperrt (eigener Lauf über alle, 48 s; die Tests nehmen jeden 40.), keine Befestigung an keiner Position. Nicht erkannt werden wie im Original Formen aus Teilen, die sich nicht berühren, etwa ein Hakenkreuz mit Lücken zwischen Mitte und Armen. Wie im Original gesperrt bleibt ein sehr breites Plus, dessen Arme halb so breit wie die ganze Form sind; Schweizer Kreuz und Rotes Kreuz gehen durch. Eine gesperrte Form ist ein Blocker, der Anhänger wird dann nicht gebaut. Urteile über einzelne Formen merkt sich der Prozess (höchstens etwa 2 Millionen Zeichen), deshalb kostet das Tippen eines Textes keine Zeit; beim ersten Bau eines langen Textes sind es rund 100 ms, bei einer Ebene mit fast 8.000 Punkten Zickzack dauert der ganze Bau rund 0,7 s statt 0,4 s. Geprüft wird erst, wenn feststeht, dass der Anhänger nicht zu verwickelt zum Bauen ist; ergeben Ebenen zusammen mehr als 10.000 Ecken, gilt der Anhänger als zu verwickelt, ohne dass ihre Form geprüft wird. Der Schutz gilt für Anhänger; andere Generatoren mit freien Zeichnungen prüfen weiter nur ihre Texte. Texte, die nebeneinander auf einer Zeile stehen, liest die Textprüfung zusätzlich zusammen (`tagTextRows`), denn zwei harmlose Wörter können zusammen verboten sein. Eigene Sperrlisten für Motive, die das Original im Browser speichern konnte, werden nicht übernommen.

**Ohne Relief** (`flatMarking`, gilt auch für Schilder, Organizer, Wechselschilder, Bausteine, Handwerk und Schrankschilder): Was erhaben wäre, liegt höchstens 0,6 mm tief bündig in der Vorderseite und behält seine Farbe; von zwei Reliefs gewinnt das höhere. Zapfen von Rückseitenteilen (Rolle `module-…`) bleiben erhaben, sonst passen sie in keine Aufnahme. Die Sperre für Formen prüft weiter die ursprüngliche Wirkung der Ebene. Gespeichert wird nur `true`, ohne den Wert bleiben Modell und Prüfsumme gleich.

## Etappe 6 im Einzelnen

**Paracord-Werkstatt** (`apps/web/src/paracord/`, öffentlich unter `/paracord`; ohne Konto nur Anleitungen und Schnurrechner, Übungsbrett, freies Flechten und Musterzettel mit Konto): Übernommen ist der Stand 1.23 aus `archive/paracord` vollständig. Die reine Logik (`patterns.ts`, `anchors.ts`, `two.ts`, `pull.ts`, `motion.ts`, `workbench-state.ts`) ist eine Übersetzung nach TypeScript mit denselben Zahlen und Texten; `tests/paracord.test.ts` enthält jede Prüfung aus `tests/cord.mjs`.

- **Anleitung:** 13 Techniken mit Vorbereitung am Ring (Ankerstich), Schritte einzeln, über den Regler oder als Wiedergabe mit Tempo 0,5× bis 2×, drehbare 3D-Ansicht und Draufsicht, farbige Stränge, Kreuzungen, Punkt am Arbeitsende, Ringdetail, Vorder-, Seiten- und Rückansicht, Klemme für Zöpfe, „Festziehen“ zwischen locker und straff. Filter „Mit zwei Bändeln“ und „Knoten“.
- **Übungsbrett:** Züge über Schaltflächen oder durch Antippen der Enden, Hinweis „Nächster Zug der Vorlage“, Rückgängig, Neu beginnen, Zug wiederholen.
- **Freies Flechten:** flach oder rund am Ring mit zwei Bändeln oder zwei lose Bändel für Knoten. Enden mit Maus oder Finger ziehen und biegen, begrenzte Reichweite, Einrasten am Ziel, Rückfedern; Vorne, Hinten, Ebene halten über Schaltflächen oder V, H, E; halbe Knoten über die Schlaufe; Verlauf mit Rückgängig und Wiederherstellen (auch Strg+Z, Strg+Y) und Sprung zu jedem früheren Stand; Regler für die Spannung; bis zu acht Strangfarben.
- **Schnurrechner und Musterzettel:** Knüpflänge, Zugabe, Durchmesser, Kalibrierung mit einem Probestück, Länge je Strang bei Zöpfen, zwei Zuschnitte bei Mustern mit zwei Bändeln. Der Musterzettel ist eine Textdatei mit Maßen, Farben, allen Schritten und der Quelle.
- **Eigene Muster** bleiben im Browser (`localStorage`, höchstens 30, Format wie im Original: Name, Muster, Spannung, Züge, Farben).
- **Öse aus dem Schlüsselanhänger:** Der Anhänger-Editor zeigt unter der Passprobe einen Link „Paracord-Werkstatt“ mit Name, Breite und Höhe der Öse (`paracordWorkshopUrl` in `packages/contracts/src/keychain-tags.ts`). Die Werkstatt liest sie mit `readOpening` und vergleicht sie wie das Original mit zwei Strängen nebeneinander: längs 2 × Ø + 0,6 mm, quer Ø + 0,6 mm.
- Ohne WebGL bleibt die Draufsicht; bei `prefers-reduced-motion` springen Züge ohne Bewegung an ihr Ziel.

Abweichungen:

- **3D-Ansicht:** Die Grundklasse des Originals (der Modellbetrachter von 1.23) liegt nicht im Archiv. `viewer.ts` hat deshalb eine eigene schlanke Kamera mit Drehen, Zoomen (Maus, Finger, Pfeiltasten, Plus und Minus), Einpassen und Projektion für die Griffe; Licht wie im Studio-Viewport plus das kühle Rücklicht des Originals. Seile, Ring, Klemme, Vorschau, Ziehen und Biegen sind übernommen.
- **Inhaltsprüfung:** Statt `checkDesignText` im Browser prüft der Server Musternamen mit `evaluateContentSafety` (`POST /api/v1/public/text-check`, höchstens 80 Zeichen, Anfragen je Adresse begrenzt wie beim Zeichenfenster, Funde im Sicherheitsprotokoll). Gesperrte Namen lassen sich weder speichern noch auf den Musterzettel schreiben. Ohne Verbindung zum Server geht beides nicht; die Seite sagt das.
- **Navigation:** Die Gastnavigation bleibt bei Home, Kollektionen und FAQ (F02). Die Werkstatt steht im Fuß jeder Seite, für Mitglieder in der Seitenleiste unter „Werkzeuge“ und im Anhänger-Editor.
- **Oberfläche:** Farben, Schaltflächen und Felder aus `packages/ui` (Klassen `fnx-cord-*`), Bühne im dunklen Stil des Studio-Viewports, alle Bedienelemente mindestens 44 px hoch, bei 390 px ohne seitlichen Überlauf.
- **Kleinigkeiten:** Neuer Speicherschlüssel `fnx-paracord-patterns` (alte Muster der Keychain Forge liegen ohnehin unter einer anderen Adresse); Kopf des Musterzettels „Funkonext Forge · Paracord-Werkstatt“; Überschrift „Öse aus dem Schlüsselanhänger“ statt „Öse aus Forge“; Zahlen dürfen ein Komma haben; ein ausgewählter Griff behält beim Neuzeichnen den Fokus; ein Schnurende außerhalb des Musters heißt „?“, ein ungültiger gespeicherter Zug führt zurück zum leeren Stand.

Grenzen: Verliert der Browser die Grafikverbindung, bleibt bis zum Neuladen nur die Draufsicht. Der Anhängername aus dem Link wird nur angezeigt, nicht geprüft. Die Werkstatt lädt Three.js (nur auf `/paracord`, nicht auf Startseite und Rechtsseiten). Eine gedrehte Öse zählt mit ihren eigenen Seiten; ob eine herzförmige oder sonst ungewöhnliche Öse passt, sagt wie im Original erst die Passprobe. Quellen der Techniken stehen als Link in einer Hinweiszeile; Bilder oder Texte daraus sind nicht übernommen.

## Etappe 7 im Einzelnen

**Schrank Forge** (`apps/web/src/cabinet/`, öffentlich unter `/schrank`; ohne Konto nur die Vorlagen zum Ansehen, alles andere mit Konto): Schubladen und Schränke mit druckbaren Einsätzen planen, prüfen und als Druckpaket exportieren. Der Quelltext fehlt (siehe „Schrank Forge“ unten); nachgebaut ist alles aus den Abnahmeordnern 1.39 bis 1.44 in `G:\FORGE_ThreeJS\_Archiv` und den Versionsberichten `docs/versions/1.39.md` bis `1.44.md` des Altprojekts.

- **Planlogik** (`packages/contracts/src/cabinet-plan.ts`, von Browser und Server gemeinsam genutzt): Dateiformat, zehn Modultypen, sechs Vorlagen, Prüfungen, Kacheln der Bodenmatte, Druckplatten, Stückliste, Druckanleitung, Clip-Passprobe.
- **Geometrie** (`packages/modules/labels/src/cabinet-planner.ts`, Modul `cabinet-planner` 1.0.0, ohne Katalogeintrag): baut jedes Teil mit manifold-3d an seinem Platz im Schrank (Module auf einer Bodenmatte stehen auf ihr); für das Druckpaket kommen die Teile zurück in die Drucklage. Vorschau und Druckpaket (`POST /api/v1/public/cabinet/preview` und `…/package`, Inhaltsprüfung aller Namen und Schildtexte) entstehen ganz im Rechen-Thread: die Vorschau samt JSON (`previewJson`), das Paket samt STL, 3MF und ZIP (`cabinetPackage` in `apps/api/src/compute.ts`); zum Server kommen nur die fertigen Bytes. Eigene Zugriffslimits, siehe „Obergrenzen“.
- **Plan:** Maße (Breite, Tiefe, lichte Höhe, Randspiel, Raster), Module aus der Bibliothek (Suche, Kategorien Alle/Behälter/Halter/Zubehör) frei platzieren, im Raster ziehen (Maus, Finger), mit Pfeiltasten verschieben (Umschalt: 1 mm), R dreht, Entf löscht, Rückgängig und Wiederholen (auch Strg+Z, Strg+Y). Eigenschaften mit Name, Maßen, Position, Wand und Boden, Spalten, Reihen, Lochmaß, Text, Spiel, Farbe 1–4, Drehen, Kopie, Löschen und Prüfstatus. Kennzahlen „Module im Plan“, „Fläche belegt“, „Druckprüfung“.
- **3D-Montage** im Studio-Viewport: Klick auf ein Modul wählt es und öffnet seine Eigenschaften (neuer optionaler Parameter `onPickPart` in `packages/ui/src/Viewport3D.tsx`, gewähltes Modul leuchtet). Teileliste mit Isolation eines Moduls.
- **Prüfungen:** Überlappung, Innenraum, Druckbett des gewählten Profils, Gesamthöhe (mit Bodenmatte), Auflage (halb auf einer Matte), fehlerhafte Module (zu enge Fächer, Stege, Löcher). Der Druckdialog nennt fehlende Module mit „… bearbeiten“, das ins Modul springt. Ein Teilpaket gibt es erst nach dem Häkchen „Nur die passenden Module als Teilpaket exportieren“; die Druckanleitung beginnt dann mit „TEILPAKET“ und den fehlenden Modulen, der Plan im Paket bleibt vollständig.
- **Boden auslegen** (Schrankmaße): Bodenmatte über den ganzen Innenraum, in so wenige gleich große Kacheln geteilt, wie aufs Druckbett passen (0,35 mm Fuge). Verbindungsclip für zwei gleich hohe Schalenränder; Clip-Passprobe mit 4 Spielen (0,2/0,35/0,5/0,7 mm) und 2 Probeschalen.
- **Export:** Druckplatten automatisch (größte Teile zuerst, gedreht wenn nötig), wahlweise nach Farbe getrennt; 3MF je Platte, STL je Teil, Stückliste (CSV), Druckanleitung, Plan und alles als ZIP. Druckerprofile sind die allgemeinen der Funkonext Forge (`PRINTER_CHOICES`), die Farben heißen neutral Farbe 1–4.
- **Datei:** `.schrank.json` (schema 1) öffnen und herunterladen; beide Archivpläne und die Pläne der Druckpakete laden (Testdaten in `tests/fixtures/cabinet/`). Ungültige Dateien oder Maße lassen den Plan unverändert und sagen warum.
- **Speichern:** nur mit Konto. Noch nicht gespeicherte Pläne bleiben im Browser (Entwurf `fnx-draft:guest:schrank`, 7 Tage, beim Abmelden gelöscht), „Projekt speichern“ legt sie im Konto ab als Projekt mit Modul `cabinet-planner` (Versionen wie in den anderen Studios; `/app/projects/<id>` verweist auf `/schrank?projekt=<id>`).
- **Seite:** Route mit Titel, Beschreibung, Sitemap, robots.txt und Breadcrumb; im Fuß jeder Seite und für Mitglieder unter „Werkzeuge“. Bedienelemente mindestens 44 px, Module im Plan sind Tasten mit Beschriftung, bei 390 px kein seitlicher Überlauf. Ohne WebGL ist nur die 3D-Montage aus, Plan, Prüfung und Export bleiben.

Messvergleich der Teile mit den STL aller sieben Druckpakete aus 1.39 und 1.41 (Bounding Box, Volumen, Dreiecke; alle geschlossen und einteilig). Die Pakete „mini-mit-boden“ und „clip-passprobe“ liegen als Referenz in `tests/fixtures/cabinet/stl-reference.json` und werden in `tests/cabinet-geometry.test.ts` bei jedem Lauf nachgemessen:

| Teil (Paket) | Typ | Original | Nachbau | Volumen Original / Nachbau (mm³) | Dreiecke |
|---|---|---|---|---|---|
| Kleinteile (1.39) | Fächerbox | 149 × 119 × 34 | gleich | 110.383,4 / 110.383,4 | 780 / 780 |
| Kleinteile (1.41 komplett) | Fächerbox | 147 × 119 × 34 | gleich | 109.357,2 / 109.357,2 | 780 / 780 |
| Vorrat | Griffbox | 119 × 119 × 62 | gleich | 95.351,1 / 95.351,1 | 236 / 236 |
| Alltag | Schale | 99 × 119 × 35 | gleich | 61.403,5 / 61.403,5 | 220 / 220 |
| Werkzeug | Langschale | 79 × 169 × 30 | gleich | 64.061,8 / 64.061,8 | 220 / 220 |
| Zubehör | Schale | 159 × 69 × 35 | gleich | 61.024,3 / 61.024,3 | 220 / 220 |
| Kabel | Kabelkamm | 129 × 39 × 20 | gleich | 79.956,5 / 79.956,5 | 188 / 188 |
| Reserve | Fächerbox | 159 × 79 × 34 | gleich | 76.642,5 / 76.642,5 | 444 / 444 |
| Rundteile | Rundhalter | 129 × 89 × 27 | gleich | 270.401,3 / 270.401,3 | 396 / 396 |
| Schrankboden 1/12 bis 12/12 | Bodenmatte | 140,99 × 118,1 × 3 | gleich | 49.945,8 / 49.945,8 | 108 / 108 |
| Probe A und B | Schale | 43 × 34 × 14 | gleich | 7.433,8 / 7.433,8 | 220 / 220 |
| Clip Spiel 0,2 / 0,35 / 0,5 / 0,7 mm | Verbindungsclip | 21 × 12,6 × 7,4 | gleich | 1.316,9 / 1.301,1 / 1.285,4 / 1.264,4, jeweils gleich | 124 / 124 |
| Schild „BÜRO“ | Schild | 79 × 27,05 × 3,8 | 79 × 27 × 3,8 | 6.784,9 / 6.952,9 (+2,5 %) | 1.556 / 2.324 |
| – | Trennsteg | kein STL | 119 × 29 × 40 | – | – |

Nachgebaut nach Bild (im Code als „nachgebaut nach Bild“ vermerkt): der **Trennsteg** (Fuß in Wandstärke, mittiger Steg über die volle Höhe; kein STL im Archiv) und der Inhalt der Vorlagen **Küche & Besteck, Schreibtisch & Kabel, Bad & Pflege, Werkbank & Schrauben** (überliefert sind nur Titel, Modulzahl und „A1 für große Teile“). **Alltag & Kleinteile** ist der Plan aus Abnahme 1.41, **Leerer Schrank** wie im Browsertest 1.39.

Abweichungen:

- **Drucker:** „mini“ wird zum Profil „Alle gängigen Drucker (ab 180 × 180 mm)“, „a1“ zu „256 × 256 mm“; unbekannte Drucker bekommen das 180-mm-Profil mit Hinweis. Mit 5 mm Rand ergibt das dieselben nutzbaren 170 × 170 mm wie das Original, also dieselben Kacheln.
- **Farben statt AMS-Slots:** Datei und Plan behalten das Feld `slot` (0–3); angezeigt wird „Farbe 1–4“, die Stückliste hat statt „Slot“ die Spalten „Farbe“ (Nummer) und „Farbname“, Dateinamen `…-F1-…` statt `…-S1-…`. Maße, Positionen, Drehung und Kachelspalten der Stückliste stimmen mit dem Original überein (`tests/cabinet-plan.test.ts`).
- **Druckplatten:** eigene Verteilung (Regale, größte Teile zuerst, 3 mm Abstand). Der Plan aus 1.41 braucht 5 statt 6 Platten, „Büro & Werkbank“ wie im Original 3.
- **Schild:** Space Mono der Funkonext Forge läuft breiter als die Schrift des Originals; die Schrift wird deshalb auf die Schildfläche eingepasst (+2,5 % Volumen, mehr Dreiecke). Die Umlautpunkte ragen nicht mehr 0,05 mm über den Rand.
- **Strenge Datei:** Zahlen außerhalb der Grenzen, NaN, unbekannte Typen, doppelte IDs und Schlüssel wie `__proto__` werden abgelehnt statt still begrenzt; fehlende neuere Felder bekommen die Vorgabe des Typs.
- **Mindestmaße** (Fach 8 mm, Steg 1,2 mm) und die Grenzen der Felder sind eigene Festlegungen; das Original ist dort unbekannt.
- **Obergrenzen** (eigene Festlegung gegen Überlast, denn ein Konto ist kostenlos): höchstens 60 Module und **200 Druckteile** je Plan, Kacheln der Bodenmatte mitgezählt (der größte Archivplan „mini-mit-boden“ hat 21); das Druckbett muss nach Abzug des Rands **mindestens 100 × 100 mm** nutzbar sein. Pläne darüber lehnt die Datei, die Seite und die Schnittstelle (422) mit einem Satz ab, der die Ursache nennt; Anfragen sind auf die Dateigröße plus 16 KB begrenzt. Ohne diese Grenzen ergab eine Matte 1996 × 1996 mm auf einem 20-mm-Bett 9.801 Kacheln (31 s für das Paket, 34 MB).
- **Dreiecksgrenze** (eigene Festlegung): höchstens **150.000 Dreiecke** je Plan (`MAX_CABINET_TRIANGLES`), für 3D-Montage und Druckpaket dieselbe Grenze, weil sie zum Plan gehört wie die Teilegrenze: ein Plan, der sich ansehen, aber nicht drucken ließe, wäre nicht zu erklären. Gezählt wird vor dem Bauen aus den Werten (`cabinetTriangleEstimate`): 108 je Quader mit runden Ecken, 112 je Fach, 144 je Mulde (36 Kreisabschnitte), 16 je Schlitz, Steg oder Ausschnitt, 4 je Konturpunkt der Schildschrift. Die Punkte je Zeichen stehen in einer erzeugten Tabelle (`packages/contracts/src/cabinet-label-costs.ts`, 5.817 Zeichen, `npm run cabinet-label-costs` nach einer Änderung der Schriften), damit der Browser ohne Schrift dasselbe zählt wie der Server. Die Schätzung ist an allen zehn Modultypen nachgemessen (sechs genau, Griffbox, Kamm und Schild wenige Dreiecke darüber, Fächerboxen bis ein Promille darunter). Übereinander gestapelte Akzente schneiden sich und ergeben Dreiecke, die keine Tabelle kennt; deshalb dürfen höchstens zwei auf einem Buchstaben stehen. Der Server zählt die Schilder vor dem Bauen mit der Schrift nach und lehnt über 165.000 selbst ab, falls Tabelle und Schrift auseinanderlaufen. Archivpläne und Vorlagen brauchen höchstens 8.328. Die Seite zeigt den Anteil an der Grenze in den Kennzahlen, der Satz der Ablehnung nennt das Modul, das am meisten braucht. Vorher ergaben 59 Fächer-, Mulden- und Schildmodule 661.872 Dreiecke, ein einziges Schild aus 24 Zeichen „☃“ 341.292.
- **Zugriffslimits je Anschluss** (`limits.*` in `apps/api/src/app.ts`): 60 3D-Ansichten je Minute (`cabinetPreview`), 6 Druckpakete je Minute (`cabinetPackage`; die Clip-Passprobe und einzelne Dateien mit mehr als 30.000 Dreiecken zählen als Paket), alle Anfragen an `…/package` zusammen 30 je Minute (`export`). Gezählt wird ein Paket erst, wenn es gerechnet wird; Rückfragen (409) und abgelehnte Pläne (422) verbrauchen keines. Je Server entstehen höchstens **zwei Pakete zugleich** (eines rechnet, eines wartet); das dritte bekommt 429 `CABINET.BUSY` mit der Bitte, es in ein paar Sekunden noch einmal zu versuchen. Die Limits sind so gewählt, dass ein Anschluss hier nicht mehr Rechenzeit binden kann als bei den anderen Generatoren (120 Vorschauen und 30 Exporte je Minute zu höchstens 0,36 s): an der Dreiecksgrenze kostet eine Ansicht 0,7 s und ein Paket 1,6 s. Einzelne Dateien (`entry`) bauen nur ihre eigenen Teile. `/public/text-check` nimmt höchstens 16 KB an (der größte Plan schickt 15,7 KB).
- **Last, gemessen** (Entwicklungsrechner, `app.inject`, ein Rechen-Thread): Für den größten erlaubten Plan (149.824 Dreiecke, 66 Teile) bleibt der Thread des Servers je 3D-Ansicht 1 bis 7 ms belegt (Antwort 5,5 MB, komprimiert 0,5 MB) und je Druckpaket 4 bis 32 ms (2,9 MB). Auf dem alten Weg brauchte derselbe Plan 83 ms und 1,0 s, der damals größte Plan (661.872 Dreiecke) 0,4 s und 4,4 s bei 1,8 MB komprimierter Ansicht (unkomprimiert hochgerechnet 24 MB) und 12,6 MB Paket. Ohne Rechen-Thread (kleine Server) rechnet der Server selbst: 0,8 s je Ansicht und 1,9 s je Paket, begrenzt durch die Limits oben.
- **Druckanleitung** herstellerneutral, Kopf „Funkonext Forge · Schrank Forge · <Name>“.

Grenzen: Die Schrank Forge steht nicht im Katalog und hat keinen Eintrag unter „Neu erstellen“; gespeicherte Pläne erscheinen in „Meine Projekte“ und öffnen über einen Verweis die Seite `/schrank` (Vorschaubild und Liste dort sind nicht eigens geprüft). Ein Gastentwurf hält 7 Tage. Die 3D-Montage rechnet auf dem Server und braucht eine Verbindung; der Plan und die Stückliste funktionieren ohne. Kacheln, Clips und Schalen sind wie im Original ohne Steckverbindung zwischen den Kacheln.

## Schrank Forge

In Version 1.44 ist der Quelltext nicht mehr enthalten, auch nicht im Archiv. Vorhanden sind nur die Abnahmeordner 1.39 bis 1.44. Sie liegen seit Dezember 2026 mit den übrigen Abnahmen und einer Sicherung des Altprojekts in `G:\FORGE_ThreeJS\_Archiv` und enthalten Bilder, ein Bedienvideo, Druckpakete und zwei Beispielpläne (`plan.schrank.json`, `schrankprojekt.json`). Daraus ist die Funktion in Etappe 7 nachgebaut (siehe oben); die Teile stimmen bis auf das Schild mit den STL der Druckpakete überein. Taucht eine Sicherung des Quelltexts auf, lassen sich die als „nachgebaut nach Bild“ markierten Teile damit abgleichen.

## Rechte

Motive aus Fluent Emoji High Contrast stehen unter der MIT-Lizenz, Motive aus Material Icons unter der Apache-Lizenz 2.0. Beide erlauben die Nutzung, auch gewerblich, wenn der Lizenztext beiliegt. Er steht unter „Lizenzen“. Industrial Shield, FORGE Standard, Contour Works und Studio-Edition sind Eigenentwürfe des Vorgängerprojekts.
