# Comeback-Tracker

Mobile Web-App (PWA) für Training, Knie, Erholung und Gewicht – auf Deutsch, standardmäßig Dark Mode mit Neon-Akzenten (helles Design unter Mehr → Darstellung), offline nutzbar.
**Alle Daten bleiben lokal auf dem Gerät** (IndexedDB). Kein Login, kein Server, keine Cloud.

> Die App gibt keine medizinischen Freigaben. „Steigern“ ist ein Vorschlag; vor Laufen, Sprüngen,
> Richtungswechseln und Fußball entscheidet die Physiotherapeutin.

## Funktionen

| Bereich | Inhalt |
|---|---|
| **Heute** | Übersicht „Auf einen Blick“: Fortschrittsringe (Training/Woche, Eiweiß, Schlaf), Kacheln (Ruhepuls, HRV, Schlaf, Schritte, kcal, aktive Minuten), Serien-Badges, letzte Workouts. Darunter der Tages-Check in < 60 s: Knie-Schmerz 0–10, Ort, Schwellung, Hinken, Warnzeichen, Aktivitäten, Notiz, Gesundheitswerte (importierte markiert, aufgezeichnete Aktivitäten mit „Als Training übernehmen“). Befinden 1–5, Morgen-Check für den Vortag. Kacheln über „Anpassen“ wählbar und sortierbar. Automatisches Speichern. Ganz unten (und auf Essen): **„Tag an Claude schicken“** – Tageszusammenfassung als Text plus Essensfotos über das Teilen-Menü (oder nur Text kopieren). |
| **Knie-Ampel** | Grün / Gelb / Rot aus dem Tages-Check + Morgen-Check. Ohne Morgen-Check „vorläufig“. Rot > 7 Tage → „Physio kontaktieren“. Warnzeichen → sofort „Arzt oder Physio kontaktieren“. |
| **Training** | Pläne mit geplanten Wochentagen (Wochenplan mit erledigt/offen), eigene Übungen mit Beschreibung, Pausenzeit und optional Bild/GIF, vorhandene Übungen in andere Pläne übernehmen, eigene Kategorien. Pro Satz kg, Wdh./Sek., Knie-Schmerz; Live-Volumen, Pausen-Timer, Meldung bei neuer Bestleistung. Steigerungsvorschlag nach 2 Einheiten oben + Ampel grün (max. 1× pro Übung und Woche) – wird nie automatisch übernommen. **Kalender** (📅): Monats- und Wochenansicht mit Training, Reha/Knie, Physio, Aktivitäten, Ruhetagen und Plan; jeder Tag öffnet alle Details. |
| **Trainings-Statistik** | Wochenvergleich (diese/letzte Woche/Ø davor), Monatskalender, Einheiten/Minuten/Volumen pro Woche, Cardio-Auswertung (Minuten, Ø Puls, Knie dabei), Übungsliste mit Bestleistungen und Übungs-Detail (Verlauf, Diagramme). Volumen = kg × Wdh., nur Sätze mit beiden Angaben. |
| **Essen** | Mahlzeit per Foto und/oder Text. Optional schätzt Claude sofort Eiweiß, Kohlenhydrate, Fett und kcal (eigener API-Schlüssel nötig). Werte korrigierbar oder manuell. Fortschrittsringe für Eiweiß, Kohlenhydrate und Fett mit Zielbereich (änderbar), g Eiweiß pro kg. „Tageswerte eintragen“: ganzen Tag auf einmal – Claude-Antwort einfügen, Werte werden erkannt und gespeichert (ersetzen dann die Mahlzeiten-Summe). |
| **Verlauf** | Performance-Dashboard: **Favoriten** (bis 4 Messwerte mit Normalbereich und Mini-Verlauf), **Tagesform-Score** (0–100 aus HRV, Ruhepuls, Schlaf, Schlafqualität, Befinden, Body Battery, Knie – nur vorhandene Werte, mit Datengrundlage), **Persönliche Referenzwerte** (dein Normalbereich für Tagesform, HRV, Ruhepuls, Schlaf; Ø 7/30/90 Tage; Trend über 90 Tage; Datenlage), **Was deine Tagesform bewegt** (wichtigste Einflussfaktoren + Score-Verlauf), **Performance Insights** (jede Erkenntnis mit Veränderung, Zeitraum, Anzahl Messwerte, persönlicher Referenz, Einordnung und Unsicherheit), Wochenübersicht, Vergleich 7/30/90 Tage, Monate & Quartale, Ampel-Kalender, Diagramme 4 Wochen bis 1 Jahr mit Normalbereich. **„Ansicht anpassen“**: Karten sortieren und ausblenden (Warnhinweise bleiben immer sichtbar). |
| **Zeitachse** | Schlaf, HRV, Ruhepuls, Training, Cardio, Knie-Schmerz, Befinden, Eiweiß, kcal und Physio untereinander auf derselben Datumsachse (14/30/90/180 Tage). Messwerte ein-/ausblenden (wird gespeichert). Antippen oder Ziehen zeigt **denselben Tag in allen Diagrammen**. Über *Verlauf* erreichbar. |
| **Zusammenhänge** | Schlaf ↔ HRV, Schlaf ↔ Ruhepuls, Schlaf ↔ Befinden, Trainingsminuten ↔ HRV/Ruhepuls/Knie am Folgetag (Rangkorrelation, Streudiagramm), Eiweiß/kcal an Trainingstagen vs. ohne Training. Erst ab 14 Tagen mit beiden Werten; mit Stärke, Anzahl und Aussagekraft. **Ein Zusammenhang ist kein Beleg für Ursache und Wirkung** – das steht auf jeder Karte. Über *Verlauf* erreichbar. |
| **Reha** | Knie-Verlauf (Schmerz mit Ø 7 Tage und Trend, Ort, Situationen, Beweglichkeit, Belastbarkeit, Umfang, Winkel), Reaktion am Morgen nach Aktivitäten, Physio-Termine mit Rückmeldungen, Übungen, Einschränkungen und *Freigaben laut Physio* (getrennt von der automatischen Ampel), Phasen-Fortschritt. |
| **Phasen** | 5 Phasen mit bearbeitbaren Kriterien (über Reha erreichbar). Physio-Okay ist immer ein eigenes Häkchen. |
| **Mehr** | Wochen-Check (Gewicht, Essensfotos), Physio-Bericht (Text + PDF), „Für Claude zusammenfassen“, „Nur Essen für Claude“ (1/2/4 Wochen, direkt kopiert), JSON-Backup/-Wiederherstellung, CSV-Export, **Gesundheitsdaten importieren** (Apple Health, Garmin, CSV). |
| **Bedienung** | Ladeanzeige beim Start, dezente Übergänge zwischen Ansichten (aus bei „Bewegung reduzieren“). Eigene Bestätigungsdialoge statt Browser-Popups (auch über offenen Fenstern; Escape/Hintergrund = Abbrechen). Rückmeldungen farbig: Erfolg, Hinweis, Fehler. Fehler in einer Ansicht zeigen eine Karte mit „Neu laden“ – gespeicherte Daten bleiben unberührt. Diagramme: Punkt antippen oder mit dem Finger entlangziehen zeigt Datum und Wert (am Rechner auch Maus und Pfeiltasten). Bedienelemente mind. 44 px, Eingaben in 16 px (kein Zoom-Sprung auf dem iPhone). Auf dem iPad breitere Ansicht und Fenster als mittige Dialoge. |

