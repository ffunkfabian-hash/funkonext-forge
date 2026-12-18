export type DinSignKind = "warning" | "prohibition" | "mandatory" | "rescue" | "info";

export type DinPictogramId =
  // === WARNZEICHEN (W · 29 Zeichen) ===
  | "exclamation"
  | "explosive"
  | "radioactive"
  | "laser"
  | "non_ionizing"
  | "magnetic_field"
  | "trip_hazard"
  | "drop_hazard"
  | "biohazard"
  | "low_temp"
  | "slippery"
  | "electricity"
  | "dog"
  | "forklift"
  | "overhead_load"
  | "toxic"
  | "hot_surface"
  | "auto_start"
  | "crushing"
  | "overhead_obstacle"
  | "fire"
  | "sharp_element"
  | "bio_chem"
  | "hand_crush"
  | "counter_rotating"
  | "battery"
  | "optical_radiation"
  | "oxidizing"
  | "gas_cylinder"
  // === VERBOTSZEICHEN (P · 24 Zeichen) ===
  | "no_general"
  | "no_smoking"
  | "no_flame"
  | "no_pedestrians"
  | "no_drinking_water"
  | "no_entry"
  | "no_pacemaker"
  | "no_metal"
  | "no_climbing"
  | "no_touch"
  | "no_water_extinguish"
  | "no_heavy_load"
  | "no_phone"
  | "no_reach_in"
  | "no_spray"
  | "no_sitting"
  | "no_stepping"
  | "no_elevator_fire"
  | "no_dogs"
  | "no_food"
  | "no_storage"
  | "no_photo"
  | "no_switching"
  | "no_bicycles"
  // === GEBOTSZEICHEN (M · 20 Zeichen) ===
  | "mandatory_general"
  | "read_manual"
  | "ear_protection"
  | "goggles"
  | "earth_connect"
  | "unplug"
  | "safety_boots"
  | "gloves"
  | "protective_clothing"
  | "wash_hands"
  | "use_handrail"
  | "face_shield"
  | "helmet"
  | "high_vis"
  | "mask"
  | "harness"
  | "disconnect_lock"
  | "keep_locked"
  | "pedestrian_path"
  | "trash_bin"
  // === RETTUNGS- & BRANDSCHUTZZEICHEN (E/F · 20 Zeichen) ===
  | "exit_arrow"
  | "exit_arrow_left"
  | "first_aid"
  | "emergency_phone"
  | "arrow_up"
  | "arrow_down"
  | "assembly_point"
  | "break_glass"
  | "doctor"
  | "aed_heart"
  | "eyewash"
  | "safety_shower"
  | "fire_extinguisher"
  | "fire_hose"
  | "fire_ladder"
  | "fire_equipment"
  | "fire_alarm"
  | "fire_phone"
  | "fire_door"
  | "emergency_stop"
  // === HINWEISSCHILDER & ALLTAG (11 Zeichen) ===
  | "camera"
  | "printer_3d"
  | "moon"
  | "no_ads"
  | "wifi"
  | "bell"
  | "package"
  | "parking"
  | "info_i"
  | "wc_unisex"
  | "recycling";

export interface DinPictogramSpec {
  id: DinPictogramId;
  /** Norm code (ISO 7010, or DIN 4844-2 as "D-…"); empty for own symbols without a verified code (G10). */
  code: string;
  /** Codes this symbol carried in earlier versions, so saved CSV batches keep resolving. */
  legacyCodes?: string[];
  label: string;
  caption: string;
  sub: string;
  group: DinSignKind;
  useCase: string;
  rescueColorHex?: string;
}

