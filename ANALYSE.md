# Comeback-Tracker – Technische Analyse & Fahrplan

Stand: 08.12.2026 · Grundlage für die Weiterentwicklung in 10 Phasen.

## 1. Architektur (Ist-Zustand)

| Schicht | Dateien | Bewertung |
|---|---|---|
| Speicher | `db.js` (IndexedDB v2, 8 Stores), `store.js` (alles beim Start in den Speicher `S`) | Einfach und schnell bei kleinen Datenmengen. Fotos liegen als Blob separat. |
| Fachlogik | `logic.js` (Ampel, Hinweise, Phasen), `progress.js` (Steigerung), `nutrition.js` (Summen, Ziele, Parser) | Reine Funktionen, gut testbar – bisher ohne Tests. |
| Ansichten | `today`, `glance`, `training`, `workouts`, `nutrition`, `dashboard`, `phases`, `week`, `more`, `share` | Pro Route ein frischer Container, Hash-Router in `app.js`. |
| Ausgabe | `reports.js` (Physio, Claude, CSV, JSON, Garmin-CSV), `charts.js` (SVG ohne Bibliothek) | Funktioniert offline, keine Abhängigkeiten. |
| Offline | `sw.js` (stale-while-revalidate, Cache `comeback-vN`) | Nach jedem Update `VERSION` hochzählen und neue Dateien in `ASSETS`. |

Keine externen Abhängigkeiten, kein Build-Schritt, flache Ordnerstruktur (GitHub-Web-Upload).

## 2. Gefundene Schwachstellen

| # | Schwachstelle | Risiko | Phase |
|---|---|---|---|
| 1 | `replaceAll()` (Backup wiederherstellen) löscht erst alle Stores und schreibt dann neu – ohne Transaktion. Bricht der Import mittendrin ab, sind Daten weg. | **hoch** | 9 – behoben (v17): eine Transaktion, alles oder nichts, plus Sicherheitskopie |
| 2 | Import prüft nur `app === 'comeback-tracker'`, keine Struktur-/Typprüfung, keine Prüfsumme. Beschädigte Backups werden erst beim Schreiben bemerkt. | hoch | 9 – behoben (v17): Prüfsumme, Zählung, Struktur-/Typprüfung, Vorschau |
| 3 | `lastBackup` wird beim Erzeugen des Backups gesetzt, auch wenn der Download abgebrochen wird. | mittel | 9 – bleibt: Browser melden nicht, ob ein Download fertig gespeichert wurde. Wird jetzt erst gesetzt, wenn die Datei vollständig erzeugt ist. |
| 4 | API-Schlüssel liegt im Klartext in IndexedDB und wird direkt aus dem Browser verwendet (`anthropic-dangerous-direct-browser-access`). Jedes Skript auf derselben Origin könnte ihn lesen. | mittel | 9 – dokumentiert (v17) in der App und im README, Proxy-Alternative beschrieben, nicht eingebaut |
| 5 | Keine automatisierten Tests für Ampel, Steigerung, Summen, Parser. | mittel | erledigt: tests.html (190 Tests, Datenbank-Tests in eigener Test-Datenbank) |
| 6 | Ausgangswerte (`BASELINE`) sind fest im Code und veralten. | mittel | 2 (persönliche gleitende Basis) |
| 7 | Gelöschte Einträge (Mahlzeit, Training) sind sofort endgültig weg – kein Papierkorb. | mittel | 9 – behoben (v17): Papierkorb 30 Tage |
| 8 | Alle Daten werden beim Start komplett geladen. Bei mehreren Jahren mit vielen Fotos unkritisch (Fotos werden nicht geladen), Tages-/Trainingsdaten bleiben klein. | niedrig | – |
| 9 | `charts.js` kennt nur eine Linie pro Diagramm. Tooltips (Antipp-Werte) seit v16 vorhanden. | niedrig | 8 |
| 10 | Kein subjektives Befinden erfasst – nötig für Tagesform-Score und Insights. | – | 2 |