## Lokal starten (am PC)

Voraussetzung: Node.js (ist installiert). Im Ordner `comeback-tracker`:

```powershell
node serve.mjs
```

Dann im Browser <http://localhost:8080> öffnen. (Einfaches Doppelklicken auf `index.html` funktioniert nicht, weil Browser JavaScript-Module von `file://` blockieren.)

## Aufs iPhone bringen (GitHub Pages, kostenlos)

Das iPhone braucht für eine Offline-App eine **HTTPS-Adresse**. GitHub Pages liefert die kostenlos.
Wichtig: Auf GitHub liegt nur der **Programmcode** – deine Gesundheitsdaten bleiben auf dem Handy.

### Einmalig einrichten

1. Konto auf <https://github.com> anlegen (falls noch keins).
2. Rechts oben **+ → New repository**: Name z. B. `comeback-tracker`, **Public** (für kostenloses Pages nötig), *Create repository*.
3. Auf der Repo-Seite **„uploading an existing file“** klicken, im Ordner `comeback-tracker` **alle Dateien markieren** (Strg+A)
   und hineinziehen. *Commit changes*. Die App hat bewusst keine Unterordner – so geht beim Hochladen nichts verloren.
4. **Settings → Pages**: *Source* = „Deploy from a branch“, *Branch* = `main`, Ordner `/ (root)`, *Save*.
5. Nach 1–2 Minuten ist die App erreichbar unter `https://DEIN-NAME.github.io/comeback-tracker/`.

