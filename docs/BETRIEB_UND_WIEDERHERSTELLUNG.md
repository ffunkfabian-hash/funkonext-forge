# Betrieb, Datenlandkarte & Wiederherstellung — Funkonext Forge

## 1. Umgebungen (Entwicklung, Test, Produktion)
- **Entwicklung:** `FORGE_DB_PATH=./data/funkonext-forge.sqlite`, `FORGE_STORAGE_DIR=./data/private-store`, `DevCapturedMailTransport` (Mails landen nachvollziehbar in `email_outbox`, ohne Falschbehauptung eines produktiven Versands).
- **Test:** In-Memory SQLite + `MemoryPrivateObjectStore` + `Vitest` + Headless Chrome E2E.
- **Produktion (vor Live-Schaltung bereitzustellen):**
  - Relationale Datenbank (SQLite auf persistentem Volume mit regelmäßigen Snapshots oder Postgres-Adapter).
  - Privater Objektspeicher (S3/R2 ohne öffentlichen Bucket-Zugriff).
  - Produktiver Transaktionsmail-Anbieter (SMTP/Resend/Brevo) — fehlt er, meldet `UnavailableMailTransport` wahrheitsgemäß `status: "failed"`.
  - Einmaliges `FORGE_ADMIN_BOOTSTRAP_TOKEN` ausschließlich für den ersten Admin-Account (danach entfernen).

## 2. Backup, Restore & Rollback
- **Datenbank-Backup:** `db.backupTo(targetPath)` führt `PRAGMA wal_checkpoint(TRUNCATE)` aus und erzeugt eine konsistente Sicherung.
- **Restore:** `ForgeDatabase.restoreFrom(backupPath, targetPath)` stellt die Datenbank wieder her; Kontozustände (`deletion_pending`, `suspended`), Rollenentzüge und widerrufene Freigaben bleiben erhalten (verifiziert in Test `F44`).
- **Schema-Migrationen:** Geordnet und idempotent über `_migrations` (`001`–`011`). Bei Anwendungs-Rollback bleiben neuere Revisionen über `schemaVersion` geschützt (`CORE.IMPORT_SCHEMA_INVALID` / Schreibschutz statt stiller Datenvernichtung).
- **Cloud-Sicherung (Supabase):** Nach Änderungen wird spätestens nach 15 Sekunden der aktuelle Stand als `db/funkonext-forge.sqlite` gesichert, dazu je Tag eine Kopie unter `db-history/JJJJ-MM-TT.sqlite` (die letzten 7 Tage). Ist die aktuelle Datei beim Start beschädigt, nimmt der Server die neueste lesbare Tagessicherung.
- **Startabbruch statt Datenverlust:** Antwortet der Speicher mit einem Fehler oder liegen dort Dateien, aber keine lesbare Datenbank, startet der Server nicht (`CORE.CLOUD_DB_MISSING`). Ein leerer Start würde die Sicherung sonst überschreiben. Nur wer wirklich neu anfangen will, setzt einmalig `FORGE_ALLOW_FRESH_DB=1` und entfernt die Variable danach wieder.

