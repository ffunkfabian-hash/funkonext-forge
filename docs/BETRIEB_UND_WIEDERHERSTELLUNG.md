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
- **Schema-Migrationen:** Geordnet und idempotent über `_migrations` (`001`–`004`). Bei Anwendungs-Rollback bleiben neuere Revisionen über `schemaVersion` geschützt (`CORE.IMPORT_SCHEMA_INVALID` / Schreibschutz statt stiller Datenvernichtung).

## 3. Tatsächliche Datenlandkarte
| Kategorie | Tabellen / Speicher | Sichtbarkeit | Lösch- / Aufbewahrungsregel |
|---|---|---|---|
| Konto & Sitzungen | `users`, `sessions`, `auth_tokens` | Eigentümer / zweckgebunden Admin | Bei Kontolöschung Widerruf aller Sitzungen; `deletion_pending` sperrt Zugriff sofort |
| Private Projekte & Assets | `projects`, `project_revisions`, `assets`, privater Objektspeicher | Nur Eigentümer (+ explizite widerrufbare Freigabe) | Nie in öffentlichen Caches (`Cache-Control: private, no-store`), nie in öffentlichen Kollektionen |
| Private Messprofile & Druckjournal | `reference_objects`, `reference_object_revisions`, `fit_tests`, `print_journal` | Nur Eigentümer | Bei Community-Einreichung entsteht ein bereinigter Mess-Snapshot ohne private Fotos/Notizen/Original-IDs |
| Community & Moderation | `community_submissions`, `community_posts`, `moderation_cases`, `moderation_decisions`, `community_restrictions`, `moderation_appeals` | Verifizierte Mitglieder / Moderation | Getrennte interne Notizen vs. Autor-/Melder-Nachrichten |
| Öffentlicher Katalog | `public_catalog_entries`, `faq_entries` | Gäste (projiziert) | Nur durch gesonderte Admin-Veröffentlichung; keine Parameter/Meshes |
| Audit & Betrieb | `audit_logs`, `domain_events`, `email_outbox` | Zweckgebunden Moderation / Admin | Keine privaten Projektinhalte oder Passwörter in Logs |

## 4. Laufende Kostentreiber (Betreiberhinweis)
Kostenlosigkeit für Mitglieder bedeutet nicht kostenfreie Infrastruktur: Bei produktivem Betrieb entstehen je nach Wachstum Kosten für Hosting/Compute (API + Geometrie-Worker), Datenbank, privaten Objektspeicher (Assets/Exporte mit 7-Tage-Ablauf) sowie Transaktionsmail-Kontingente.