### Auf dem iPhone installieren

1. Die Adresse in **Safari** öffnen (nicht Chrome).
2. **Teilen-Symbol → „Zum Home-Bildschirm“**.
3. Ab jetzt **nur noch über das Symbol am Home-Bildschirm** öffnen.
   Safari und die installierte App haben **getrennte Speicher** – Daten, die du im Safari-Tab einträgst, siehst du in der App nicht.

### Updates einspielen

Im Repository *Add file → Upload files*, wieder alle Dateien hineinziehen (gleiche Namen werden überschrieben). Die App holt sich die neue Version im Hintergrund;
sie ist nach dem **zweiten** Öffnen aktiv. Für ein sofortiges, sauberes Update in `sw.js` die Zeile `const VERSION = 'v4'` hochzählen (`'v2'` …)
und neue Dateien in die Liste `ASSETS` eintragen.

### Alternative: Netlify Drop

Auf <https://app.netlify.com/drop> den Ordner `comeback-tracker` ziehen → sofort ein HTTPS-Link. Ohne Konto läuft der Link nach einiger Zeit ab.

### Was auf GitHub öffentlich ist

Kostenloses GitHub Pages braucht ein öffentliches Repository: **jeder kann den Code lesen**. Deshalb steht im Code nur eine
Profil-Vorlage. Deinen echten Profiltext (Befund, Verein usw.) trägst du in der App unter *Mehr → Profil-Text für Claude* ein –
der bleibt auf dem Handy. Im Code sichtbar bleiben nur allgemeine Grenzwerte (z. B. Ausgangs-Ruhepuls, Gewichtsziel).

## Ernährung: automatische Schätzung einrichten (optional)

1. Auf <https://console.anthropic.com> ein Konto anlegen (getrennt von claude.ai) und unter *Billing* etwas Guthaben aufladen (z. B. 5 $).
2. *API Keys → Create Key*, den Schlüssel (`sk-ant-…`) kopieren.
3. In der App: *Essen → Automatische Schätzung (Claude)* → Schlüssel einfügen → *Speichern*.

Danach wird jede neue Mahlzeit sofort geschätzt (Modell Claude Opus 5.5, ca. 1–3 Cent pro Foto).
Gesendet werden **nur Foto und Beschreibung der Mahlzeit** an Anthropic – keine Knie-, Trainings- oder Garmin-Daten.
Der Schlüssel liegt nur auf dem Gerät und landet nicht im JSON-Backup. Am besten im Console-Konto ein monatliches Ausgabenlimit setzen.
Ohne Schlüssel funktioniert alles andere; die Werte trägst du dann selbst ein.

Die Werte sind **Schätzungen** – Portionsgrößen und verstecktes Fett (Öl, Soßen) sind auf Fotos schwer zu erkennen.
Eine kurze Beschreibung („200 g Reis, mit Öl gebraten“) macht die Schätzung deutlich genauer.

Transparenz der Schätzung: Jede geschätzte Mahlzeit zeigt, was gesendet wurde (Foto/Beschreibung), Claudes Sicherheit,
eine realistische kcal-Spanne (±% laut Claude) und die Aufschlüsselung je Lebensmittel inkl. Ballaststoffen.
Unter *Bearbeiten* lässt sich die Menge je Lebensmittel ändern – die Werte werden proportional umgerechnet und die Mahlzeit
als „von dir korrigiert“ markiert.

## Ernährung ohne KI

- **Lebensmittel einzeln erfassen** (Name, Menge, Werte). Mit *merken* landet ein Lebensmittel (Werte je 100 g) in
  *Meine Lebensmittel* und kann später mit beliebiger Menge wieder eingefügt werden. Eine eingebaute Nährwert-Datenbank
  gibt es bewusst nicht – Werte kommen nur von dir oder aus der Claude-Schätzung.
- **Favoriten**: ⭐ an einer Mahlzeit speichert sie; ein Tipp auf den Favoriten trägt sie erneut ein.
- **Trinken**: +250/+330/+500 ml, optional ein eigenes Ziel (ohne Ziel kein Fortschrittsbalken).
- **Verlauf** (*Essen → Verlauf, Durchschnitte & alle Mahlzeiten*): Wochen-/Monats-Durchschnitte, Eiweiß- und Trink-Diagramm,
  unvollständige Tage und alle Mahlzeiten durchsuchbar. Ein Tag gilt als unvollständig, wenn Mahlzeiten ohne Werte dabei sind
  oder weniger als 2 Hauptmahlzeiten eingetragen sind – das ist nur ein Hinweis zum Nachtragen. Nicht erfasste Tage zählen nie als 0.