export const DIN_PICTOGRAM_SPECS: DinPictogramSpec[] = [
  // === WARNZEICHEN (W · 29) ===
  { id: "exclamation", code: "W001", label: "W001 · Allgemeines Warnzeichen (!)", caption: "ACHTUNG GEFAHR", sub: "VORSICHT", group: "warning", useCase: "Werkstatt, Maschine & Lager" },
  { id: "explosive", code: "W002", label: "W002 · Explosionsgefährliche Stoffe", caption: "EXPLOSIONSGEFAHR", sub: "KEINE FUNKEN", group: "warning", useCase: "Chemielager, Garage & Werkstatt" },
  { id: "radioactive", code: "W003", label: "W003 · Radioaktive Stoffe", caption: "RADIOAKTIV", sub: "SPERRBEREICH", group: "warning", useCase: "Labor, Hobby-Deko & Sci-Fi" },
  { id: "laser", code: "W004", label: "W004 · Warnung vor Laserstrahl", caption: "LASERSTRAHL", sub: "SCHUTZBRILLE PFLICHT", group: "warning", useCase: "Lasergravierer, Cutter & Maker-Space" },
  { id: "non_ionizing", code: "W005", label: "W005 · Nichtionisierende Strahlung / Funk", caption: "FUNKSTRAHLUNG", sub: "ABSTAND HALTEN", group: "warning", useCase: "Antenne, Funkstation & Technikraum" },
  { id: "magnetic_field", code: "W006", label: "W006 · Starkes Magnetfeld", caption: "MAGNETFELD", sub: "VORSICHT KARTEN", group: "warning", useCase: "Neodym-Lager, Werkstatt & Labor" },
  { id: "trip_hazard", code: "W007", label: "W007 · Hindernisse / Stolpergefahr", caption: "STOLPERGEFAHR", sub: "STUFE BEACHTEN", group: "warning", useCase: "Treppenhaus, Keller & Baustelle" },
  { id: "drop_hazard", code: "W008", label: "W008 · Absturzgefahr", caption: "ABSTURZGEFAHR", sub: "NICHT HINAUSLEHNEN", group: "warning", useCase: "Balkon, Empore, Rampe & Baustelle" },
  { id: "biohazard", code: "W009", label: "W009 · Biogefährdung", caption: "BIOGEFÄHRDUNG", sub: "SCHUTZMASSNAHMEN", group: "warning", useCase: "Labor, Kompost & Hobby-Deko" },
  { id: "low_temp", code: "W010", label: "W010 · Niedrige Temperatur / Kälte", caption: "KÄLTE / FROST", sub: "KÜHLBEREICH", group: "warning", useCase: "Kühlraum, Tiefkühler & Garage" },
  { id: "slippery", code: "W011", label: "W011 · Rutschgefahr", caption: "RUTSCHGEFAHR", sub: "NASSER BODEN", group: "warning", useCase: "Eingang, Waschplatz & Werkstatt" },
  { id: "electricity", code: "W012", label: "W012 · Elektrische Spannung (Blitz)", caption: "HOCHSPANNUNG", sub: "LEBENSGEFAHR", group: "warning", useCase: "Sicherungskasten, Schaltschrank & Netzteil" },
  { id: "dog", code: "W013", label: "W013 · Warnung vor Wachhund", caption: "VORSICHT HUND!", sub: "TOR BITTE SCHLIESSEN", group: "warning", useCase: "Gartentor, Zaun & Hofeingang" },
  { id: "forklift", code: "W014", label: "W014 · Flurförderzeuge / Stapler", caption: "STAPLERVERKEHR", sub: "FAHRWEG BEACHTEN", group: "warning", useCase: "Lager, Halle & Hof" },
  { id: "overhead_load", code: "W015", label: "W015 · Schwebende Last", caption: "SCHWEBENDE LAST", sub: "NICHT DARUNTER TRETEN", group: "warning", useCase: "Kranbahn, Seilwinde & Werkstatt" },
  { id: "toxic", code: "W016", label: "W016 · Giftige Stoffe", caption: "GIFTIGE STOFFE", sub: "VERSCHLOSSEN HALTEN", group: "warning", useCase: "Chemieschrank, Pflanzenschutz & Labor" },
  { id: "hot_surface", code: "W017", label: "W017 · Heiße Oberfläche / 3D-Düse", caption: "HEISSE DÜSE", sub: "3D-DRUCKER LÄUFT", group: "warning", useCase: "3D-Drucker, Lötplatz, Ofen & Heizung" },
  { id: "auto_start", code: "W018", label: "W018 · Automatischer Anlauf", caption: "AUTO-ANLAUF", sub: "MASCHINE STARTET SELBST", group: "warning", useCase: "CNC, Kompressor, Pumpe & 3D-Drucker" },
  { id: "crushing", code: "W019", label: "W019 · Quetschgefahr", caption: "QUETSCHGEFAHR", sub: "BEWEGLICHE TEILE", group: "warning", useCase: "Torantrieb, Presse & CNC-Fräse" },
  { id: "overhead_obstacle", code: "W020", label: "W020 · Hindernis im Kopfbereich", caption: "KOPF EINZIEHEN", sub: "NIEDRIGE DURCHGANGSHÖHE", group: "warning", useCase: "Keller, Dachboden & Garage" },
  { id: "fire", code: "W021", label: "W021 · Feuergefährliche Stoffe", caption: "FEUERGEFÄHRLICH", sub: "KEIN OFFENES FEUER", group: "warning", useCase: "IPA, Lacke, Benzin & Garage" },
  { id: "sharp_element", code: "W022", label: "W022 · Spitze / scharfe Gegenstände", caption: "SCHNITTGEFAHR", sub: "SCHARFE KLINGEN", group: "warning", useCase: "Werkbank, Säge & Cutter-Ablage" },
  { id: "bio_chem", code: "W023", label: "W023 · Ätzende Stoffe / Resin", caption: "ÄTZENDE STOFFE", sub: "HANDSCHUHE TRAGEN", group: "warning", useCase: "Resin-3D-Druck, Reiniger & Labor" },
  { id: "hand_crush", code: "W024", label: "W024 · Hand-Quetschgefahr", caption: "HÄNDE WEG", sub: "QUETSCHGEFAHR", group: "warning", useCase: "Klappen, Türen & Maschinen" },
  { id: "counter_rotating", code: "W025", label: "W025 · Gegenläufige Rollen / Einzug", caption: "EINZUGSGEFAHR", sub: "WALZEN & RIEMEN", group: "warning", useCase: "Extruder, Walzen & Werkstattmaschinen" },
  { id: "battery", code: "W026", label: "W026 · Akku- / LiPo-Ladestation", caption: "AKKU-LADEPLATZ", sub: "NICHT UNBEAUFSICHTIGT", group: "warning", useCase: "LiPo-Koffer, E-Bike & Werkzeug-Akkus" },
  { id: "optical_radiation", code: "W027", label: "W027 · Optische / UV-Strahlung", caption: "UV-STRAHLUNG", sub: "NICHT HINEINSEHEN", group: "warning", useCase: "UV-Härtungskammer, Resin & Schweißen" },
  { id: "oxidizing", code: "W028", label: "W028 · Brandfördernde Stoffe", caption: "BRANDFÖRDERND", sub: "KÜHL LAGERN", group: "warning", useCase: "Chemieschrank & Werkstatt" },
  { id: "gas_cylinder", code: "W029", label: "W029 · Druckgasflaschen", caption: "DRUCKGASFLASCHEN", sub: "GEGEN UMFALLEN SICHERN", group: "warning", useCase: "Grillgas, CO2 & Schweißgas" },

  // === VERBOTSZEICHEN (P · 24) ===
  { id: "no_general", code: "P001", label: "P001 · Allgemeines Verbotszeichen", caption: "VERBOTEN", sub: "BITTE BEACHTEN", group: "prohibition", useCase: "Universal-Verbotsschild" },
  { id: "no_smoking", code: "P002", label: "P002 · Rauchen verboten", caption: "RAUCHEN VERBOTEN", sub: "NICHTRAUCHERZONE", group: "prohibition", useCase: "Eingang, Balkon, Werkstatt & Garage" },
  { id: "no_flame", code: "P003", label: "P003 · Feuer & offenes Licht verboten", caption: "KEIN OFFENES FEUER", sub: "BRANDGEFAHR", group: "prohibition", useCase: "Lager, Garage & Holzwerkstatt" },
  { id: "no_pedestrians", code: "P004", label: "P004 · Für Fußgänger verboten", caption: "KEIN DURCHGANG", sub: "FÜR FUSSGÄNGER VERBOTEN", group: "prohibition", useCase: "Einfahrt, Lager & Privatweg" },
  { id: "no_drinking_water", code: "P005", label: "P005 · Kein Trinkwasser", caption: "KEIN TRINKWASSER", sub: "BRAUCHWASSER", group: "prohibition", useCase: "Gartenhahn, Zisterne & Garage" },
  { id: "no_entry", code: "D-P006", legacyCodes: ["P006"], label: "D-P006 · Zutritt für Unbefugte verboten (DIN 4844-2 / ASR A1.3)", caption: "ZUTRITT VERBOTEN", sub: "NUR FÜR BEFUGTE", group: "prohibition", useCase: "Technikraum, Werkstatt & Privatbereich" },
  { id: "no_pacemaker", code: "P007", label: "P007 · Verboten bei Herzschrittmacher", caption: "HERZSCHRITTMACHER", sub: "ZUTRITT VERBOTEN", group: "prohibition", useCase: "Starke Magnete, Induktion & Technik" },
  { id: "no_metal", code: "P008", label: "P008 · Metallteile & Uhren verboten", caption: "KEIN METALL", sub: "UHREN ABLEGEN", group: "prohibition", useCase: "Magnetfeld, Elektronik & Werkstatt" },
  { id: "no_climbing", code: "P009", label: "P009 · Aufsteigen verboten", caption: "BESTEIGEN VERBOTEN", sub: "NICHT KLETTERN", group: "prohibition", useCase: "Regal, Dach & Gerüst" },
  { id: "no_touch", code: "P010", label: "P010 · Berühren verboten", caption: "NICHT BERÜHREN", sub: "DRUCK / MASCHINE LÄUFT", group: "prohibition", useCase: "3D-Druckbett, Ausstellung & Lackierung" },
  { id: "no_water_extinguish", code: "P011", label: "P011 · Mit Wasser löschen verboten", caption: "NICHT MIT WASSER", sub: "LÖSCHEN VERBOTEN", group: "prohibition", useCase: "Elektroverteilung, Fett & LiPo-Akku" },
  { id: "no_heavy_load", code: "P012", label: "P012 · Keine schwere Last", caption: "NICHT BELASTEN", sub: "TRAGLAST BEACHTEN", group: "prohibition", useCase: "Abdeckung, Regal & Lichtkuppel" },
  { id: "no_phone", code: "P013", label: "P013 · Mobiltelefone verboten", caption: "HANDY AUS", sub: "BITTE RUHE", group: "prohibition", useCase: "Besprechungsraum, Studio & Technik" },
  { id: "no_reach_in", code: "P015", label: "P015 · Hineingreifen verboten", caption: "NICHT HINEINGREIFEN", sub: "BEWEGLICHE TEILE", group: "prohibition", useCase: "3D-Drucker, CNC & Lüfter" },
  { id: "no_spray", code: "P016", label: "P016 · Mit Wasser spritzen verboten", caption: "NICHT ABSPRITZEN", sub: "ELEKTRONIK", group: "prohibition", useCase: "Technikschrank, Steckdose & Maschine" },
  { id: "no_sitting", code: "P018", label: "P018 · Sitzen verboten", caption: "NICHT SITZEN", sub: "BITTE FREIHALTEN", group: "prohibition", useCase: "Abdeckung, Geländer & Werkbank" },
  { id: "no_stepping", code: "P019", label: "P019 · Betreten der Fläche verboten", caption: "NICHT BETRETEN", sub: "FLÄCHE FREIHALTEN", group: "prohibition", useCase: "Rasen, Abdeckung & Trockenzone" },
  { id: "no_elevator_fire", code: "P020", label: "P020 · Aufzug im Brandfall nicht benutzen", caption: "AUFZUG NICHT", sub: "IM BRANDFALL BENUTZEN", group: "prohibition", useCase: "Treppenhaus & Aufzugstür" },
  { id: "no_dogs", code: "P021", label: "P021 · Hunde verboten", caption: "HUNDE VERBOTEN", sub: "BITTE DRAUSSEN", group: "prohibition", useCase: "Eingang, Vereinsheim & Werkstatt" },
  { id: "no_food", code: "P022", label: "P022 · Essen & Trinken verboten", caption: "KEIN ESSEN", sub: "AM ARBEITSPLATZ", group: "prohibition", useCase: "Resin-Drucker, PC & Labor" },
  { id: "no_storage", code: "P023", label: "P023 · Abstellen / Lagern verboten", caption: "NICHT ABSTELLEN", sub: "FLÄCHE FREIHALTEN", group: "prohibition", useCase: "Fluchtweg, Schaltschrank & Garage" },
  { id: "no_photo", code: "P029", label: "P029 · Fotografieren verboten", caption: "KEINE FOTOS", sub: "PRIVATBEREICH", group: "prohibition", useCase: "Werkstatt, Prototypen & Privatbereich" },
  { id: "no_switching", code: "P031", label: "P031 · Schalten verboten", caption: "NICHT SCHALTEN", sub: "ES WIRD GEARBEITET", group: "prohibition", useCase: "Sicherungskasten & Hauptschalter" },
  { id: "no_bicycles", code: "", legacyCodes: ["P-BIKE"], label: "Fahrräder abstellen verboten (eigenes Symbol, kein Normcode)", caption: "KEINE FAHRRÄDER", sub: "BITTE FREIHALTEN", group: "prohibition", useCase: "Hauseingang, Hof & Zaun" },

  // === GEBOTSZEICHEN (M · 20) ===
  { id: "mandatory_general", code: "M001", label: "M001 · Allgemeines Gebotszeichen (!)", caption: "BITTE BEACHTEN", sub: "SICHERHEITSHINWEIS", group: "mandatory", useCase: "Allgemeine Vorgaben in Werkstatt & Verein" },
  { id: "read_manual", code: "M002", label: "M002 · Gebrauchsanleitung beachten", caption: "ANLEITUNG", sub: "VORHER LESEN", group: "mandatory", useCase: "3D-Drucker, CNC & Leihgeräte" },
  { id: "ear_protection", code: "M003", label: "M003 · Gehörschutz benutzen", caption: "GEHÖRSCHUTZ", sub: "TRAGEN", group: "mandatory", useCase: "Säge, Fräse & Kompressor" },
  { id: "goggles", code: "M004", label: "M004 · Augenschutz / Schutzbrille", caption: "SCHUTZBRILLE", sub: "IN DER WERKSTATT", group: "mandatory", useCase: "Holz-, Metall-, Laser- & Resin-Platz" },
  { id: "earth_connect", code: "M005", label: "M005 · Vor Benutzung erden", caption: "ERDEN / ESD", sub: "SCHUTZ BEACHTEN", group: "mandatory", useCase: "Elektronik-Werkbank & Lötarbeitsplatz" },
  { id: "unplug", code: "M006", label: "M006 · Netzstecker ziehen", caption: "STECKER ZIEHEN", sub: "VOR WARTUNG", group: "mandatory", useCase: "3D-Drucker, Kreissäge & Maschine" },
  { id: "safety_boots", code: "M008", label: "M008 · Fußschutz / Sicherheitsschuhe", caption: "FUSSSCHUTZ", sub: "SICHERHEITSSCHUHE", group: "mandatory", useCase: "Werkstatt, Baustelle & Lager" },
  { id: "gloves", code: "M009", label: "M009 · Handschutz benutzen", caption: "HANDSCHUHE", sub: "TRAGEN", group: "mandatory", useCase: "Resin-3D-Druck, Metall & Garten" },
  { id: "protective_clothing", code: "M010", label: "M010 · Schutzkleidung benutzen", caption: "SCHUTZKLEIDUNG", sub: "TRAGEN", group: "mandatory", useCase: "Werkstatt, Lackierplatz & Labor" },
  { id: "wash_hands", code: "M011", label: "M011 · Hände waschen", caption: "HÄNDE WASCHEN", sub: "NACH DER ARBEIT", group: "mandatory", useCase: "Waschbecken, Werkstatt & Bad" },
  { id: "use_handrail", code: "M012", label: "M012 · Handlauf benutzen", caption: "HANDLAUF", sub: "BITTE BENUTZEN", group: "mandatory", useCase: "Kellertreppe & Dachboden" },
  { id: "face_shield", code: "M013", label: "M013 · Gesichtsschutz benutzen", caption: "GESICHTSSCHUTZ", sub: "BEIM SCHLEIFEN", group: "mandatory", useCase: "Flex, Drechselbank & Resin" },
  { id: "helmet", code: "M014", label: "M014 · Kopfschutz benutzen", caption: "KOPFSCHUTZ", sub: "HELM TRAGEN", group: "mandatory", useCase: "Baustelle, Rohbau & Kranbereich" },
  { id: "high_vis", code: "M015", label: "M015 · Warnkleidung benutzen", caption: "WARNWESTE", sub: "TRAGEN", group: "mandatory", useCase: "Hof, Lager & Fahrzeugbereich" },
  { id: "mask", code: "M017", label: "M017 · Atemschutz / Maske benutzen", caption: "ATEMSCHUTZ", sub: "BEIM SCHLEIFEN & RESIN", group: "mandatory", useCase: "Schleifplatz, Lackierkabine & Resin" },
  { id: "harness", code: "M018", label: "M018 · Auffanggurt benutzen", caption: "AUFFANGGURT", sub: "ANLEGEN", group: "mandatory", useCase: "Dacharbeit & Bühne" },
  { id: "disconnect_lock", code: "M021", label: "M021 · Vor Wartung freischalten", caption: "FREISCHALTEN", sub: "GEGEN START SICHERN", group: "mandatory", useCase: "Schaltschrank & Maschinenwartung" },
  { id: "keep_locked", code: "M028", legacyCodes: ["M022"], label: "M028 · Verschlossen halten", caption: "ABSCHLIESSEN", sub: "TÜR VERSCHLIESSEN", group: "mandatory", useCase: "Chemieschrank, Keller & Geräteschuppen" },
  { id: "pedestrian_path", code: "M024", label: "M024 · Fußgängerweg benutzen", caption: "FUSSWEG", sub: "BITTE BENUTZEN", group: "mandatory", useCase: "Hof, Garage & Vereinsgelände" },
  { id: "trash_bin", code: "M030", legacyCodes: ["M025"], label: "M030 · Abfallbehälter benutzen", caption: "ABFALL HIER", sub: "SAUBER HALTEN", group: "mandatory", useCase: "Werkstatt, Filament-Reste & Vereinsheim" },

  // === RETTUNGS- & BRANDSCHUTZZEICHEN (E/F · 20) ===
  { id: "exit_arrow", code: "E002", legacyCodes: ["E001"], label: "E002 · Notausgang (rechts) mit Richtungspfeil →", caption: "NOTAUSGANG", sub: "FLUCHTWEG RECHTS", group: "rescue", useCase: "Flur, Keller & Vereinsheim", rescueColorHex: "#15803D" },
  { id: "exit_arrow_left", code: "E001", legacyCodes: ["E002"], label: "E001 · Notausgang (links) mit Richtungspfeil ←", caption: "NOTAUSGANG", sub: "FLUCHTWEG LINKS", group: "rescue", useCase: "Flur, Keller & Vereinsheim", rescueColorHex: "#15803D" },
  { id: "first_aid", code: "E003", label: "E003 · Erste Hilfe (Kreuz)", caption: "ERSTE HILFE", sub: "VERBANDSKASTEN", group: "rescue", useCase: "Verbandskasten, Büro & Werkstatt", rescueColorHex: "#15803D" },
  { id: "emergency_phone", code: "E004", label: "E004 · Notruftelefon", caption: "NOTRUF 112", sub: "NOTRUFTELEFON", group: "rescue", useCase: "Werkstatt, Flur & Vereinsheim", rescueColorHex: "#15803D" },
  { id: "arrow_up", code: "", legacyCodes: ["E005"], label: "Richtungspfeil Fluchtweg geradeaus / hoch ↑ (Zusatzzeichen, kein eigener Code)", caption: "FLUCHTWEG", sub: "GERADEAUS", group: "rescue", useCase: "Treppenhaus & Flur", rescueColorHex: "#15803D" },
  { id: "arrow_down", code: "", legacyCodes: ["E006"], label: "Richtungspfeil Fluchtweg abwärts ↓ (Zusatzzeichen, kein eigener Code)", caption: "NOTAUSGANG", sub: "TREPPE ABWÄRTS", group: "rescue", useCase: "Treppenhaus & Ausgang", rescueColorHex: "#15803D" },
  { id: "assembly_point", code: "E007", label: "E007 · Sammelstelle", caption: "SAMMELSTELLE", sub: "IM NOTFALL", group: "rescue", useCase: "Hof, Parkplatz & Verein", rescueColorHex: "#15803D" },
  { id: "break_glass", code: "E008", label: "E008 · Scheibe einschlagen (Zugang im Notfall)", caption: "NOTSCHLÜSSEL", sub: "IM NOTFALL ÖFFNEN", group: "rescue", useCase: "Schlüsselkasten & Notausgang", rescueColorHex: "#15803D" },
  { id: "doctor", code: "E009", label: "E009 · Arzt", caption: "HAUSAPOTHEKE", sub: "ERSTE HILFE", group: "rescue", useCase: "Haushalt, Werkstatt & Verein", rescueColorHex: "#15803D" },
  { id: "aed_heart", code: "E010", label: "E010 · Defibrillator (AED)", caption: "DEFIBRILLATOR", sub: "AED STANDORT", group: "rescue", useCase: "Vereinsheim, Sporthalle & Eingang", rescueColorHex: "#15803D" },
  { id: "eyewash", code: "E011", label: "E011 · Augenspüleinrichtung", caption: "AUGENDUSCHE", sub: "SPÜLFLASCHE", group: "rescue", useCase: "Resin-Werkstatt, Chemie & Labor", rescueColorHex: "#15803D" },
  { id: "safety_shower", code: "E012", label: "E012 · Notdusche", caption: "NOTDUSCHE", sub: "SOFORT SPÜLEN", group: "rescue", useCase: "Werkstatt & Labor", rescueColorHex: "#15803D" },
  { id: "fire_extinguisher", code: "F001", label: "F001 · Feuerlöscher", caption: "FEUERLÖSCHER", sub: "STANDORT", group: "rescue", useCase: "Garage, Heizungskeller & Werkstatt", rescueColorHex: "#DC2626" },
  { id: "fire_hose", code: "F002", label: "F002 · Löschschlauch / Wandhydrant", caption: "LÖSCHSCHLAUCH", sub: "FREIHALTEN", group: "rescue", useCase: "Halle, Hof & Treppenhaus", rescueColorHex: "#DC2626" },
  { id: "fire_ladder", code: "F003", label: "F003 · Feuerleiter", caption: "FEUERLEITER", sub: "FREIHALTEN", group: "rescue", useCase: "Außenwand & Hof", rescueColorHex: "#DC2626" },
  { id: "fire_equipment", code: "F004", label: "F004 · Mittel zur Brandbekämpfung", caption: "BRANDSCHUTZ", sub: "LÖSCHDECKE / MITTEL", group: "rescue", useCase: "Küche, Werkstatt & Garage", rescueColorHex: "#DC2626" },
  { id: "fire_alarm", code: "F005", label: "F005 · Brandmelder / Feueralarm", caption: "BRANDMELDER", sub: "ALARM AUSLÖSEN", group: "rescue", useCase: "Flur, Werkstatt & Vereinsheim", rescueColorHex: "#DC2626" },
  { id: "fire_phone", code: "F006", label: "F006 · Brandmeldetelefon", caption: "FEUERWEHR 112", sub: "NOTRUF", group: "rescue", useCase: "Werkstatt & Vereinsheim", rescueColorHex: "#DC2626" },
  { id: "fire_door", code: "F007", label: "F007 · Brandschutztür", caption: "BRANDSCHUTZTÜR", sub: "GESCHLOSSEN HALTEN", group: "rescue", useCase: "Keller, Garage & Heizungsraum", rescueColorHex: "#DC2626" },
  { id: "emergency_stop", code: "", legacyCodes: ["F-NOT"], label: "Not-Aus / Hauptschalter (eigenes Symbol, kein Normcode)", caption: "NOT-AUS", sub: "HAUPTSCHALTER", group: "rescue", useCase: "Werkbank, CNC & 3D-Drucker-Leiste", rescueColorHex: "#DC2626" },

  // === HINWEISSCHILDER & ALLTAG (11) ===
  // H001–H011 are FORGE's own short IDs for everyday signs (no ISO 7010 series exists with "H"); kept for CSV batches.
  { id: "camera", code: "H001", label: "H001 · Videoüberwachung / Kamera", caption: "VIDEOÜBERWACHUNG", sub: "PRIVATGRUNDSTÜCK", group: "info", useCase: "Hofeinfahrt, Haustür & Lager" },
  { id: "printer_3d", code: "H002", label: "H002 · 3D-Drucker in Betrieb", caption: "3D-DRUCKER LÄUFT", sub: "BITTE TÜR GESCHLOSSEN", group: "info", useCase: "Maker-Werkstatt & Hobbyraum" },
  { id: "moon", code: "H003", label: "H003 · Bitte nicht stören / Ruhe", caption: "BITTE NICHT STÖREN", sub: "MEETING / RUHEZEIT", group: "info", useCase: "Homeoffice, Büro & Kinderzimmer" },
  { id: "no_ads", code: "H004", label: "H004 · Keine Werbung / Briefkasten", caption: "KEINE WERBUNG", sub: "UND KOSTENLOSE ZEITUNGEN", group: "info", useCase: "Briefkasten & Haustür" },
  { id: "wifi", code: "H005", label: "H005 · Gäste-WLAN", caption: "GÄSTE-WLAN", sub: "ZUGANG AUF ANFRAGE", group: "info", useCase: "Wohnzimmer, Ferienwohnung & Büro" },
  { id: "bell", code: "H006", label: "H006 · Bitte klingeln", caption: "BITTE KLINGELN", sub: "WIR SIND IM GARTEN", group: "info", useCase: "Haustür & Hoftor" },
  { id: "package", code: "H007", label: "H007 · Paketablage / Lieferung", caption: "PAKETABLAGE", sub: "BITTE HIER ABSTELLEN", group: "info", useCase: "Haustür, Carport & Terrasse" },
  { id: "parking", code: "H008", label: "H008 · Parken / Ausfahrt freihalten", caption: "AUSFAHRT FREIHALTEN", sub: "TAG UND NACHT", group: "info", useCase: "Garage, Stellplatz & Hofeinfahrt" },
  { id: "info_i", code: "H009", label: "H009 · Allgemeiner Hinweis (i)", caption: "WICHTIGER HINWEIS", sub: "BITTE BEACHTEN", group: "info", useCase: "Universal-Hinweisschild" },
  { id: "wc_unisex", code: "H010", label: "H010 · WC / Gäste-Toilette", caption: "WC · TOILETTE", sub: "GÄSTE", group: "info", useCase: "Wohnung, Büro & Vereinsheim" },
  { id: "recycling", code: "H011", label: "H011 · Recycling / Filament-Sortierung", caption: "RECYCLING", sub: "PLA / PETG SORTIEREN", group: "info", useCase: "Werkstatt, Küche & Wertstoff-Ecke" },
];

