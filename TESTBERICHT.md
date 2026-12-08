# Testbericht – Phase 10 (Gesamttest)

Stand: 08.12.2026 · App-Version v18 · getestet lokal (localhost:8080, Chromium-Browser im Emulator)

## Ergebnis in Kürze

- **190 von 190 automatischen Tests bestanden** (`tests.html`, eigene Test-Datenbank, echte Daten bleiben unberührt).
- **Offline:** Server abgeschaltet → alle 11 Hauptseiten laden aus dem Cache.
- **Keine Abstürze, keine Konsolen-Fehler** auf allen Seiten, auch mit großer Datenmenge.
- **3 Fehler gefunden und behoben** (siehe unten). Keine Funktion entfernt, keine Daten verändert.

## 1. Statische Prüfung

| Prüfung | Ergebnis |
|---|---|
| Alle Module syntaktisch gültig (`node --check`) | ✅ |
| Jedes Modul steht in der Offline-Liste von `sw.js` | ✅ (35 Dateien) |
| Saubere Erstinstallation cacht alle Dateien | ✅ |

## 2. Abläufe von Hand durchgespielt

| Ablauf | Ergebnis |
|---|---|
| Tages-Check: Autospeichern, Komma-Dezimalzahlen, geleerte Felder werden entfernt | ✅ |
| Knie-Ampel ohne Morgen-Check → „Gelb (vorläufig)“ mit Hinweis, keine Freigabe | ✅ |
| Training speichern: Volumen korrekt (1 200 kg), leerer Knieschmerz bleibt leer | ✅ |
| Mahlzeit manuell, fehlende Ballaststoffe bleiben leer; Trinken +500 ml; Favorit | ✅ |
| Foto-Mahlzeit wird sofort gespeichert | ✅ |
| Physio-Eintrag mit nächstem Termin; Kalender zeigt Markierungen | ✅ |
| Wochengewicht 82,4 gespeichert, 300 kg abgelehnt (Warnhinweis) | ✅ |
| Physio-Bericht, Claude-Zusammenfassung, alle CSVs: kein „undefined“/„NaN“ | ✅ |
| CSV-Import überschreibt eigene Werte nicht | ✅ |
| Backup normal und verschlüsselt: Hin und zurück verlustfrei | ✅ |
| Altes Backup (Format 1) wird mit Hinweis angenommen | ✅ |

## 3. Große Datenmenge

Testdaten: 729 Tage, 300 Trainings, 1 500 Mahlzeiten, 104 Wochen (≈ 2 Jahre).

| Vorgang | Zeit |
|---|---|
| Wiederherstellen (eine Transaktion) | 54 ms |
| Alles laden beim Start | 11 ms |
| Langsamste Seite (Verlauf) | 173 ms |
| Ernährungs-Verlauf | 25 ms |
| Alle anderen Seiten | unter 10 ms |
| Berichte + alle CSVs zusammen | 41 ms |
| Backup erstellen (511 KB) | 3 ms · verschlüsselt 45 ms |

Fazit: Auch nach Jahren der Nutzung bleibt die App flüssig.

## 4. Barrierefreiheit, helles Design, iPad

| Prüfung | Ergebnis |
|---|---|
| Eingabefelder ohne Beschriftung | 12 Felder gefunden → **behoben** |
| Buttons ohne Namen, Bilder ohne Alt-Text, doppelte IDs | keine |
| Kontrast dunkles Design (alle Farben ≥ 4,5 : 1) | ✅ |
| Kontrast helles Design | farbiger Text zu schwach → **behoben** |
| iPad hochkant (768 px) und quer (1024 px): kein Überlauf, mittige Spalte | ✅ |

## 5. Gefundene und behobene Fehler

1. **Fehlende Beschriftungen für VoiceOver** – Satz-Felder im Training (kg, Wdh./Sek., Knieschmerz), Schlafdauer h/min, Datumsfelder auf Heute und Ernährung, Wochengewicht, Profil-Text, Import-Datei und CSV-Feld. Jetzt mit eindeutigem Namen, z. B. „Split Squat, Satz 2: Gewicht in kg“.
2. **Helles Design: farbiger Text schlecht lesbar** – Orange, Türkis, Grün, Rot und Pink lagen zwischen 2 : 1 und 4,2 : 1. Im hellen Design bekommt farbiger Text jetzt dunklere Töne (alle ≥ 4,5 : 1). Ringe, Diagramme und Flächen behalten ihre Farben.
3. **Design-Umschalter** – Die Knöpfe „Dunkel“/„Hell“ übernahmen selbst die Farben des Designs, das sie benennen (im hellen Design war „Dunkel“ fast unlesbar). Behoben; die Knöpfe melden VoiceOver jetzt auch, welcher aktiv ist.

## 6. Grenzen dieses Tests (ehrlich)

- Getestet im Browser-Emulator, **nicht auf einem echten iPhone/iPad**. Safari-Eigenheiten (z. B. Datei-Download, Speicher-Räumung durch iOS nach längerer Nichtnutzung) bitte einmal selbst prüfen.
- VoiceOver wurde nicht mit echter Sprachausgabe getestet, nur die Beschriftungen und Rollen im Code.
- Die Claude-API (Nährwert-Schätzung) wurde nicht live aufgerufen, um keine Kosten auszulösen und keine Daten zu senden.
- Echte Apple-Health- und Garmin-Exporte: nur mit Beispieldateien in den automatischen Tests geprüft.

## Empfehlung für dich

1. Nach dem Update einmal **Mehr → Datensicherung → Backup speichern** (am besten verschlüsselt).
2. Auf dem iPhone kurz: Tages-Check ausfüllen, ein Training speichern, helles Design ansehen.
