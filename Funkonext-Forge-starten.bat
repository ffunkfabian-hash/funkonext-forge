@echo off
setlocal
title Funkonext Forge
cd /d "%~dp0"
if not defined PORT set "PORT=3081"
rem Nur dieser Rechner. Fuer Handy oder andere PCs im Heimnetz hier 0.0.0.0 eintragen.
if not defined HOST set "HOST=127.0.0.1"
set "ADRESSE=http://localhost:%PORT%"
set "PRUEFUNG=http://127.0.0.1:%PORT%/api/v1/health"
set "MERKER=node_modules\.forge-stand"

node.exe -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo Bitte zuerst Node.js 24 installieren: https://nodejs.org
  goto fehler
)

rem Laeuft der Server schon, nur den Browser oeffnen
curl.exe -s -f -m 3 -o nul "%PRUEFUNG%"
if not errorlevel 1 (
  echo Die Funkonext Forge laeuft schon. Der Browser wird geoeffnet.
  if not defined FORGE_OHNE_BROWSER start "" "%ADRESSE%"
  exit /b 0
)

rem Nach einem Update Pakete und Oberflaeche einmal neu vorbereiten
set "STAND=unbekannt"
for /f %%i in ('git rev-parse HEAD 2^>nul') do set "STAND=%%i"
set "FERTIG="
if exist "%MERKER%" set /p FERTIG=<"%MERKER%"
if "%FERTIG%"=="%STAND%" if exist "apps\web\dist\index.html" goto starten

echo Erster Start oder neue Version: Das Vorbereiten dauert ein bis zwei Minuten.
call npm ci
if errorlevel 1 goto fehler
call npm run build
if errorlevel 1 goto fehler
>"%MERKER%" echo %STAND%

:starten
echo.
echo Die Funkonext Forge startet auf %ADRESSE%
echo Zum Beenden dieses Fenster schliessen oder Strg+C druecken.
echo.
if not defined FORGE_OHNE_BROWSER start "" /b powershell.exe -NoProfile -Command "for ($i=0; $i -lt 60; $i++) { try { $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%PRUEFUNG%'; Start-Process '%ADRESSE%'; break } catch { Start-Sleep 1 } }"
node.exe --import tsx scripts/start-local.ts
if errorlevel 1 goto fehler
exit /b 0

:fehler
echo.
echo Das hat nicht geklappt. Die Meldung oben nennt den Grund.
if not defined FORGE_OHNE_BROWSER pause
exit /b 1