export type Pt2 = [number, number];
export type Poly2 = Pt2[];

function signedArea(poly: Poly2): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

export function ensureCCW(poly: Poly2): Poly2 {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

function roundedRect(cx: number, cy: number, w: number, h: number, rRaw = 0.04, segs = 5): Poly2 {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.max(0.002, Math.min(rRaw, hw * 0.92, hh * 0.92));
  const corners: Array<[number, number, number, number]> = [
    [cx + hw - r, cy - hh + r, -Math.PI / 2, 0],
    [cx + hw - r, cy + hh - r, 0, Math.PI / 2],
    [cx - hw + r, cy + hh - r, Math.PI / 2, Math.PI],
    [cx - hw + r, cy - hh + r, Math.PI, Math.PI * 1.5],
  ];
  const pts: Poly2 = [];
  for (const [ox, oy, a0, a1] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
    }
  }
  return ensureCCW(pts);
}

function circle(cx: number, cy: number, r: number, segs = 22): Poly2 {
  const pts: Poly2 = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return ensureCCW(pts);
}

function rotRect(cx: number, cy: number, w: number, h: number, deg: number): Poly2 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const hw = w / 2;
  const hh = h / 2;
  const base: Poly2 = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  return ensureCCW(base.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]));
}

function capsule(x1: number, y1: number, x2: number, y2: number, width: number, capSegs = 6): Poly2 {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const r = width / 2;
  if (len < 1e-4) return circle(x1, y1, r, 14);
  const baseAng = Math.atan2(dy, dx);
  const pts: Poly2 = [];
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAng - Math.PI / 2 + (Math.PI * i) / capSegs;
    pts.push([x2 + Math.cos(a) * r, y2 + Math.sin(a) * r]);
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAng + Math.PI / 2 + (Math.PI * i) / capSegs;
    pts.push([x1 + Math.cos(a) * r, y1 + Math.sin(a) * r]);
  }
  return ensureCCW(pts);
}