## Backups – bitte ernst nehmen

Die Daten liegen nur im Speicher der App auf dem iPhone. Wenn du die App vom Home-Bildschirm löschst oder iOS den Speicher
räumt, sind sie weg. Deshalb regelmäßig: *Mehr → Datensicherung → Backup speichern* → in „Dateien“/iCloud ablegen.

- **Erinnerung**: alle 7, 14 (Standard) oder 30 Tage oder aus – als Karte auf *Heute* und *Verlauf*.
- **Prüfsumme**: Jedes Backup enthält eine SHA-256-Prüfsumme und die Anzahl der Einträge. Beim Einlesen fällt auf, wenn die
  Datei abgeschnitten, verändert oder beschädigt ist. Ältere Backups ohne Prüfsumme werden weiter gelesen (mit Hinweis).
- **Verschlüsselt (optional)**: Haken „Mit Passwort verschlüsseln“. AES-256-GCM, Schlüssel per PBKDF2 aus dem Passwort,
  alles lokal im Browser. Das Passwort wird nirgends gespeichert – **ohne Passwort ist das Backup nicht mehr zu öffnen.**
- **Wiederherstellen**: Datei wählen → sie wird geprüft und als Vorschau gezeigt (was ist drin, was ist jetzt auf dem Gerät,
  Fehler/Hinweise). Erst nach „Jetzt wiederherstellen“ werden die Daten ersetzt – in einem einzigen Schritt: Scheitert etwas,
  bleibt der alte Stand vollständig erhalten. Der bisherige Stand wird als Sicherheitskopie aufbewahrt
  (*Wiederherstellung rückgängig machen*). Der API-Schlüssel bleibt dabei auf dem Gerät erhalten.
- **Papierkorb** (*Mehr → Papierkorb*): Gelöschte Trainings, Mahlzeiten (mit Foto), Physio-Einträge und Wochen-Gewichte bleiben
  30 Tage zurückholbar. Nicht erfasst: Überschreiben eines Eintrags, gelöschte Trainingspläne, „Importierte Daten entfernen“.
  Der Papierkorb ist nicht im Backup.
- **Grenze**: Ob eine heruntergeladene Datei wirklich gespeichert wurde, kann eine Web-App nicht prüfen. „Letztes Backup“
  zählt ab dem Erstellen der Datei.

## Datenschutz & Sperre (Datentresor)

*Mehr → Datenschutz & Sperre*. Ausführlicher Bericht: `SECURITY-AUDIT.md`.

- **Datentresor (optional):** verschlüsselt alle Einträge, Fotos und Einstellungen (auch den API-Schlüssel) auf dem Gerät
  mit AES-256-GCM. Der Schlüssel entsteht aus deinem Passwort (PBKDF2, 600 000 Runden) und liegt nur im Arbeitsspeicher,
  solange die App entsperrt ist. Das Passwort wird nirgends gespeichert.
- **Wiederherstellungscode:** beim Einschalten angezeigt (26 Zeichen). Er öffnet die Daten, wenn das Passwort vergessen ist.
  **Ohne Passwort und ohne Code sind die Daten nicht mehr zu öffnen** – dann bleibt nur ein Backup.
- **Automatische Sperre** nach 1, 5 (Standard), 15 oder 30 Minuten ohne Bedienung oder im Hintergrund; *Jetzt sperren*.
- **Sichtschutz:** Beim Wechsel in den Hintergrund wird der Bildschirm abgedeckt, damit im App-Umschalter nichts zu sehen ist.
- **Passwort ändern, neuer Code, Tresor ausschalten** (entschlüsselt alles wieder, ohne Datenverlust) – jeweils nur mit Passwort.
- **Face ID** wird nicht genutzt: Eine Web-App auf `github.io` kann damit nicht sicher Daten entschlüsseln (Begründung im Bericht).
- **Backups** sind vom Tresor unabhängig: dafür beim Speichern „Mit Passwort verschlüsseln“ wählen.
- **Alle Daten löschen** (*Mehr → Datenschutz & Sperre*, Eingabe von `LÖSCHEN`): entfernt Datenbank, Einstellungen, Offline-Cache
  und Service Worker. Nicht erreichbar für die App: gespeicherte Backup-Dateien, kopierte Texte, Fotos in deiner Mediathek,
  iPhone-/iCloud-Gerätebackups.

### Sicher nutzen auf dem iPhone