## 3. Tatsächliche Datenlandkarte
| Kategorie | Tabellen / Speicher | Sichtbarkeit | Lösch- / Aufbewahrungsregel |
|---|---|---|---|
| Konto & Sitzungen | `users`, `sessions`, `auth_tokens` | Eigentümer / zweckgebunden Admin | `deletion_pending` sperrt die Nutzung sofort. 30 Tage nach dem Antrag löscht der Server Konto, Projekte, Dateien, Beiträge und Kommentare endgültig (Prüfung beim Start und alle 6 Stunden); Tagessicherungen älter als 7 Tage entfernt derselbe Wartungslauf (ruht der Server, beim nächsten Start). Eine Sperre durch das Team hält einen laufenden Löschantrag nicht auf. Moderationsentscheidungen bleiben ohne Personenbezug (`deleted-user`). Der letzte Admin wird nie gelöscht |
| Private Projekte & Assets | `projects`, `project_revisions`, `assets`, privater Objektspeicher | Nur Eigentümer (+ explizite widerrufbare Freigabe) | Nie in öffentlichen Caches (`Cache-Control: private, no-store`), nie in öffentlichen Kollektionen. Erzeugte Druckdateien löscht der Wartungslauf 7 Tage nach dem Export, der Auftrag bleibt sichtbar. Dateien in der Cloud, auf die kein Eintrag mehr verweist, entfernt er nach 8 Tagen; Dateien, die älter sind als die Datenbank selbst, lässt er liegen |
| Private Messprofile & Druckjournal | `reference_objects`, `reference_object_revisions`, `fit_tests`, `print_journal` | Nur Eigentümer | Bei Community-Einreichung entsteht ein bereinigter Mess-Snapshot ohne private Fotos/Notizen/Original-IDs |
| Community & Moderation | `community_submissions`, `community_posts`, `moderation_cases`, `moderation_decisions`, `community_restrictions`, `moderation_appeals` | Verifizierte Mitglieder / Moderation | Getrennte interne Notizen vs. Autor-/Melder-Nachrichten |
| Öffentlicher Katalog | `public_catalog_entries`, `faq_entries` | Gäste (projiziert) | Nur durch gesonderte Admin-Veröffentlichung; keine Parameter/Meshes |
| Audit & Betrieb | `audit_logs`, `domain_events`, `email_outbox` | Zweckgebunden Moderation / Admin | Keine privaten Projektinhalte oder Passwörter in Logs |

## 4. Laufende Kostentreiber (Betreiberhinweis)
Kostenlosigkeit für Mitglieder bedeutet nicht kostenfreie Infrastruktur: Bei produktivem Betrieb entstehen je nach Wachstum Kosten für Hosting/Compute (API + Geometrie-Worker), Datenbank, privaten Objektspeicher (Assets/Exporte mit 7-Tage-Ablauf) sowie Transaktionsmail-Kontingente.

## 5. Geschwindigkeit: Rechen-Threads und Vorschaubilder
- **Rechen-Threads:** Modelle und Vorschaubilder entstehen in eigenen Threads, der Server antwortet währenddessen weiter. `FORGE_COMPUTE_THREADS` legt die Anzahl fest (Vorgabe 1, auf Render 0). Je Thread etwa 100 MB RAM einplanen; mehr Threads als Prozessorkerne bringen nichts. Stürzt ein Thread ab oder rechnet er länger als drei Minuten, geht nur diese eine Berechnung verloren. Startet kein Thread, rechnet der Server selbst und versucht es nach einer Minute erneut.
- **Öffentliche Instanzen brauchen mindestens einen Rechen-Thread** (`FORGE_COMPUTE_THREADS` ≥ 1). Ohne Thread rechnet der Server Vorschauen und Druckpakete im Hauptprozess, und alle anderen Anfragen warten so lange. Am stärksten fällt das bei den öffentlichen, nicht angemeldeten Werkzeugen auf: Ein großer Schrankplan braucht bis zu 150.000 Dreiecke, ein Druckpaket packt bis zu 200 Teile. Die Grenzen pro IP (60 Vorschauen und 6 Pakete je Minute, höchstens 2 Pakete gleichzeitig) halten die Last klein, ersetzen den Thread aber nicht. Die Vorgabe 0 auf Render taugt nur zum Ausprobieren.
- **Fertige Modelle** bleiben bis 24 MB im Arbeitsspeicher. Modelle mit privaten Logos oder Messobjekten werden nie gemerkt.
- **Vorschaubilder des Katalogs** liegen im Ordner `thumbnails` neben der Datenbank (`FORGE_THUMBNAIL_DIR`, vollständig etwa 200 MB). Er ist nur ein Zwischenspeicher: nicht sichern, darf jederzeit geleert werden. Beim Start verschwinden Bilder geänderter oder zurückgezogener Modelle. Bilder aus der Mitglieder-Community werden dort nie abgelegt.
- **Vorabzeichnen:** Mit `NODE_ENV=production` zeichnet der Server fehlende Bilder nach dem Start im Hintergrund, mit halber Last und immer hinter den Anfragen von Besuchern. `FORGE_PRERENDER_THUMBNAILS=0` schaltet das ab. Es braucht mindestens einen Rechen-Thread.
- **Render (kostenlos):** Vorgabe ist dort beides aus, weil ein Zehntel Prozessorkern und 512 MB dafür nicht reichen. Der Bilderordner geht dort bei jedem Einschlafen verloren.