## 3. Technische Grenzen (ehrlich dokumentiert)

- **Apple Health**: Es gibt **keine Web-Schnittstelle**. HealthKit ist nur für native iOS-Apps verfügbar. Möglich: Import der Datei „Export.zip“ aus der Health-App (Profil → Alle Gesundheitsdaten exportieren) oder ein Kurzbefehl (Shortcuts), der Werte als Text/CSV übergibt.
- **Garmin Connect**: Die offizielle Health-API ist nur für freigegebene Geschäftspartner zugänglich (Antrag, Server mit OAuth). Für eine private PWA ohne Server **nicht umsetzbar**. Möglich: CSV-Exporte aus Garmin Connect (Web) – bereits vorhanden, wird erweitert.
- **API-Schlüssel**: Ein im Browser verwendeter Schlüssel ist nie ganz geschützt. Sichere Alternative wäre ein eigener Proxy-Server (z. B. Cloudflare Worker), der den Schlüssel hält. Das braucht ein Konto und Einrichtung durch dich – wird in Phase 9 als Option vorbereitet, nicht stillschweigend eingeführt.
- **Verschlüsselte Backups**: Mit der Web Crypto API (AES-GCM, Schlüssel aus Passwort via PBKDF2) offline möglich. Geht das Passwort verloren, ist das Backup nicht wiederherstellbar.