1. App **immer vom Home-Bildschirm** öffnen – Safari löscht Website-Daten sonst nach 7 Tagen ohne Nutzung.
2. iPhone mit Code und Face ID sperren; Datentresor einschalten, Code im Passwort-Manager ablegen.
3. Regelmäßig **verschlüsselte Backups** in „Dateien“/iCloud speichern.
4. **Zwei-Faktor-Anmeldung bei GitHub** einschalten – wer das Konto übernimmt, könnte veränderten Code ausliefern.
5. Eigener Proxy für die Nährwert-Schätzung muss auf `https://….workers.dev` laufen; andere Adressen blockiert die
   Content Security Policy (bei eigener Domain `connect-src` in `index.html` ergänzen).

## Sicherheit des API-Schlüssels

Ehrlich: Ein Schlüssel, den eine Web-App direkt im Browser verwendet, ist **nicht vollständig geschützt**. Er liegt
im Browser-Speicher (IndexedDB) – unverschlüsselt, solange der Datentresor aus ist. Wer das entsperrte Gerät hat, an die Entwicklerwerkzeuge kommt oder Code in
die Seite einschleust, könnte ihn lesen und auf deine Kosten nutzen. Gesundheitsdaten öffnet der Schlüssel nicht.
Er kommt nie ins Backup und nicht in die Sicherheitskopie.

So begrenzt du das Risiko:
1. In der Anthropic Console ein **monatliches Ausgabenlimit** setzen und nur wenig Guthaben aufladen.
2. Einen **eigenen Schlüssel nur für diese App** anlegen (eigener Workspace).
3. Bei Verdacht den Schlüssel in der Console **löschen** und neu anlegen; in der App *Schlüssel entfernen*, wenn ungenutzt.
4. Gerät mit Code/Face ID sperren.

### Sicherere Alternative: eigener Proxy (eingebaut, optional)

Ein kleiner Vermittler („Proxy“) als **Cloudflare Worker** hält den Anthropic-Schlüssel geheim. Die Vorlage liegt im
Projekt: `proxy-worker.js`. Die App spricht dann nur noch mit deinem Worker; auf dem Handy liegen nur die
Worker-Adresse und ein eigenes **App-Token**. Ist ein Proxy eingetragen, hat er Vorrang vor einem direkten Schlüssel.

Was der Worker absichert:
- nur Anfragen von deiner GitHub-Pages-Adresse (`ALLOWED_ORIGIN`) und nur mit gültigem App-Token,
- nur die Nährwert-Schätzung: Modell, Größe (max. 6 MB) und Antwortlänge sind im Worker fest – er taugt nicht als allgemeiner Claude-Zugang,
- er speichert nichts.

Einrichten (einmalig, ca. 10 Minuten; Menünamen im Cloudflare-Dashboard können sich ändern):
1. Kostenloses Konto auf dash.cloudflare.com anlegen.
2. *Workers & Pages* → neuen Worker erstellen („Hello World“) → *Code bearbeiten* → Inhalt durch `proxy-worker.js` ersetzen → *Deploy*.
3. Im Worker unter *Settings → Variables and Secrets* anlegen:
   - `ANTHROPIC_API_KEY` als **Secret** (dein Schlüssel `sk-ant-…`),
   - `APP_TOKEN` als **Secret** (langes Zufallswort, mind. 16 Zeichen, z. B. aus einem Passwort-Manager),
   - `ALLOWED_ORIGIN` als Text: `https://vearyxxx.github.io` (ohne Pfad, ohne `/` am Ende).
4. Falls für den Worker Protokolle (Logs) eingeschaltet sind, ausschalten.
5. In der App: *Essen → Automatische Schätzung → Eigener Proxy*: Worker-Adresse (`https://….workers.dev`) und App-Token eintragen.
6. Den Schlüssel auf dem Handy mit *Schlüssel entfernen* löschen – er wird nicht mehr gebraucht.

Ehrliche Grenzen:
- Das App-Token liegt weiterhin im Browser. Wer es stiehlt, kann über den Worker Nährwert-Schätzungen auf deine
  Kosten anfragen – aber nicht deinen Anthropic-Schlüssel sehen oder andere Modelle nutzen. Token im Worker austauschen genügt.
- Die Herkunftsprüfung schützt nur gegen fremde Webseiten im Browser; außerhalb des Browsers lässt sie sich fälschen. Darum ist das Token Pflicht.
- Foto und Beschreibung einer Mahlzeit laufen zusätzlich über Cloudflare.
- Ein Ausgabenlimit in der Anthropic Console bleibt sinnvoll.
- Proxy-Adresse und App-Token sind Geräte-Einstellungen: **nie im Backup** (getestet).