function arcBand(cx: number, cy: number, rIn: number, rOut: number, deg0: number, deg1: number, segs = 16): Poly2 {
  const a0 = (deg0 * Math.PI) / 180;
  const a1 = (deg1 * Math.PI) / 180;
  const pts: Poly2 = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((a1 - a0) * i) / segs;
    pts.push([cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut]);
  }
  for (let i = segs; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / segs;
    pts.push([cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn]);
  }
  return ensureCCW(pts);
}

function sector(cx: number, cy: number, rIn: number, rOut: number, deg0: number, deg1: number): Poly2 {
  return arcBand(cx, cy, rIn, rOut, deg0, deg1, 14);
}

/**
 * Generates crisp, bold, 3D-printable original vector pictograms for ALL 104 DIN/ASR-A1.3 & notice signs.
 * Returned in target (cx, cy, scale) coordinates with clean { add, cut, overlay } layers.
 */
export function buildDinPictogramPolygons(
  id: DinPictogramId,
  cx: number,
  cy: number,
  scale: number
): { add: Poly2[]; cut: Poly2[]; overlay: Poly2[] } {
  const addRaw: Poly2[] = [];
  const cutRaw: Poly2[] = [];
  const overlayRaw: Poly2[] = [];

  const R = (x: number, y: number, w: number, h: number, r = 0.04) => addRaw.push(roundedRect(x, y, w, h, r));
  const C = (x: number, y: number, r: number) => addRaw.push(circle(x, y, r));
  const CC = (x: number, y: number, r: number) => cutRaw.push(circle(x, y, r, 18));
  const CR = (x: number, y: number, w: number, h: number, r = 0.03) => cutRaw.push(roundedRect(x, y, w, h, r, 4));
  const L = (x1: number, y1: number, x2: number, y2: number, w = 0.13) => addRaw.push(capsule(x1, y1, x2, y2, w));
  const OL = (x1: number, y1: number, x2: number, y2: number, w = 0.12) => overlayRaw.push(capsule(x1, y1, x2, y2, w));
  const OC = (x: number, y: number, r: number) => overlayRaw.push(circle(x, y, r, 18));
  const P = (pts: Poly2) => addRaw.push(ensureCCW(pts));

  // Reusable stylized human / hand / flame helpers
  const drawFlame = (fx: number, fy: number, fs: number) => {
    P([
      [fx, fy + 0.82 * fs],
      [fx + 0.24 * fs, fy + 0.42 * fs],
      [fx + 0.48 * fs, fy + 0.18 * fs],
      [fx + 0.54 * fs, fy - 0.24 * fs],
      [fx + 0.34 * fs, fy - 0.66 * fs],
      [fx, fy - 0.76 * fs],
      [fx - 0.38 * fs, fy - 0.64 * fs],
      [fx - 0.54 * fs, fy - 0.20 * fs],
      [fx - 0.42 * fs, fy + 0.22 * fs],
      [fx - 0.18 * fs, fy + 0.46 * fs],
    ]);
    cutRaw.push(
      ensureCCW([
        [fx, fy + 0.12 * fs],
        [fx + 0.20 * fs, fy - 0.20 * fs],
        [fx + 0.14 * fs, fy - 0.52 * fs],
        [fx, fy - 0.56 * fs],
        [fx - 0.14 * fs, fy - 0.52 * fs],
        [fx - 0.20 * fs, fy - 0.20 * fs],
      ])
    );
  };

  const drawWalkingPerson = (px: number, py: number, s = 1.0, tilt = 0) => {
    const t = (x: number, y: number): Pt2 => [px + (x + y * tilt) * s, py + y * s];
    C(px + 0.05 * s, py + 0.58 * s, 0.15 * s);
    L(...t(0.02, 0.42), ...t(-0.04, -0.02), 0.20 * s); // torso
    L(...t(-0.02, 0.30), ...t(0.30, 0.08), 0.12 * s); // front arm
    L(...t(-0.02, 0.30), ...t(-0.30, 0.06), 0.12 * s); // rear arm
    L(...t(-0.02, -0.02), ...t(0.28, -0.58), 0.14 * s); // front leg
    L(...t(-0.02, -0.02), ...t(-0.30, -0.56), 0.14 * s); // rear leg
  };

  const drawHandset = (hx: number, hy: number, s = 1.0) => {
    addRaw.push(arcBand(hx + 0.22 * s, hy - 0.22 * s, 0.44 * s, 0.64 * s, 100, 175, 16));
    addRaw.push(rotRect(hx - 0.22 * s, hy + 0.36 * s, 0.24 * s, 0.30 * s, -22));
    addRaw.push(rotRect(hx + 0.34 * s, hy - 0.22 * s, 0.30 * s, 0.24 * s, -22));
  };

  const drawGear = (gx: number, gy: number, rOuter: number, teeth = 8) => {
    C(gx, gy, rOuter * 0.72);
    for (let i = 0; i < teeth; i++) {
      const a = (i * 360) / teeth;
      const rad = (a * Math.PI) / 180;
      addRaw.push(rotRect(gx + Math.cos(rad) * rOuter * 0.78, gy + Math.sin(rad) * rOuter * 0.78, rOuter * 0.36, rOuter * 0.26, a));
    }
    CC(gx, gy, rOuter * 0.32);
  };

  switch (id) {
    // ======================== WARNZEICHEN (W) ========================
    case "exclamation":
    case "mandatory_general":
      P([[-0.15, 0.72], [0.15, 0.72], [0.09, -0.18], [-0.09, -0.18]]);
      C(0, -0.52, 0.14);
      break;
    case "explosive":
      C(-0.22, -0.14, 0.24);
      for (const [deg, len] of [[15, 0.85], [45, 0.80], [78, 0.76], [120, 0.60], [160, 0.56], [-18, 0.78], [-55, 0.58]] as const) {
        const rad = (deg * Math.PI) / 180;
        L(-0.22 + Math.cos(rad) * 0.20, -0.14 + Math.sin(rad) * 0.20, -0.22 + Math.cos(rad) * len, -0.14 + Math.sin(rad) * len, 0.11);
      }
      C(0.50, 0.44, 0.10);
      C(0.58, -0.02, 0.09);
      break;
    case "radioactive":
      C(0, -0.02, 0.16);
      addRaw.push(sector(0, -0.02, 0.26, 0.72, 0, 60));
      addRaw.push(sector(0, -0.02, 0.26, 0.72, 120, 180));
      addRaw.push(sector(0, -0.02, 0.26, 0.72, 240, 300));
      break;
    case "laser":
      C(-0.18, 0, 0.20);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        L(-0.18 + Math.cos(a) * 0.22, Math.sin(a) * 0.22, -0.18 + Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.11);
      }
      L(-0.18, 0, 0.80, 0, 0.13);
      break;
    case "non_ionizing":
      C(0, 0.36, 0.14);
      P([[-0.06, 0.32], [0.06, 0.32], [0.22, -0.64], [-0.22, -0.64]]);
      addRaw.push(arcBand(0, 0.36, 0.26, 0.38, -42, 42, 12));
      addRaw.push(arcBand(0, 0.36, 0.48, 0.60, -45, 45, 14));
      addRaw.push(arcBand(0, 0.36, 0.26, 0.38, 138, 222, 12));
      addRaw.push(arcBand(0, 0.36, 0.48, 0.60, 135, 225, 14));
      break;
    case "magnetic_field":
      addRaw.push(arcBand(-0.16, 0, 0.22, 0.44, 90, 270, 18));
      R(0.08, 0.33, 0.54, 0.22, 0.04);
      R(0.08, -0.33, 0.54, 0.22, 0.04);
      addRaw.push(arcBand(0.42, 0, 0.18, 0.30, -60, 60, 12));
      addRaw.push(arcBand(0.42, 0, 0.38, 0.50, -68, 68, 14));
      break;
    case "trip_hazard":
      R(0.24, -0.58, 0.72, 0.18, 0.04);
      R(0.42, -0.44, 0.36, 0.24, 0.04);
      drawWalkingPerson(-0.18, 0.04, 0.85, 0.28);
      break;
    case "drop_hazard":
      R(-0.46, -0.42, 0.68, 0.48, 0.04);
      drawWalkingPerson(0.26, 0.02, 0.78, 0.42);
      break;
    case "biohazard":
      for (const deg of [90, 210, 330]) {
        const rad = (deg * Math.PI) / 180;
        const bx = Math.cos(rad) * 0.32;
        const by = Math.sin(rad) * 0.32 - 0.04;
        C(bx, by, 0.34);
        CC(bx * 1.32, by * 1.32, 0.22);
      }
      CC(0, -0.04, 0.16);
      break;
    case "low_temp":
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const ex = Math.cos(a) * 0.70;
        const ey = Math.sin(a) * 0.70;
        L(0, 0, ex, ey, 0.12);
        const mx = Math.cos(a) * 0.44;
        const my = Math.sin(a) * 0.44;
        L(mx, my, mx + Math.cos(a + 0.85) * 0.22, my + Math.sin(a + 0.85) * 0.22, 0.09);
        L(mx, my, mx + Math.cos(a - 0.85) * 0.22, my + Math.sin(a - 0.85) * 0.22, 0.09);
      }
      break;
    case "slippery":
      addRaw.push(rotRect(0.08, -0.56, 1.12, 0.14, 14));
      drawWalkingPerson(-0.08, 0.06, 0.84, -0.35);
      break;
    case "electricity":
      P([[0.05, 0.80], [0.36, 0.80], [0.02, 0.14], [0.34, 0.14], [-0.22, -0.78], [-0.08, -0.06], [-0.36, -0.06]]);
      break;
    case "dog":
    case "no_dogs":
      R(-0.04, -0.08, 0.82, 0.44, 0.14);
      R(-0.34, -0.46, 0.16, 0.44, 0.06);
      R(0.26, -0.46, 0.16, 0.44, 0.06);
      R(0.36, 0.24, 0.44, 0.34, 0.11);
      P([[0.18, 0.34], [0.34, 0.64], [0.46, 0.34]]);
      L(-0.42, 0.04, -0.66, 0.34, 0.12);
      break;
    case "forklift":
      R(-0.24, -0.18, 0.66, 0.40, 0.08);
      R(-0.28, 0.24, 0.46, 0.44, 0.06);
      CR(-0.28, 0.24, 0.30, 0.28, 0.03);
      R(0.18, 0.12, 0.12, 0.96, 0.03);
      R(0.46, -0.28, 0.50, 0.12, 0.03);
      C(-0.40, -0.44, 0.18);
      C(0.02, -0.44, 0.15);
      break;
    case "overhead_load":
      L(0, 0.78, 0, 0.46, 0.11);
      addRaw.push(arcBand(0, 0.36, 0.08, 0.18, 180, 360, 12));
      L(0, 0.28, -0.42, -0.10, 0.09);
      L(0, 0.28, 0.42, -0.10, 0.09);
      R(0, -0.34, 0.92, 0.48, 0.06);
      break;
    case "toxic":
      C(0, 0.22, 0.42);
      R(0, -0.14, 0.44, 0.30, 0.08);
      CC(-0.16, 0.24, 0.11);
      CC(0.16, 0.24, 0.11);
      L(-0.56, -0.58, 0.56, -0.26, 0.12);
      L(-0.56, -0.26, 0.56, -0.58, 0.12);
      break;
    case "hot_surface":
      R(0, -0.52, 1.24, 0.18, 0.06);
      for (const xOff of [-0.36, 0, 0.36]) {
        L(xOff - 0.06, -0.24, xOff + 0.07, 0.12, 0.13);
        L(xOff + 0.07, 0.12, xOff - 0.06, 0.50, 0.13);
        L(xOff - 0.06, 0.50, xOff + 0.06, 0.74, 0.12);
      }
      break;
    case "auto_start":
      drawGear(-0.12, -0.06, 0.46, 8);
      addRaw.push(arcBand(-0.12, -0.06, 0.56, 0.68, -25, 140, 18));
      P([[0.46, 0.28], [0.74, 0.02], [0.36, -0.04]]);
      break;
    case "crushing":
      R(0, 0.60, 1.12, 0.20, 0.05);
      R(0, -0.60, 1.12, 0.20, 0.05);
      L(-0.34, 0.46, -0.34, 0.10, 0.14);
      L(0.34, 0.46, 0.34, 0.10, 0.14);
      P([[-0.52, 0.18], [-0.16, 0.18], [-0.34, -0.08]]);
      P([[0.16, 0.18], [0.52, 0.18], [0.34, -0.08]]);
      R(0, -0.28, 0.72, 0.16, 0.05);
      break;
    case "overhead_obstacle":
      R(0, 0.56, 1.14, 0.20, 0.04);
      C(0, 0.08, 0.22);
      R(0, -0.36, 0.50, 0.46, 0.14);
      L(-0.28, 0.36, -0.14, 0.26, 0.09);
      L(0.28, 0.36, 0.14, 0.26, 0.09);
      break;
    case "fire":
    case "no_flame":
      drawFlame(0, 0, 1.0);
      break;
    case "sharp_element":
      P([[-0.60, 0.54], [0.56, -0.12], [-0.26, -0.28]]);
      R(0.18, -0.46, 0.94, 0.20, 0.06);
      break;
    case "bio_chem":
      C(0, -0.28, 0.40);
      P([[-0.36, -0.10], [0.36, -0.10], [0, 0.70]]);
      CC(-0.10, -0.28, 0.12);
      break;
    case "hand_crush":
      R(0, 0.52, 1.08, 0.20, 0.05);
      R(0, -0.52, 1.08, 0.20, 0.05);
      R(-0.10, 0, 0.68, 0.32, 0.12);
      L(0.18, 0.10, 0.54, 0.10, 0.10);
      L(0.18, -0.04, 0.54, -0.04, 0.10);
      break;
    case "counter_rotating":
      drawGear(-0.34, 0, 0.34, 6);
      drawGear(0.34, 0, 0.34, 6);
      L(0, 0.62, 0, 0.18, 0.12);
      P([[-0.18, 0.28], [0.18, 0.28], [0, 0.04]]);
      break;
    case "battery":
      R(0, -0.08, 1.06, 0.88, 0.10);
      CR(0, -0.08, 0.80, 0.62, 0.05);
      R(-0.28, 0.44, 0.22, 0.16, 0.03);
      R(0.28, 0.44, 0.22, 0.16, 0.03);
      OL(-0.26, -0.08, -0.04, -0.08, 0.10);
      OL(-0.15, -0.19, -0.15, 0.03, 0.10);
      OL(0.08, -0.08, 0.30, -0.08, 0.10);
      break;
    case "optical_radiation":
      C(0, 0, 0.28);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        L(Math.cos(a) * 0.36, Math.sin(a) * 0.36, Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.11);
      }
      break;
    case "oxidizing":
      C(0, -0.26, 0.36);
      CC(0, -0.26, 0.20);
      drawFlame(0, 0.34, 0.56);
      break;
    case "gas_cylinder":
      addRaw.push(rotRect(0, -0.06, 0.42, 1.06, -30));
      addRaw.push(rotRect(0.26, 0.42, 0.18, 0.22, -30));
      break;

    // ======================== VERBOTSZEICHEN (P) ========================
    case "no_general":
      // Pure red circle + diagonal bar (no interior pictogram needed)
      break;
    case "no_smoking":
      R(-0.08, -0.18, 1.16, 0.22, 0.04);
      R(0.62, -0.18, 0.14, 0.22, 0.03);
      L(0.58, 0.08, 0.42, 0.42, 0.10);
      L(0.42, 0.42, 0.56, 0.68, 0.10);
      break;
    case "no_pedestrians":
    case "pedestrian_path":
      drawWalkingPerson(0, 0.02, 1.05, 0);
      break;
    case "no_drinking_water":
      // Classic tap on top-left + droplet + glass tumbler below (clearly legible around 45° slash)
      R(-0.34, 0.58, 0.38, 0.11, 0.04); // tap wheel handle
      R(-0.34, 0.48, 0.12, 0.16, 0.03); // tap stem
      R(-0.32, 0.34, 0.72, 0.16, 0.05); // horizontal pipe
      R(0.02, 0.20, 0.16, 0.24, 0.04); // downward spout
      C(0.02, -0.02, 0.08); // falling droplet
      P([[-0.46, -0.14], [0.16, -0.14], [0.06, -0.64], [-0.36, -0.64]]); // drinking glass
      cutRaw.push(ensureCCW([[-0.35, -0.22], [0.05, -0.22], [-0.02, -0.54], [-0.28, -0.54]])); // hollow glass interior
      break;
    case "no_entry":
      // Own simplified figure (no copy of the DIN drawing): standing person holding one hand up in a stop gesture
      C(-0.06, 0.58, 0.15); // head
      L(-0.08, 0.38, -0.10, -0.10, 0.26); // torso
      L(-0.12, -0.10, -0.24, -0.70, 0.15); // rear leg
      L(-0.06, -0.10, 0.06, -0.70, 0.15); // front leg
      L(-0.16, 0.30, -0.30, -0.08, 0.11); // hanging arm
      L(0.00, 0.30, 0.34, 0.30, 0.11); // stretched arm
      L(0.34, 0.30, 0.38, 0.58, 0.11); // forearm up
      R(0.40, 0.66, 0.15, 0.17, 0.05); // open palm
      break;
    case "no_pacemaker":
      // Solid heart with bold cutout ECG pulse + pacemaker signal arcs on right
      C(-0.34, 0.22, 0.28);
      C(0.10, 0.22, 0.28);
      P([[-0.58, 0.10], [0.34, 0.10], [-0.12, -0.54]]);
      cutRaw.push(capsule(-0.52, 0.06, -0.28, 0.06, 0.10, 4));
      cutRaw.push(capsule(-0.28, 0.06, -0.16, 0.28, 0.10, 4));
      cutRaw.push(capsule(-0.16, 0.28, -0.02, -0.18, 0.10, 4));
      cutRaw.push(capsule(-0.02, -0.18, 0.08, 0.06, 0.10, 4));
      cutRaw.push(capsule(0.08, 0.06, 0.28, 0.06, 0.10, 4));
      addRaw.push(arcBand(0.24, 0.06, 0.22, 0.34, -48, 48, 12));
      addRaw.push(arcBand(0.24, 0.06, 0.44, 0.56, -45, 45, 14));
      break;
    case "no_metal":
      // Wristwatch silhouette
      R(0, 0, 0.34, 1.18, 0.08);
      C(0, 0, 0.36);
      CC(0, 0, 0.22);
      OL(0, 0, 0, 0.16, 0.07);
      OL(0, 0, 0.12, 0, 0.07);
      break;
    case "no_climbing":
      L(-0.26, -0.66, -0.26, 0.66, 0.12);
      L(0.26, -0.66, 0.26, 0.66, 0.12);
      for (const ry of [-0.42, -0.14, 0.14, 0.42]) L(-0.26, ry, 0.26, ry, 0.10);
      break;
    case "no_touch":
      R(0.08, -0.52, 1.10, 0.16, 0.05);
      R(0, 0.14, 0.56, 0.52, 0.14);
      R(-0.18, -0.18, 0.14, 0.54, 0.06);
      break;
    case "no_water_extinguish":
      drawFlame(-0.22, -0.10, 0.66);
      C(0.32, 0.28, 0.16);
      P([[0.18, 0.32], [0.46, 0.32], [0.32, 0.68]]);
      C(0.46, -0.18, 0.12);
      break;
    case "no_heavy_load":
      P([[-0.42, -0.46], [0.42, -0.46], [0.28, 0.24], [-0.28, 0.24]]);
      addRaw.push(arcBand(0, 0.28, 0.12, 0.24, 0, 180, 14));
      break;
    case "no_phone":
      R(0, 0, 0.64, 1.18, 0.12);
      CR(0, 0.06, 0.48, 0.80, 0.04);
      OC(0, -0.44, 0.06);
      break;
    case "no_reach_in":
      drawGear(0.36, 0, 0.38, 7);
      R(-0.34, 0, 0.52, 0.30, 0.10);
      L(-0.10, 0.08, 0.12, 0.08, 0.10);
      L(-0.10, -0.06, 0.12, -0.06, 0.10);
      break;
    case "no_spray":
      R(-0.38, 0.22, 0.48, 0.24, 0.06);
      for (const dy of [-0.24, 0, 0.24]) L(-0.04, 0.22, 0.58, 0.22 + dy, 0.09);
      break;
    case "no_sitting":
      R(0.18, -0.34, 0.58, 0.52, 0.06);
      C(-0.14, 0.46, 0.14);
      L(-0.14, 0.30, -0.14, -0.04, 0.16);
      L(-0.14, -0.04, 0.20, -0.04, 0.14);
      L(-0.14, -0.04, -0.32, -0.54, 0.14);
      break;
    case "no_stepping":
      // Shoe / footprint sole + heel
      R(0.06, 0.14, 0.46, 0.72, 0.22);
      R(-0.02, -0.46, 0.36, 0.32, 0.14);
      break;
    case "no_elevator_fire":
      R(-0.14, 0, 0.82, 0.96, 0.08);
      CR(-0.14, 0, 0.62, 0.76, 0.04);
      OC(-0.14, 0.16, 0.12);
      overlayRaw.push(roundedRect(-0.14, -0.14, 0.28, 0.32, 0.08));
      P([[0.48, 0.36], [0.64, 0.12], [0.32, 0.12]]);
      P([[0.48, -0.36], [0.64, -0.12], [0.32, -0.12]]);
      break;
    case "no_food":
      P([[-0.48, 0.26], [0.06, 0.26], [-0.04, -0.56], [-0.38, -0.56]]);
      L(-0.20, 0.26, -0.04, 0.66, 0.09);
      R(0.38, 0.12, 0.48, 0.22, 0.10);
      R(0.38, -0.12, 0.52, 0.12, 0.05);
      R(0.38, -0.36, 0.48, 0.20, 0.08);
      break;
    case "no_storage":
      R(-0.26, -0.26, 0.46, 0.42, 0.05);
      R(0.26, -0.26, 0.46, 0.42, 0.05);
      R(0, 0.24, 0.48, 0.42, 0.05);
      break;
    case "no_photo":
      R(0, -0.06, 1.12, 0.74, 0.12);
      R(-0.18, 0.38, 0.40, 0.20, 0.06);
      CC(0, -0.06, 0.25);
      OC(0, -0.06, 0.12);
      break;
    case "no_switching":
      R(0, 0, 0.58, 0.88, 0.08);
      CR(0, 0, 0.38, 0.64, 0.04);
      overlayRaw.push(roundedRect(0, 0.12, 0.26, 0.32, 0.04));
      break;
    case "no_bicycles":
      C(-0.42, -0.26, 0.28);
      CC(-0.42, -0.26, 0.16);
      C(0.42, -0.26, 0.28);
      CC(0.42, -0.26, 0.16);
      OL(-0.42, -0.26, -0.06, 0.20, 0.09);
      OL(-0.06, 0.20, 0.36, 0.20, 0.09);
      OL(0.42, -0.26, 0.24, 0.36, 0.09);
      OL(-0.42, -0.26, 0.02, -0.26, 0.09);
      OL(0.02, -0.26, 0.32, 0.16, 0.09);
      break;

    // ======================== GEBOTSZEICHEN (M) ========================
    case "read_manual":
      P([[-0.74, 0.44], [-0.06, 0.28], [-0.06, -0.50], [-0.74, -0.34]]);
      P([[0.06, 0.28], [0.74, 0.44], [0.74, -0.34], [0.06, -0.50]]);
      R(0, -0.14, 0.12, 0.74, 0.04);
      break;
    case "ear_protection":
      addRaw.push(arcBand(0, 0.05, 0.52, 0.68, 0, 180, 20));
      R(-0.58, -0.16, 0.28, 0.56, 0.12);
      R(0.58, -0.16, 0.28, 0.56, 0.12);
      break;
    case "goggles":
      R(-0.36, 0, 0.56, 0.46, 0.16);
      R(0.36, 0, 0.56, 0.46, 0.16);
      R(0, 0.08, 0.26, 0.16, 0.05);
      CR(-0.36, 0, 0.36, 0.26, 0.09);
      CR(0.36, 0, 0.36, 0.26, 0.09);
      break;
    case "earth_connect":
      L(0, 0.68, 0, -0.02, 0.14);
      R(0, -0.06, 1.06, 0.14, 0.04);
      R(0, -0.30, 0.70, 0.14, 0.04);
      R(0, -0.54, 0.36, 0.14, 0.04);
      break;
    case "unplug":
      R(0, -0.02, 0.66, 0.56, 0.16);
      R(-0.18, 0.44, 0.14, 0.44, 0.05);
      R(0.18, 0.44, 0.14, 0.44, 0.05);
      R(0, -0.54, 0.18, 0.56, 0.06);
      break;
    case "safety_boots":
      R(-0.22, 0.10, 0.46, 0.88, 0.10);
      R(0.14, -0.28, 0.94, 0.34, 0.15);
      R(-0.04, -0.50, 1.12, 0.12, 0.04);
      break;
    case "gloves":
      R(0, -0.26, 0.68, 0.74, 0.14);
      for (const fx of [-0.24, -0.08, 0.08, 0.24]) R(fx, 0.34, 0.13, 0.58, 0.06);
      addRaw.push(rotRect(-0.42, -0.04, 0.16, 0.46, 36));
      break;
    case "protective_clothing":
      R(0, 0.06, 0.62, 0.78, 0.10);
      addRaw.push(rotRect(-0.44, 0.16, 0.24, 0.62, -26));
      addRaw.push(rotRect(0.44, 0.16, 0.24, 0.62, 26));
      R(-0.18, -0.44, 0.26, 0.46, 0.06);
      R(0.18, -0.44, 0.26, 0.46, 0.06);
      break;
    case "wash_hands":
      P([[0, 0.76], [0.24, 0.24], [0, 0.08], [-0.24, 0.24]]);
      C(0, 0.24, 0.24);
      R(0, -0.38, 1.08, 0.24, 0.10);
      break;
    case "use_handrail":
      L(-0.60, -0.54, 0.60, 0.34, 0.14);
      L(-0.60, -0.14, 0.60, 0.64, 0.12);
      R(0.24, -0.46, 0.64, 0.18, 0.04);
      break;
    case "face_shield":
      addRaw.push(arcBand(0, 0.18, 0, 0.56, 0, 180, 20));
      R(0, -0.14, 0.96, 0.76, 0.24);
      CR(0, -0.14, 0.74, 0.52, 0.16);
      break;
    case "helmet":
      addRaw.push(arcBand(0, -0.14, 0.0, 0.66, 0, 180, 24));
      R(0, -0.22, 1.48, 0.20, 0.09);
      R(0, 0.34, 0.20, 0.44, 0.06);
      break;
    case "high_vis":
      R(0, 0, 0.86, 1.04, 0.12);
      P([[-0.22, 0.54], [0.22, 0.54], [0, 0.12]]);
      cutRaw.push(ensureCCW([[-0.22, 0.58], [0.22, 0.58], [0, 0.10]]));
      CR(0, -0.06, 0.90, 0.14, 0.02);
      CR(0, -0.32, 0.90, 0.14, 0.02);
      break;
    case "mask":
      R(0, -0.06, 0.88, 0.62, 0.24);
      L(-0.40, 0.14, -0.78, 0.24, 0.10);
      L(-0.40, -0.24, -0.78, -0.34, 0.10);
      L(0.40, 0.14, 0.78, 0.24, 0.10);
      L(0.40, -0.24, 0.78, -0.34, 0.10);
      CR(0, -0.06, 0.46, 0.10, 0.04);
      break;
    case "harness":
      C(0, 0.52, 0.18);
      L(-0.34, 0.24, 0.34, -0.36, 0.16);
      L(0.34, 0.24, -0.34, -0.36, 0.16);
      R(0, -0.32, 0.78, 0.16, 0.06);
      break;
    case "disconnect_lock":
    case "keep_locked":
      R(0, -0.22, 0.84, 0.68, 0.10);
      addRaw.push(arcBand(0, 0.12, 0.22, 0.36, 0, 180, 18));
      CC(0, -0.16, 0.10);
      CR(0, -0.32, 0.10, 0.22, 0.03);
      break;
    case "trash_bin":
      P([[-0.42, 0.30], [0.42, 0.30], [0.30, -0.58], [-0.30, -0.58]]);
      R(0, 0.44, 0.98, 0.14, 0.05);
      R(0, 0.58, 0.34, 0.12, 0.05);
      CR(-0.16, -0.14, 0.10, 0.56, 0.03);
      CR(0.16, -0.14, 0.10, 0.56, 0.03);
      break;

    // ======================== RETTUNGS- & BRANDSCHUTZ (E/F) ========================
    case "exit_arrow":
      R(-0.18, 0, 0.88, 0.32, 0.04);
      P([[0.06, 0.58], [0.76, 0], [0.06, -0.58], [0.06, -0.22], [0.34, 0], [0.06, 0.22]]);
      break;
    case "exit_arrow_left":
      R(0.18, 0, 0.88, 0.32, 0.04);
      P([[-0.06, 0.58], [-0.76, 0], [-0.06, -0.58], [-0.06, -0.22], [-0.34, 0], [-0.06, 0.22]]);
      break;
    case "arrow_up":
      R(0, -0.18, 0.32, 0.88, 0.04);
      P([[-0.58, 0.06], [0, 0.76], [0.58, 0.06], [0.22, 0.06], [0, 0.34], [-0.22, 0.06]]);
      break;
    case "arrow_down":
      R(0, 0.18, 0.32, 0.88, 0.04);
      P([[-0.58, -0.06], [0, -0.76], [0.58, -0.06], [0.22, -0.06], [0, -0.34], [-0.22, -0.06]]);
      break;
    case "first_aid":
    case "doctor":
      R(0, 0, 1.24, 0.42, 0.05);
      R(0, 0, 0.42, 1.24, 0.05);
      break;
    case "emergency_phone":
      drawHandset(-0.08, -0.08, 0.92);
      R(0.38, 0.36, 0.44, 0.16, 0.03);
      R(0.38, 0.36, 0.16, 0.44, 0.03);
      break;
    case "assembly_point":
      C(0, 0, 0.24);
      for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]] as const) {
        L(sx * 0.72, sy * 0.72, sx * 0.34, sy * 0.34, 0.14);
      }
      break;
    case "break_glass":
      R(0.18, 0, 0.72, 0.96, 0.06);
      CR(0.18, 0, 0.52, 0.76, 0.03);
      L(-0.56, -0.44, -0.06, 0.16, 0.13);
      addRaw.push(rotRect(-0.06, 0.20, 0.42, 0.18, -40));
      break;
    case "aed_heart":
      C(-0.28, 0.22, 0.36);
      C(0.28, 0.22, 0.36);
      P([[-0.60, 0.08], [0.60, 0.08], [0, -0.68]]);
      cutRaw.push(ensureCCW([[0.04, 0.34], [0.22, 0.34], [0.02, 0.02], [0.20, 0.02], [-0.14, -0.42], [-0.04, -0.06], [-0.22, -0.06]]));
      break;
    case "eyewash": {
      // Crisp hollow almond eye outline + centered overlay pupil + 3 rinse jets below
      const eyeOuter: Poly2 = [];
      const eyeInner: Poly2 = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const pinch = Math.pow(Math.abs(s), 0.85) * Math.sign(s);
        eyeOuter.push([c * 0.64, 0.28 + pinch * 0.34]);
        eyeInner.push([c * 0.44, 0.28 + pinch * 0.20]);
      }
      addRaw.push(ensureCCW(eyeOuter));
      cutRaw.push(ensureCCW(eyeInner));
      OC(0, 0.28, 0.13);
      L(-0.26, -0.14, -0.44, -0.58, 0.10);
      L(0, -0.16, 0, -0.60, 0.10);
      L(0.26, -0.14, 0.44, -0.58, 0.10);
      break;
    }
    case "safety_shower":
      L(-0.54, 0.54, 0.04, 0.54, 0.13);
      P([[-0.18, 0.30], [0.26, 0.30], [0.04, 0.56]]);
      for (const sx of [-0.22, 0.04, 0.30]) L(sx, 0.14, sx, -0.46, 0.10);
      break;
    case "fire_extinguisher":
      R(0, -0.18, 0.56, 0.96, 0.20);
      R(0, 0.44, 0.22, 0.30, 0.06);
      L(0.02, 0.52, 0.48, 0.64, 0.12);
      L(-0.08, 0.48, -0.54, 0.24, 0.12);
      L(-0.54, 0.24, -0.54, -0.36, 0.12);
      break;
    case "fire_hose":
      C(-0.10, 0.04, 0.56);
      CC(-0.10, 0.04, 0.34);
      OC(-0.10, 0.04, 0.14);
      R(0.46, -0.14, 0.14, 0.68, 0.05);
      P([[0.36, -0.46], [0.56, -0.46], [0.64, -0.68], [0.28, -0.68]]);
      break;
    case "fire_ladder":
      L(-0.40, -0.66, -0.40, 0.66, 0.12);
      L(0.06, -0.66, 0.06, 0.66, 0.12);
      for (const ry of [-0.42, -0.14, 0.14, 0.42]) L(-0.40, ry, 0.06, ry, 0.10);
      drawFlame(0.42, -0.18, 0.46);
      break;
    case "fire_equipment":
      L(-0.48, -0.56, 0.44, 0.44, 0.14);
      P([[0.10, 0.54], [0.58, 0.34], [0.42, 0.06], [0.16, 0.26]]);
      break;
    case "fire_alarm":
      R(0, 0, 1.06, 1.06, 0.12);
      CR(0, 0, 0.78, 0.78, 0.06);
      OC(0, 0, 0.24);
      break;
    case "fire_phone":
      drawHandset(-0.12, -0.06, 0.88);
      drawFlame(0.42, 0.28, 0.42);
      break;
    case "fire_door":
      R(-0.16, 0, 0.74, 1.12, 0.06);
      CR(-0.16, 0, 0.54, 0.92, 0.03);
      OC(0.04, -0.02, 0.07);
      drawFlame(0.44, -0.22, 0.42);
      break;
    case "emergency_stop":
      R(0, -0.44, 0.96, 0.28, 0.06);
      R(0, -0.10, 0.30, 0.46, 0.05);
      R(0, 0.30, 1.04, 0.38, 0.18);
      break;

    // ======================== HINWEISSCHILDER & ALLTAG ========================
    case "camera":
      addRaw.push(rotRect(-0.10, 0.14, 0.96, 0.44, -18));
      addRaw.push(rotRect(0.42, -0.03, 0.24, 0.28, -18));
      L(-0.46, -0.05, -0.46, -0.58, 0.14);
      L(-0.46, -0.58, 0.05, -0.58, 0.14);
      break;
    case "printer_3d":
      R(0, -0.58, 1.28, 0.16, 0.05);
      R(-0.56, 0.04, 0.16, 1.22, 0.05);
      R(0.56, 0.04, 0.16, 1.22, 0.05);
      R(0, 0.58, 1.28, 0.16, 0.05);
      R(0, 0.22, 1.12, 0.12, 0.04);
      R(0, 0.16, 0.32, 0.28, 0.05);
      P([[-0.10, 0.02], [0.10, 0.02], [0, -0.14]]);
      R(0, -0.34, 0.38, 0.32, 0.04);
      break;
    case "moon":
      C(-0.08, 0, 0.66);
      CC(0.28, 0.16, 0.56);
      break;
    case "no_ads":
      R(0, 0, 1.24, 0.84, 0.08);
      CR(0, 0, 0.98, 0.58, 0.04);
      OL(-0.56, 0.34, 0, -0.04, 0.11);
      OL(0.56, 0.34, 0, -0.04, 0.11);
      OL(-0.62, -0.48, 0.62, 0.48, 0.14);
      break;
    case "wifi":
      C(0, -0.48, 0.15);
      addRaw.push(arcBand(0, -0.48, 0.32, 0.46, 40, 140, 16));
      addRaw.push(arcBand(0, -0.48, 0.62, 0.76, 38, 142, 18));
      addRaw.push(arcBand(0, -0.48, 0.92, 1.06, 36, 144, 20));
      break;
    case "bell":
      addRaw.push(arcBand(0, 0.06, 0, 0.48, 0, 180, 20));
      R(0, -0.18, 0.96, 0.46, 0.08);
      R(0, -0.40, 1.18, 0.18, 0.08);
      C(0, -0.58, 0.16);
      break;
    case "package":
      R(0, -0.06, 1.12, 0.96, 0.10);
      CR(0, 0.16, 0.28, 0.46, 0.04);
      R(0, 0.20, 1.16, 0.14, 0.04);
      break;
    case "parking":
      R(-0.26, 0, 0.24, 1.22, 0.05);
      R(0.08, 0.28, 0.66, 0.66, 0.26);
      CR(0.06, 0.28, 0.32, 0.30, 0.11);
      break;
    case "wc_unisex":
      // Male & female restroom silhouettes separated by vertical line
      R(0, 0, 0.09, 1.14, 0.03);
      C(-0.38, 0.44, 0.14);
      R(-0.38, 0.04, 0.30, 0.46, 0.08);
      R(-0.46, -0.36, 0.12, 0.42, 0.04);
      R(-0.30, -0.36, 0.12, 0.42, 0.04);
      C(0.38, 0.44, 0.14);
      P([[0.26, 0.26], [0.50, 0.26], [0.62, -0.28], [0.14, -0.28]]);
      R(0.32, -0.44, 0.10, 0.30, 0.04);
      R(0.44, -0.44, 0.10, 0.30, 0.04);
      break;
    case "recycling":
      for (const deg of [90, 210, 330]) {
        addRaw.push(arcBand(0, 0, 0.38, 0.56, deg - 36, deg + 28, 12));
        // Tangential arrowhead pointing counter-clockwise at leading tip of each arc
        const tipRad = ((deg + 42) * Math.PI) / 180;
        const baseRad = ((deg + 18) * Math.PI) / 180;
        const rMid = 0.47;
        P([
          [Math.cos(tipRad) * rMid, Math.sin(tipRad) * rMid],
          [Math.cos(baseRad) * (rMid + 0.20), Math.sin(baseRad) * (rMid + 0.20)],
          [Math.cos(baseRad) * (rMid - 0.20), Math.sin(baseRad) * (rMid - 0.20)],
        ]);
      }
      break;
    case "info_i":
    default:
      C(0, 0.50, 0.15);
      R(0, -0.12, 0.24, 0.78, 0.07);
      R(0, -0.50, 0.52, 0.16, 0.06);
      break;
  }

  const transform = (poly: Poly2): Poly2 => poly.map(([x, y]) => [cx + x * scale, cy + y * scale]);

  return {
    add: addRaw.map((p) => ensureCCW(transform(p))),
    cut: cutRaw.map((p) => ensureCCW(transform(p))),
    overlay: overlayRaw.map((p) => ensureCCW(transform(p))),
  };
}

/** Finds a pictogram by id or code. Codes used before the correction still work unless another sign owns them now. */
export function findDinPictogram(idOrCode: string): DinPictogramSpec | undefined {
  const key = idOrCode.trim().toLowerCase();
  return (
    DIN_PICTOGRAM_SPECS.find((s) => s.id.toLowerCase() === key || (s.code !== "" && s.code.toLowerCase() === key)) ??
    DIN_PICTOGRAM_SPECS.find((s) => s.legacyCodes?.some((code) => code.toLowerCase() === key))
  );
}