## 4. Fahrplan

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Analyse (dieses Dokument) | ✅ |
| 2 | Tagesform-Score, Performance Insights, Wochen-/Monats-/Quartalsübersicht, Vergleich 7/30/90 Tage, anpassbare Kacheln, Befinden-Eingabe, Tests | ✅ |
| 3 | Knie-Rehatagebuch (Beweglichkeit, Belastbarkeit, genauere Lokalisation, Physio-Termine & Rückmeldungen, Verlaufsanalyse) | erledigt (v11): Reha-Tagebuch im Tages-Check, Store `physio` (DB-Version 3, bestehende Daten bleiben), Seite Reha, Ampel klar als automatische Einschätzung gekennzeichnet |
| 4 | Trainingssystem (eigene Übungen, Beschreibungen, Pausen, Volumen, Bestleistungen, Übungshistorie) | erledigt (v12): Wochenplan, Übungsbeschreibung/Pause/Bild (GIF), eigene Kategorien, Pausen-Timer, Volumen, Bestleistungen, Übungs-Detail, Statistik mit Wochenvergleich, Cardio und Monatskalender. Grenze: echte Video-Animationen werden nicht unterstützt, GIFs schon. |
| 5 | Ernährung (Lebensmittel, Favoriten, Ballaststoffe, Trinkmenge, Durchschnitte, Unsicherheit) | erledigt (v13): Lebensmittel einzeln mit Menge (Umrechnung beim Ändern), eigene Lebensmittel-Liste, Mahlzeit-Favoriten, Ballaststoffe überall, Trinkmenge mit optionalem Ziel, Ernährungs-Verlauf mit Wochen-/Monats-Ø, Erkennung unvollständiger Tage, KI-Schätzung mit Sicherheit, kcal-Spanne und Korrektur je Lebensmittel. Grenze: keine eingebaute Nährwert-Datenbank (Werte nur von dir oder Claude). |
| 6 | Imports (Apple-Health-Export, Garmin-CSV erweitert, Herkunft manuell/importiert, keine Duplikate) | erledigt (v14): Import-Seite für Apple-Health-Export (ZIP/XML, gestreamt), Garmin-Datenexport (ZIP), Garmin-Aktivitäten-CSV und Tageswerte-CSV (auch als Text); neue Werte VO₂max, aktive Minuten, HRV SDNN; Herkunft je Wert, eigene Werte werden nie überschrieben, Aktualisieren nur innerhalb derselben Quelle; Aktivitäten als „Aufgezeichnet“ mit ID gegen Doppel-Import, „Als Training übernehmen“, Hinweis auf mögliche Duplikate; Importiertes gezielt entfernbar. Grenze: kein automatischer Abgleich (HealthKit nur für native Apps, Garmin-API nur für zugelassene Firmen mit Server). |
| 7 | Kalender (Monat/Woche, alle Einträge pro Tag) | erledigt (v15): eigene Seite `#/kalender` (aus Training und Reha erreichbar) mit Monats- und Wochenansicht, Wischen zum Blättern, Filter je Art (Kraft, Cardio, HIIT, Mobility, Reha/Knie, Physio, Aktivitäten, Ruhetage, Geplant). Jeder Tag öffnet ein Detail mit Training, Knie-Ampel/Reha-Tagebuch, Physio (anlegen/bearbeiten), Aktivitäten inkl. importierter, Ruhetag-Markierung, Erholungs- und Essenswerten. Ruhetage: markiert oder abgeleitet (Eintrag vorhanden, aber kein Training/keine Aktivität); Tage ohne Eintrag bleiben leer. |
| 8 | Design & Bedienung | erledigt (v16): Lade-Skelett beim Start, Übergang zwischen Ansichten (respektiert „Bewegung reduzieren“), Fehlerkarte mit „Neu laden“ auch für asynchrone Fehler, globale Fehlermeldung statt stillem Abbruch. Alle 14 Browser-Popups (confirm/alert/prompt) durch eigene Dialoge ersetzt (`ask`/`askText`/`info` in `common.js`), funktionieren auch über Bottom-Sheets. Toasts mit Typ (Erfolg/Hinweis/Fehler) und VoiceOver-Ansage. Lade-Spinner für Backup und Import. Diagramme: Werte antippen/ziehen/Pfeiltasten, dezente Fläche unter der Linie, VoiceOver-Kurzbeschreibung. Touch: 44-px-Ziele, kein Doppeltipp-Verzug, 16-px-Eingaben gegen iOS-Zoom, Zahlentastatur. iPad: breitere Ansicht (780–860 px), Sheets als mittige Dialoge, zentrierte Tableiste, Hover nur bei Maus/Trackpad. Grenze: auf echtem iPhone/iPad noch nicht getestet, nur im Browser-Emulator. |
| 9 | Datensicherheit (sicherer Import, Validierung, Verschlüsselung, Papierkorb, Tests) | erledigt (v17): neues Modul `backup.js`. Backup-Format 2 mit SHA-256-Prüfsumme und Zählung; alte Backups (Format 1) werden weiter gelesen. Einlesen erkennt leere, abgeschnittene, fremde, zu neue und veränderte Dateien sowie ungültige Daten, Doppelte, Text statt Zahl, kaputte Fotos; ungewöhnliche Werte und fehlende Fotos nur als Hinweis. Vorschau mit Zählung „im Backup / jetzt“ vor dem Ersetzen. Wiederherstellen in **einer** IndexedDB-Transaktion (Fehler = nichts verändert) mit Sicherheitskopie und „Wiederherstellung rückgängig machen“. Optional verschlüsselt: AES-256-GCM, Schlüssel per PBKDF2-SHA256 (310 000 Runden) aus dem Passwort, Zufallssalz; Passwort wird nirgends gespeichert. Papierkorb (30 Tage, DB-Version 4) für Trainings, Mahlzeiten mit Foto, Physio, Wochen-Gewichte. Backup-Erinnerung einstellbar (7/14/30 Tage/aus) auf Heute und Verlauf. API-Schlüssel: ehrliche Risiko-Erklärung in der App, Gegenmaßnahmen, Proxy-Alternative beschrieben. Tests laufen in einer eigenen Test-Datenbank. Grenzen: Änderungen (Überschreiben) eines Eintrags gehen nicht in den Papierkorb, nur Löschen; „Importierte Daten entfernen“ und gelöschte Trainingspläne ebenfalls nicht; ob ein Download wirklich gespeichert wurde, kann die App nicht prüfen. |
| 10 | Gesamttest | erledigt (v18): siehe `TESTBERICHT.md`. 190/190 automatische Tests, echter Offline-Test, alle Abläufe von Hand, große Datenmenge (2 Jahre, langsamste Seite 173 ms). Behoben: 12 Eingabefelder ohne VoiceOver-Beschriftung, zu schwacher Farbtext im hellen Design (jetzt ≥ 4,5 : 1), Design-Umschalter übernahm falsche Farben. Grenze: nur im Browser-Emulator getestet, nicht auf echtem iPhone/iPad. |
| 11 | Performance Intelligence (Referenzwerte, Zusammenhänge, Zeitachse, Insights, Personalisierung, Proxy) | erledigt (v19): Plan in `PLAN-PERFORMANCE.md`. Persönlicher Normalbereich (mittlere 50 % der letzten 60 Tage, ab 14 Werten), Ø 7/30/90, Trend 90 Tage, Datenlage, Einflussfaktoren der Tagesform; neue Seiten *Zeitachse* (synchronisierte Diagramme) und *Zusammenhänge* (Rangkorrelation ab 14 Wertepaaren, immer mit Hinweis „kein Beleg für Ursache“); Insights mit Zeitraum, n, Referenz, Unsicherheit; Verlauf-Karten sortier-/ausblendbar, Favoriten; optionaler Cloudflare-Proxy für den API-Schlüssel (`proxy-worker.js`). Keine neuen Datenbank-Tabellen, keine Daten verändert. 245/245 Tests, Browser-Prüfung mit 4 Monaten Testdaten (Handy, iPad, hell/dunkel, offline). Grenze: Proxy-Code nicht gegen echtes Cloudflare getestet. |
| 12 | Sicherheits-Audit & iOS-Härtung | erledigt (v20): Bericht in `SECURITY-AUDIT.md`. Optionaler Datentresor (AES-256-GCM, Passwort + Wiederherstellungscode, automatische Sperre, Sichtschutz im App-Umschalter), zentrale Eingabeprüfung (`validate.js`, Schutz vor Prototype Pollution, Grenzwerte, nur echte Bildformate), Content Security Policy, Service Worker cacht nur eigene App-Dateien, „Alle Daten löschen“, ZIP-Bomben- und Dateigrößen-Grenzen, Backup-Verschlüsselung mit 600 000 Runden. DB-Version 5 (neuer Bereich `vault`), bestehende Daten und alte Backups bleiben lesbar. 319/319 Tests. Grenze: nicht auf echtem iPhone getestet – Testplan in `TESTBERICHT.md`. |
| 13 | Garmin-Abgleich über Claude | erledigt (v21): Karte auf der Import-Seite – Frage kopieren, Claude holt die Werte über den Garmin-Konnektor, Antwort einfügen, Vorschau, übernehmen (`garminlink.js`). Strenge Prüfung der Antwort, laufender Tag ohne Teilwerte, Aktivitäten werden auch am Startzeitpunkt wiedererkannt. Keine neuen Netzwerkziele, keine Zugangsdaten, kein DB-Umbau. 339/339 Tests. Grenze: Einfügen aus der Zwischenablage nicht auf echtem iPhone getestet. |
| 14 | Garmin-Abgleich: Feld „Alles“ | erledigt (v22): einmaliger Abgleich aller Garmin-Daten seit Beginn. Beim Einfügen werden alle Tage der Antwort angenommen, die Auswahl bestimmt nur die Frage. 343/343 Tests. Grenze: nicht mit echter Claude-Antwort über den ganzen Zeitraum getestet. |

## 5. Tests

`tests.html` im Browser öffnen (lokal: <http://localhost:8080/tests.html>). Die Tests laufen gegen die echten Module, schreiben **keine** Daten und zeigen grün/rot pro Prüfung.