**Ohne Proxy und ohne Schlüssel** funktioniert die App vollständig offline; Nährwerte trägst du dann selbst ein.

## Logik im Überblick

**Knie-Ampel** (`logic.js → ampel`)
- **Rot**: Schmerz ≥ 5, Schwellung, Hinken, morgens *deutlich schlechter* oder ein Warnzeichen
- **Gelb**: Schmerz 3–4, morgens *etwas schlechter*, oder morgens noch spürbar (besser/gleich bei Schmerz > 0)
- **Grün**: Schmerz 0–2 und morgens schmerzfrei
- Ohne Morgen-Check ist Grün/Gelb **vorläufig**. Ohne Schmerzwert und ohne Morgen-Check gibt es keine Ampel.

**Heute leichter trainieren** (`loadHints`): in 2 der letzten 3 Tage < 6 h Schlaf, **oder** an 2 der letzten 3 Tage HRV < 57 ms **und** gleichzeitig Ruhepuls > 67.
Kein Garmin-„Überbelastung“-Alarm – in Phase 1 zählt die Knie-Ampel.

**Steigerungsvorschlag** (`progress.js`): Die letzten 2 Einheiten einer Übung (nach der letzten Steigerung) haben alle Soll-Sätze am oberen Ende
geschafft, Knie-Schmerz in der Übung ≤ 2, Ampel an beiden Tagen grün → „+2,5–5 kg oder schwierigere Variante“. Übernehmen oder „Diese Woche nicht“;
pro Übung höchstens ein Vorschlag pro Woche.

**Keine erfundenen Werte**: Leere Felder bleiben leer, werden in Diagrammen nicht gezeichnet und in Durchschnitten nicht mitgezählt.

Schwellen und Ausgangswerte stehen oben in `logic.js` (`BASELINE`, `THRESH`) und lassen sich dort anpassen.

## Projektstruktur

```
comeback-tracker/          (alles in einer Ebene, keine Unterordner)
├─ index.html              App-Gerüst + Tab-Leiste
├─ manifest.webmanifest    PWA-Infos (Name, Icons)
├─ sw.js                   Service Worker (offline)
├─ serve.mjs               Mini-Server zum lokalen Testen
├─ app.css                 Styles (Dark/Light, Neon-Akzente, mobil)
├─ icon-*.png              App-Icons
├─ app.js                  Start + Router
├─ glance.js               „Auf einen Blick“ auf Heute (Ringe, Kacheln, Serien, Workouts)
├─ trainstats.js           Volumen, Bestleistungen, Übungshistorie, Wochenvergleich, Cardio, Kalender
├─ workouts.js             Trainingsarten (Kraft, Cardio, HIIT, Stretching), Liste mit Status, Sheet „Training starten“
├─ share.js                „Tag an Claude schicken“ (Text + Fotos teilen / kopieren)
├─ knee.js                 Reha-Seite: Knie-Verlauf, Physio-Termine, Freigaben laut Physio
├─ insights.js             Tagesform-Score, Zeiträume, persönliche Referenz, Trend, Einflussfaktoren, Insights (reine Funktionen)
├─ tests.html / tests.js   Tests der Berechnungen (im Browser öffnen, speichert nichts)
├─ TESTBERICHT.md          Ergebnis des Gesamttests (Abläufe, Leistung, Barrierefreiheit, Grenzen)
├─ db.js                   IndexedDB-Zugriff
├─ store.js                Daten im Speicher + Speichern
├─ logic.js                Ampel, Hinweise, Vorlagen, Phasen, Profil
├─ progress.js             Letzte Werte, Steigerungsvorschläge
├─ charts.js               SVG-Diagramme (Linie mit Normalbereich, Balken, Streudiagramm, Mini-Verlauf, synchronisierter Cursor)
├─ reports.js              Berichte, Export/Import, Spalten-Erkennung für Tageswerte-CSV
├─ healthimport.js         Import Apple Health / Garmin / CSV, Herkunft, Duplikat-Schutz
├─ plan.js                 Trainingsplan mit Datum: Text prüfen, anzeigen, verschieben
├─ garminlink.js           Garmin-Abgleich über Claude: Frage erstellen, Antwort streng prüfen
├─ calendar.js             Trainingskalender (Monat/Woche, Tages-Detail, Ruhetage)
├─ backup.js               Backup mit Prüfsumme, Prüfung, Verschlüsselung, sichere Wiederherstellung, Erinnerung
├─ correlate.js            „Zusammenhänge“: Rangkorrelation, Wertepaare (auch Folgetag), Ernährung vs. Training
├─ timeline.js             Gemeinsame Zeitachse mit synchronisierten Diagrammen
├─ proxy-worker.js         Vorlage für den optionalen Cloudflare-Proxy (wird von der App nicht geladen)
├─ PLAN-PERFORMANCE.md     Umsetzungsplan des Performance-Updates (v19)
├─ zip.js                  ZIP-Leser (Streaming, lokal) für Export-Dateien
├─ ai.js                   Nährwert-Schätzung über die Claude API
├─ theme.js                Design (hell/dunkel) vor dem Laden setzen (statt Inline-Skript, wegen CSP)
├─ validate.js             Zentrale Eingabeprüfung: Grenzwerte, Schutz vor Prototype Pollution, Bildformate
├─ crypto.js               Verschlüsselungs-Bausteine (AES-GCM, PBKDF2, Wiederherstellungscode)
├─ vault.js                Datentresor: einschalten, entsperren, sperren, Passwort/Code, ausschalten
├─ wipe.js                 „Alle Daten löschen“
├─ SECURITY-AUDIT.md       Sicherheitsbericht (Befunde, Header, Entscheidungen, Restrisiken)
└─ Bildschirme:            today, training, nutrition, dashboard, phases, week, more, common (.js)
```

