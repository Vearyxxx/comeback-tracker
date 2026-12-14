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

---

# Testbericht – Neue Plan-Übungen in Vorlagen (v24)

- Automatische Tests: 366 von 366 bestanden (3 neu).
- Im Browser: Plan aus v23 ohne Goblet-Kniebeuge in der Vorlage, Knopf *Zur Vorlage hinzufügen*, danach steht die Übung in Kraft A und lässt sich in einer schon gespeicherten Einheit nachtragen.

# Testbericht – Trainingsplan mit Datum (v23)

- Automatische Tests: 363 von 363 bestanden (20 neu: Lesen, Ablehnen fehlerhafter Zeilen, Vorrang vor festen Wochentagen, Pausentage, Verschieben).
- Im Browser (375 px): Plan einfügen, Vorschau, übernehmen, Monat und Woche, Tag öffnen, verschieben, starten, Planwerte eintragen, speichern, „erledigt“ im Plan. 17 Seiten ohne Fehler.
- Grenzen: nicht auf echtem iPhone getestet, der Knopf *Plan einfügen* (Zwischenablage) nur über das Textfeld geprüft, kein eigener Offline-Test für v23 (alle Dateien liegen im Offline-Cache).
# Testbericht – Garmin: Feld 

**339 von 339 automatischen Tests** bestanden, davon 20 neue (künstliche Werte): Lesen der Antwort, leere Felder bleiben leer,
unmögliche und mehrdeutige Werte, falsche Spalten, fremder Text, laufender Tag, Duplikate, eigene Werte bleiben.
Im Browser durchgespielt: Einfügen, Vorschau, Übernehmen, zweiter Abgleich ohne Doppelte, Schadcode im Aktivitätsnamen bleibt Text.

Auf dem iPhone bitte prüfen: *Frage kopieren* → Claude → *Antwort einfügen* (iOS fragt nach „Einsetzen“). Klappt das nicht:
*Einfügen klappt nicht?* aufklappen und von Hand einfügen. Ist der Datentresor an, kann die App beim Wechsel zu Claude sperren; danach entsperren und einfügen.

---

# Testbericht – Sicherheits-Update (v20)

## Automatische Tests: 319 von 319 bestanden

Neu (74 Tests), alle mit künstlichen Daten in einer eigenen Test-Datenbank, die danach gelöscht wird:

| Bereich | Geprüft |
|---|---|
| Eingabeprüfung | `__proto__`/`constructor` werden entfernt (auch verschachtelt), `Object.prototype` bleibt sauber; zu tief, zu lang, fremde Typen; unmögliche Werte (Schmerz 12, Gewicht 900 kg, negative kcal); Speichern wird verweigert |
| Manipuliertes Backup | wird vor dem Schreiben abgelehnt, nichts geändert; zu große Datei abgelehnt; unbekannte Felder verworfen |
| Fotos | SVG, HTML, als PNG getarntes HTML und kaputtes Base64 werden abgelehnt; JPEG/PNG/GIF/WebP/HEIC an der Signatur erkannt |
| ZIP-Bombe | entpackte Menge wird mitgezählt und begrenzt |
| Verschlüsselung | kein Klartext, eigener IV je Datensatz, Verschieben in anderen Bereich und Veränderung werden erkannt, falscher Schlüssel scheitert, manipulierte Rundenzahl abgelehnt |
| Datentresor | Einschalten verschlüsselt alles; Passwort/Code nirgends gespeichert; gesperrt kein Lesen; falsches/richtiges Passwort; Code; Passwortwechsel; neuer Code ersetzt alten; Ausschalten nur mit Passwort und ohne Datenverlust |
| XSS | präparierter Text in allen Feldern, 6 Ansichten: kein eingeschleustes Element, kein Code ausgeführt |
| CSP & Offline | CSP ohne `unsafe-*`; keine Inline-Skripte, -Handler oder `style=""`; jedes geladene Modul im Offline-Cache |

## Von Hand im Browser (Handy-Breite, mit 4 Monaten künstlicher Daten)

| Ablauf | Ergebnis |
|---|---|
| XSS-Klick-Test: präparierter Text in allen Feldern, 24 Ansichten + Knöpfe auf 11 Ansichten | ✅ nichts ausgeführt (dabei 1 Absturz bei Training ohne Übungsliste gefunden und behoben) |
| CSP: 17 Ansichten mit Daten ohne Verstoß; Inline-Skript, `onerror`, `javascript:`, Inline-Style, Fetch zu fremder Seite werden blockiert | ✅ |
| Tresor einschalten über *Mehr* (Code-Anzeige, „weiter“ erst nach Haken) – 331 Einträge in 0,1 s verschlüsselt, 0 im Klartext | ✅ |
| Neu laden → Sperrbildschirm, Tab-Leiste weg; falsches Passwort → „Passwort falsch.“; richtiges → alle Daten da | ✅ |
| Mit Tresor: Speichern, Löschen, Papierkorb, Backup erstellen/einspielen, Sicherheitskopie | ✅ |
| Alle Daten löschen: Datenbank, localStorage, sessionStorage, Cache, Service Worker weg | ✅ |
| Offline (Server aus) mit v20: alle Ansichten laden | ✅ |
| Hell/Dunkel, 15 Ansichten ohne Konsolenfehler | ✅ |

## Grenzen (ehrlich)

- **Nicht auf echtem iPhone getestet.** Sichtschutz im App-Umschalter, automatische Sperre nach Hintergrund und
  Safari-Speicherverhalten bitte mit dem Plan unten prüfen.
- Fehlende HTTP-Header (frame-ancestors, nosniff, Permissions-Policy) lassen sich auf GitHub Pages nicht setzen.

## Testplan für dein iPhone (ca. 15 Minuten)

**Vorher:** *Mehr → Datensicherung → Backup speichern* und in „Dateien“ ablegen.

1. **Update laden:** App vom Home-Bildschirm öffnen, schließen, erneut öffnen. Unter *Mehr* erscheint „Datenschutz & Sperre“.
2. **Tresor einschalten:** *Datentresor einschalten …* → Passwort zweimal → Code erscheint. Code **aufschreiben oder in den
   Passwort-Manager** kopieren → Haken → weiter. Prüfen: Alle Einträge noch da.
3. **Sperre beim Neustart:** App im App-Umschalter wegwischen, neu öffnen → Sperrbildschirm. Einmal falsches Passwort
   (Fehlermeldung), dann richtiges.
4. **Sichtschutz:** App offen lassen, nach oben wischen in den App-Umschalter → Vorschau zeigt nur 🔒, keine Daten.
5. **Automatische Sperre:** *1 min* wählen, App 2 Minuten im Hintergrund lassen, zurückkehren → Sperrbildschirm.
   Danach wieder *5 min* einstellen.
6. **Code testen:** *Jetzt sperren* → *Passwort vergessen? Wiederherstellungscode verwenden* → Code eingeben → entsperrt.
7. **Alltag:** Tages-Check speichern, Training speichern, Mahlzeit mit Foto speichern → nach Sperren/Entsperren alles da.
8. **Backup mit Tresor:** Backup speichern → Datei in „Dateien“ vorhanden.
9. **Offline:** Flugmodus an → App öffnen, entsperren, Ansichten wechseln → funktioniert.
10. **Nicht testen** (nur zur Info): *Alle Daten löschen* – löscht wirklich alles auf dem Gerät.

Falls etwas nicht stimmt: Tresor bleibt eingeschaltet, Daten sind sicher. Mit Passwort *Tresor ausschalten* stellt den alten Zustand her.
