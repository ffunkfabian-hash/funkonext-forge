# Funkonext Forge — 100 % kostenfrei online stellen & per GitHub automatisch updaten

Mit dieser Einrichtung betreibst du die **komplette** neue Plattform (**Web-App + API + 3D-Engine + Datenbank + Dateispeicher + echte Bestätigungs-E-Mails + GitHub Auto-Updates**) für **0 € / Monat**.

### Dein 0-€-Stack im Überblick
| Aufgabe | Dienst (Free-Tarif) | Warum dieser Dienst? |
|---|---|---|
| **Code & Auto-Prüfung** | **GitHub + GitHub Actions** (0 €) | Speichert Code; prüft bei jedem Push alle Tests (`.github/workflows/ci.yml`). |
| **Dauerhafte Daten & Uploads** | **Supabase Free** (0 €, 1 GB privater Storage) | Dein Supabase-Konto existiert schon! Speichert DB-Snapshots + private SVGs/Exporte dauerhaft im privaten Bucket `forge-private`. |
| **Web-App & 3D-API-Server** | **Render Free (Frankfurt/EU)** (0 €) | Baut deine `Dockerfile` automatisch bei jedem `git push` auf `main` + kostenloses HTTPS. *(Hinweis: schläft nach 15 Min. Inaktivität kurz ein und wacht beim nächsten Besuch in ~20–30 Sek. mit allen Daten aus Supabase wieder auf.)* |
| **Echte E-Mails (Registrierung)** | **Brevo Free** (0 €, 300 Mails/Tag, deutsche GmbH/EU) *oder* **Resend Free** | Sendet echte Bestätigungs- & Passwort-Reset-Links. |
| **Eigene Domain (optional)** | **Cloudflare DNS** (0 €) | Optional für eigene Domain (`forge.deine-domain.de`) per CNAME auf Render. |

---

## Schritt 1: Deine Betreiberdaten eintragen (2 Minuten)

1. Öffne `apps/web/src/legal-config.ts`.
2. Ersetze die 4 `[BITTE AUSFÜLLEN]`-Zeilen (`operatorName`, `streetAddress`, `postalCodeCity`, `contactEmail`).
3. `hostingProvider` und `mailProvider` sind bereits passend für Render + Supabase + Brevo + Cloudflare ausgefüllt (lösche, was du nicht nutzt, und lass „AVV“ nur stehen, wenn du den Vertrag wirklich abgeschlossen hast). Resend, Cloudinary und die Google-Anmeldung nennt die Datenschutzerklärung von selbst, sobald ihre Schlüssel gesetzt sind.
4. Optional `contactPhone`: erscheint im Impressum, wenn du eine Nummer einträgst.
5. Nach jeder Änderung an den Paketen `npm run licenses` ausführen, sonst schlägt der Test der Lizenzseite fehl.

---

## Schritt 2: GitHub-Repository anlegen & Code pushen (3 Minuten)