**Erweitern** – Beispiele:
- Neue Phase-Kriterien (Lauf-Geh-Intervalle, Sprung-, Sprinttests): direkt in der App unter *Phasen → Bearbeiten*, oder Standardwerte in `DEFAULT_PHASES`.
- Neue Trainingsart: in der App *Training → Vorlagen bearbeiten → + Kraft-/Ausdauer-Vorlage*.
- Neue Aktivität für den Tages-Check: Liste `ACTIVITIES` in `logic.js`.
- Neue Ansicht: neue Datei anlegen, Route in `app.js` eintragen, Datei in `sw.js → ASSETS` ergänzen.

## Trainingsplan mit Datum

Unter *Training → Trainingsplan* (`#/plan`) fügst du einen Plan ein, den Claude in einem festen Format ausgibt. Die passende Frage kopierst du dort unter *Neuen Plan von Claude holen*. Die App prüft jede Zeile, zeigt eine Vorschau und übernimmt den Plan ganz oder gar nicht.

- Im Zeitraum des Plans gelten seine Termine, davor und danach die festen Wochentage der Trainings.
- Kalender, Wochenplan, Heute und Trainings-Liste zeigen die Einheiten, Pausentage inklusive. Einheiten lassen sich im Kalender verschieben, auch verpasste.
- Beim Start stehen Sätze, Wiederholungen, Gewicht, Pause und Hinweis des Tages dabei. Eingetragen wird nur, was du selbst einträgst oder mit *Planwerte eintragen* übernimmst.
- Übungen, die in der gleichnamigen Vorlage fehlen, kommen beim Übernehmen dazu. Entfernt oder geändert wird dort nichts.
- Solange der Plan läuft, pausieren die automatischen Steigerungsvorschläge in der Trainings-Übersicht.
- Der Plan liegt nur auf dem Gerät und im Backup, nicht in diesem Repository.
## Garmin über Claude abgleichen

*Mehr → Garmin abgleichen & Gesundheitsdaten importieren*. Voraussetzung: Der Garmin-Konnektor ist in deinem Claude-Konto verbunden.

1. Zeitraum wählen (7, 14, 28 Tage oder **Alles**; vorgeschlagen wird, was den letzten Abgleich abdeckt) → **Frage kopieren**.
2. In einem neuen Claude-Chat einfügen. Claude holt die Werte und antwortet mit einem Codeblock.
3. Codeblock kopieren → in der App **Antwort einfügen** → Vorschau prüfen → übernehmen.

- Übernommen werden Ruhepuls, HRV, Sleep Score, Schlafdauer, Stress, Body Battery (Höchstwert), Schritte, VO₂max, aktive Minuten und Aktivitäten.
- Für **heute** fehlen Schritte, Stress, Body Battery und aktive Minuten, weil der Tag noch läuft. Der nächste Abgleich ergänzt sie.
- **Alles** ist für den ersten Abgleich gedacht: alle Garmin-Daten seit Beginn der Aufzeichnung. Claude ruft dafür jeden Tag einzeln ab, das dauert einige Minuten. Kommt nicht alles auf einmal, wiederholen: leere Felder werden ergänzt. Mehrere Codeblöcke einzeln einfügen.
- Unmögliche oder mehrdeutige Angaben werden weggelassen und gezählt, nie geraten. Passen die Spalten nicht, wird nichts übernommen.
- Es gelten dieselben Regeln wie unten: deine eigenen Werte bleiben, nichts wird doppelt angelegt.
- **Datenschutz:** Die Werte laufen über dein Claude-Konto (Anthropic) und den Konnektor. Die App selbst sendet nichts; in der Frage steht nur der Zeitraum.
- **Warum nicht automatisch?** Der Konnektor gehört zu deinem Claude-Konto, nicht zu dieser Webseite. Ein eigener Server mit deinen Garmin-Zugangsdaten wäre ein Sicherheitsrisiko.

## Gesundheitsdaten importieren (Apple Health, Garmin, CSV)

*Mehr → Gesundheitsdaten importieren* (`#/import`). Die Datei wird **nur auf dem Gerät gelesen**, nichts wird hochgeladen.

| Quelle | So exportieren | Was übernommen wird |
| --- | --- | --- |
| **Apple Health** | Health-App → Profilbild → „Alle Gesundheitsdaten exportieren“ → In Dateien sichern → `export.zip` wählen | Ruhepuls, HRV (SDNN), VO₂max, Schlafdauer, Schritte, Trainingsminuten, Workouts |
| **Garmin – Datenexport** | Garmin-Konto → Datenverwaltung → „Daten exportieren“ (Link per E-Mail) → ZIP wählen | Ruhepuls, HRV, VO₂max, Schlafdauer, Sleep Score, Stress, Body Battery (Höchstwert), Schritte, Intensitätsminuten, Aktivitäten |
| **Garmin – Aktivitäten-CSV** | connect.garmin.com → Aktivitäten → „CSV exportieren“ | Aktivitäten (Art, Dauer, Distanz, Ø Puls, kcal) |
| **Tageswerte-CSV** | Berichte in Garmin Connect (Web) oder eigener Kurzbefehl, auch als Text einfügbar | Spalten werden an der Überschrift erkannt (deutsch/englisch) |

Regeln:
- **Leere Felder werden gefüllt, deine eigenen Werte nie überschrieben.** Vor dem Übernehmen zeigt eine Vorschau pro Wert: neu / aktualisiert / gleich / deine bleiben / andere Quelle.
- Importierte Werte merken sich ihre Herkunft (`day.src`) und sind auf *Heute* mit „Apple“/„Garmin“ markiert. Änderst du einen, wird er zu deinem eigenen Wert.
- „Früher importierte Werte aktualisieren“ ersetzt nur Werte **derselben Quelle** – Garmin überschreibt keine Apple-Werte und umgekehrt.
- Aktivitäten landen als **„Aufgezeichnet“** beim Tag (mit ID, ein zweiter Import legt nichts doppelt an) – nicht automatisch als Training. Mit *Als Training übernehmen* wird daraus eine Einheit; liegt am selben Tag schon ein eigenes Training, weist die Vorschau darauf hin.
- Schritte/Trainingsminuten von iPhone **und** Uhr werden nicht addiert: pro Tag zählt die Quelle mit dem höheren Wert. Schlaf zählt zum Aufwach-Tag, nur echte Schlafphasen („Im Bett“ zählt nicht).
- Apple misst HRV als **SDNN**, Garmin als nächtlichen RMSSD-Durchschnitt. Die Werte sind nicht vergleichbar; Apple-HRV wird deshalb getrennt gespeichert und fließt nicht in Ampel-Hinweise oder Tagesform ein.
- *Alle importierten Daten entfernen* löscht nur Importiertes; eigene Einträge bleiben.

**Grenzen (ehrlich):** Ein automatischer Hintergrund-Abgleich ist nicht möglich. Eine Web-App darf HealthKit nicht lesen (nur native iOS-Apps), und Garmins
Health-/Activity-API ist nur für zugelassene Firmen mit eigenem Server freigegeben. Das Format des Garmin-Datenexports ist nicht offiziell dokumentiert;
die App liest es tolerant, die Vorschau zeigt, was erkannt wurde. Große Apple-Exporte werden gestreamt gelesen (ZIP-Entpacken braucht iOS 16.4 oder neuer;
sonst die ZIP in der Dateien-App entpacken und `export.xml` wählen).