1. Erstelle auf [github.com/new](https://github.com/new) ein neues Repository namens `funkonext-forge` (öffentlich = unbegrenzte kostenlose GitHub-Actions-Minuten!).
2. Führe in PowerShell aus:
   ```powershell
   cd G:\FORGE_ThreeJS\funkonext-forge
   git init
   git branch -M main
   git add .
   git commit -m "Initial release: Funkonext Forge (Core + Labels + Spare Parts)"
   git remote add origin https://github.com/<DEIN-GITHUB-NAME>/funkonext-forge.git
   git push -u origin main
   ```

---

## Schritt 3: Supabase-Schlüssel holen (2 Minuten)

1. Öffne dein **Supabase Dashboard** → dein Projekt (achte darauf, dass die Region möglichst **EU / Frankfurt** ist).
2. Gehe zu **Project Settings → API** und kopiere dir:
   - **Project URL** (`https://<projekt-ref>.supabase.co`) → das wird `SUPABASE_URL`
   - **service_role secret** (NICHT den `anon` key, und **NIEMALS** ins Git-Repo schreiben — nur später in Render bei den geheimen Environment Variables eintragen!) → das wird `SUPABASE_SERVICE_ROLE_KEY`
3. Den privaten Bucket `forge-private` legt der Server beim ersten Start **vollautomatisch als `public: false`** an — du musst im Storage nichts von Hand anlegen!
4. Datenschutz-Tipp: Unter **Organization Settings → Legal / DPA** den Supabase-AVV akzeptieren.

---

## Schritt 4: Kostenlosen E-Mail-Versand (Brevo Free, 3 Minuten)

1. Kostenloses Konto bei [brevo.com](https://www.brevo.com) anlegen (300 E-Mails/Tag gratis, deutsche GmbH).
2. Deine Absender-E-Mail verifizieren (Settings → Senders).
3. Unter **SMTP & API → API Keys** einen neuen API-Key erzeugen → das wird `BREVO_API_KEY`.
*(Alternativ funktioniert genauso `RESEND_API_KEY` von resend.com.)*

---

## Schritt 5: Auf Render Free deployen + Auto-Updates aktivieren (5 Minuten)

1. Auf [render.com](https://render.com) mit deinem GitHub-Konto anmelden.
2. **New + → Web Service** → dein GitHub-Repo `funkonext-forge` auswählen.
3. Einstellungen wählen:
   - **Region:** `Frankfurt (EU Central)`
   - **Branch:** `main`
   - **Language / Runtime:** `Docker` (erkennt deine `Dockerfile` automatisch)
   - **Instance Type:** `Free` (0 €)
4. Unter **Environment Variables** genau diese Werte eintragen:
   - `NODE_ENV` = `production`
   - `PORT` = `3081`
   - `FORGE_DB_PATH` = `/tmp/forge-data/funkonext-forge.sqlite`
   - `FORGE_STORAGE_DIR` = `/tmp/forge-data/private-store`
   - `SUPABASE_URL` = `https://<dein-projekt>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = `<dein-service-role-key>`
   - `SUPABASE_STORAGE_BUCKET` = `forge-private`
   - `BREVO_API_KEY` = `<dein-brevo-api-key>`
   - `MAIL_FROM_EMAIL` = `<deine-verifizierte-absender-mail>`
   - `MAIL_FROM_NAME` = `Funkonext Forge`
   - `PUBLIC_APP_URL` = `https://<dein-render-name>.onrender.com` *(nach dem Erstellen ggf. auf deine echte URL anpassen)*
   - `FORGE_ADMIN_BOOTSTRAP_TOKEN` = `<langes-zufälliges-Geheimnis>` *(nach Schritt 6 wieder löschen!)*
   - Optional `FORGE_ALLOWED_ORIGINS`: weitere Adressen (kommagetrennt), deren Seiten die API mit Anmeldung nutzen dürfen. `PUBLIC_APP_URL` ist immer erlaubt.
   - Optional `FORGE_CLIENT_IP_HEADER`: Header mit der echten Besucheradresse. Auf Render gilt automatisch `cf-connecting-ip`. Nur setzen, wenn der Proxy davor diesen Header selbst überschreibt.
5. **Deploy Web Service** klicken. Render baut das Docker-Image automatisch und stellt dir sofort eine HTTPS-URL bereit!
6. **Auto-Deploy** ist bei Render standardmäßig aktiv: **Ab sofort aktualisiert sich deine Live-Website bei jedem `git push` auf `main` vollautomatisch!**

*(Optional: Eigene Domain über Cloudflare → in Render unter Settings → Custom Domains deine Domain eintragen und in Cloudflare den angezeigten CNAME anlegen.)*

---

## Schritt 6: Erstes Admin-Konto anlegen (1 Minute)

Einmalig in PowerShell ausführen (mit deiner Render-URL und deinem `FORGE_ADMIN_BOOTSTRAP_TOKEN`):
```powershell
Invoke-RestMethod -Method Post -Uri "https://<DEINE-RENDER-URL>/api/v1/auth/bootstrap-admin" `
  -ContentType "application/json" `
  -Body '{"email":"deine@email.de","password":"<StarkesPasswortMind14Zeichen!>","displayName":"Admin","bootstrapToken":"<DEIN-BOOTSTRAP-TOKEN>"}' | ConvertTo-Json
```
Danach:
1. **Ausgabe sofort sichern:** `totpSecret` in deine Authenticator-App eintragen und die `recoveryCodes` sicher ablegen. Beides wird nur dieses eine Mal angezeigt; ohne sie kommst du nicht in den Admin-Bereich.
2. Auf deiner Website einloggen → **Konto & Sicherheit** → Sitzung mit dem 6-stelligen Code bestätigen. Ein neues MFA-Secret lässt sich nur aus einer so bestätigten Sitzung erzeugen.
3. `FORGE_ADMIN_BOOTSTRAP_TOKEN` in Render aus den Environment Variables wieder löschen.

---

## Schritt 7: Künftige Updates (10 Sekunden)

Wenn du später etwas änderst:
```powershell
cd G:\FORGE_ThreeJS\funkonext-forge
npm run typecheck; npm test
git add .
git commit -m "Neue Funktion oder Verbesserung"
git push
```
Fertig! GitHub Actions prüft automatisch alle Tests, und Render baut und veröffentlicht deine neue Version vollautomatisch — **alle Konten, Projekte, SVGs und Community-Beiträge bleiben über Supabase vollständig erhalten.**

---

## Ehrliche Grenzen der 0-€-Variante
- **Kaltstart nach Ruhepause:** Render Free legt den Container nach 15 Minuten ohne Besuch schlafen; der erste Aufruf danach dauert ca. 20–30 Sekunden (danach sofort schnell).
- **Einzel-Instanz:** Der Supabase-Snapshot-Sync ist genau für **1 laufende Instanz** (Render Free) ausgelegt. Render startet bei einem Deploy die neue Instanz, bevor die alte endet: Was Mitglieder in dieser kurzen Zeit speichern, kann verloren gehen. Lege Deploys deshalb in ruhige Zeiten. Wenn die Plattform später stark wächst, kann auf einen bezahlten Always-On-Container + direktes Supabase PostgreSQL aufgerüstet werden.

---

## Optional: „Mit Google anmelden“ (Google OAuth 2.0) aktivieren

1. Öffne in der [Google Cloud Console](https://console.cloud.google.com/apis/credentials) deinen vorhandenen OAuth-2.0-Client (Typ *Webanwendung*).
2. Füge unter **Autorisierte Weiterleitungs-URIs (Authorized redirect URIs)** genau diese URL hinzu:
   `https://<dein-render-name>.onrender.com/api/v1/auth/google/callback`
3. Trage in Render unter **Environment** zwei zusätzliche Variablen ein und speichere:

| Name | Wert |
|---|---|
| `GOOGLE_CLIENT_ID` | Deine Google OAuth Client-ID (`...apps.googleusercontent.com`) |
| `GOOGLE_CLIENT_SECRET` | Dein Google OAuth Client-Secret (`GOCSPX-...`) |

Nach dem Neustart wird der Button **„Mit Google anmelden“** auf `/auth/login` und `/auth/register` automatisch aktiv. Bestehende Admin-/Moderator-Konten behalten ihre Rolle, müssen aber für Admin- & Moderationsbereiche weiterhin einmalig per TOTP-MFA bestätigt werden.

---

## Optional: Maximale 0-€-Bildkapazität via Cloudinary Free (bis zu 25 GB, ohne Kreditkarte!)

Standardmäßig speichert Funkonext Forge komprimierte WebP-Profilbilder (~15 KB) und Druckfotos (~80–120 KB) bereits **extern in deinem Supabase-Storage-Bucket** (1 GB frei ≈ ~10.000 Fotos, sofort ohne Einrichtung aktiv).

Wenn du die **maximale 0-€-Kapazität (~250.000 WebP-Fotos + direktes globales Bild-CDN ohne Render-Traffic)** nutzen möchtest:
1. Erstelle ein kostenloses Konto bei [cloudinary.com](https://cloudinary.com) (*Programmable Media – Free Plan, keine Kreditkarte erforderlich*).
2. Kopiere aus dem Cloudinary-Dashboard **Cloud Name**, **API Key** und **API Secret**.
3. Trage diese 3 Variablen in Render unter **Environment** ein und speichere:

| Name | Wert |
|---|---|
| `CLOUDINARY_CLOUD_NAME` | Dein Cloud Name (z. B. `dxyz123abc`) |
| `CLOUDINARY_API_KEY` | Dein API Key |
| `CLOUDINARY_API_SECRET` | Dein API Secret |

Sobald die 3 Variablen gesetzt sind, lädt Funkonext Forge alle neuen Profilbilder & Community-Druckfotos automatisch signiert zu **Cloudinary CDN** hoch. Vergiss nicht, Cloudinary in diesem Fall kurz in `apps/web/src/legal-config.ts` / Datenschutzerklärung zu ergänzen.
