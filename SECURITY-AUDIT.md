# Sicherheitsbericht Comeback-Tracker

Stand: 09.12.2026, App-Version v19 (vor den Korrekturen) → v20 (nach den Korrekturen, siehe Abschnitt 4).
Geprüft: alle 33 JavaScript-Dateien, `index.html`, `tests.html`, `app.css`, `sw.js`, `manifest.webmanifest`,
`serve.mjs`, `proxy-worker.js`, das öffentliche Repository (Dateiliste über die GitHub-API) und die
HTTP-Antwort von GitHub Pages.

## 1. Architektur in Kürze

| Teil | Umsetzung | Sicherheitsrelevanz |
|---|---|---|
| Hosting | GitHub Pages, nur statische Dateien | Keine eigenen HTTP-Header möglich |
| Code | Vanilla ES-Module, kein Build, **keine externen Bibliotheken, kein CDN, keine Tracker** | Keine Abhängigkeiten mit bekannten Sicherheitslücken (CVE) |
| Daten | IndexedDB `comeback-tracker` (10 Stores), alles beim Start in den Speicher geladen | Gesundheitsdaten bis v19 **unverschlüsselt** |
| localStorage | nur `theme` und `calHidden` (Anzeige-Einstellungen) | keine Gesundheitsdaten |
| Netzwerk | nur die optionale Nährwert-Schätzung (`api.anthropic.com` oder eigener Proxy) | Foto + Beschreibung einer Mahlzeit, sonst nichts |
| Offline | Service Worker, Cache `comeback-vNN` mit den App-Dateien | keine Nutzerdaten im Cache |
| Backup | JSON mit SHA-256-Prüfsumme, optional AES-256-GCM | Import ist die wichtigste Angriffsfläche |

## 2. Prüfmethoden

- **Gezielter XSS-Test im Browser:** Jedes Textfeld aller Datenarten (Trainingsnamen, Übungen, Notizen,
  Mahlzeiten, KI-Posten, Physio-Einträge, Kategorien, Profil) wurde mit Schadcode
  (`"'><img src=x onerror=…><svg onload=…>`) gefüllt und über das Backup eingespielt. Danach wurden 24 Seiten
  aufgerufen und auf 11 Seiten alle Knöpfe, Dialoge und Detailansichten geöffnet.
  **Ergebnis: kein Code ausgeführt, kein eingeschleustes Element im DOM.**
  Die App setzt Nutzertext durchgängig mit `esc()` ein.
- **Quellcode-Suche** nach `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `document.write`, `eval`,
  `new Function`, Inline-Handlern, `href`/`src` aus Daten, `Object.assign`, `for…in`, localStorage, Konsolen-Ausgaben.
- **Secret-Scan** (Muster für Anthropic- und GitHub-Schlüssel, private Schlüssel, E-Mail-Adressen) im Projekt:
  nur ein offensichtlicher Test-Platzhalter in `tests.js`.
- **Repository:** Die Dateiliste des öffentlichen Repositorys stimmt mit dem Projekt überein. Es gibt keine
  `.github`-Workflows, keine Konfigurationsdateien und keine Datenexporte.
- **HTTP-Header** von GitHub Pages (Live-Abfrage): `Strict-Transport-Security: max-age=31556952` ist gesetzt.
  Es **fehlen** Content-Security-Policy, X-Content-Type-Options, X-Frame-Options/frame-ancestors,
  Referrer-Policy und Permissions-Policy.
- **Prototype Pollution:** `JSON.parse` erzeugt `__proto__` als eigene Eigenschaft. Die App kopiert mit Spread
  und `Object.fromEntries`, beide definieren nur Eigenschaften und verändern keinen Prototyp. Getestet: kein
  Durchschlag auf `Object.prototype`. Es gab aber keine Allowlist, unbekannte Felder wurden ungeprüft übernommen.

## 3. Gefundene Schwachstellen (priorisiert)

**Kritisch: keine.** Keine ausnutzbare XSS-Lücke, keine Geheimnisse im Repository, keine fremden Skripte.

### Hoch

**H1 – Gesundheitsdaten, API-Schlüssel und Proxy-Token liegen unverschlüsselt auf dem Gerät**
- Dateien: `db.js` (alle Stores), `store.js`, `nutrition.js` (Speichern von `aiKey`/`aiProxyToken` in `meta`).
- Art: fehlende Verschlüsselung ruhender Daten (CWE-311/312).
- Angriffsszenarien:
  - Jemand hat das entsperrte iPhone in der Hand.
  - Jemand liest ein unverschlüsseltes Geräte-Backup (Finder/iTunes ohne Backup-Passwort).
  - Eine künftige XSS-Lücke liest alles mit einem Aufruf aus.
  - Auch die Sicherheitskopie vor einer Wiederherstellung (Store `trash`) enthält den kompletten Datenbestand im Klartext.
- Lösung (umgesetzt): optionaler **Datentresor**.
  - Alle Datensätze aller Stores werden mit AES-256-GCM verschlüsselt, mit einem zufälligen Datenschlüssel.
  - Der Datenschlüssel ist mit einem aus dem Passwort abgeleiteten Schlüssel verpackt (PBKDF2-SHA256, 600 000 Runden).
  - Zusätzlich gibt es einen **Wiederherstellungscode**.
  - Die App sperrt beim Öffnen, nach Inaktivität und nach dem Wechsel in den Hintergrund.

**H2 – Keine Content Security Policy**
- Dateien: `index.html` (Inline-Skript), `app.js:106` (Inline-`onclick`), 9 Inline-`style`-Attribute in Templates.
- Art: fehlende Schutzschicht (Defense in Depth).
- Angriffsszenario: Ein künftiger Fehler beim Escapen würde sofort beliebigen Code ausführen. Dieser Code
  könnte alle Daten an einen beliebigen Server schicken.
- Lösung (umgesetzt): strikte CSP per `<meta>`:
  - `script-src 'self'` und `style-src 'self'`, ohne `unsafe-inline`.
  - `connect-src` nur zur eigenen Seite, zu `api.anthropic.com` und zu `*.workers.dev`.
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`.
  - Dafür wurden alle Inline-Skripte, -Handler und -Styles entfernt.

### Mittel

**M1 – Backup-Import ohne Schema-Allowlist und ohne Größengrenzen**
- Datei: `backup.js → validateBackup/restoreBackup`.
- Art: unzureichende Eingabevalidierung (CWE-20).
- Angriffsszenarien:
  - Eine manipulierte Sicherung übernimmt beliebige Zusatzfelder.
  - Strukturfehler bringen Ansichten zum Absturz, z. B. ein Training ohne `exercises`. Im Test war die Seite „Einheit bearbeiten“ nicht mehr nutzbar.
  - Riesige Texte oder tief verschachtelte Objekte blockieren das Gerät.
  - Feldnamen wie `__proto__` und `constructor` werden mitgeschleppt.
- Lösung (umgesetzt): neues Modul `validate.js`.
  - Zentrale Allowlist pro Datenart, Typprüfung, Längen- und Bereichsgrenzen.
  - Verbotene Schlüssel, Tiefen- und Mengenbegrenzung, Dateigröße max. 200 MB.
  - Unbekannte Felder werden verworfen und in der Vorschau gezählt.

**M2 – Fotos im Backup: jede `data:`-URL wurde akzeptiert**
- Datei: `backup.js:204` (Prüfung nur auf `startsWith('data:')`), `utils.js → dataUrlToBlob`.
- Art: unsicherer Inhaltstyp (CWE-434).
- Angriffsszenario:
  - Ein präpariertes Backup enthält ein „Foto“ vom Typ `image/svg+xml` mit Skript oder `text/html`.
  - Es wird als `blob:`-URL im Ursprung der App angezeigt.
  - Öffnet man es per „Bild in neuem Tab öffnen“, läuft das Skript mit Zugriff auf die Datenbank.
- Lösung (umgesetzt): Nur JPEG, PNG, WebP, GIF und HEIC sind erlaubt, mit Prüfung der Datei-Signatur (Magic Bytes).
  Das Dekodieren läuft ohne `fetch(data:)`.

**M3 – Kein vollständiges Löschen aller persönlichen Daten**
- Art: fehlende Datenschutzfunktion.
- Lösung (umgesetzt): *Mehr → Alle Daten löschen*. Mit doppelter Bestätigung (Wort „LÖSCHEN“ eintippen) löscht
  die App die IndexedDB, localStorage, sessionStorage, die App-Caches und den Service Worker und lädt dann neu.

**M4 – Gesundheitsdaten im iOS-App-Umschalter sichtbar, keine Sperre**
- Art: Informationsleck über den Bildschirm-Schnappschuss.
- Lösung (umgesetzt): Ein Sichtschutz deckt beim Wechsel in den Hintergrund den Inhalt ab. Bei aktivem Tresor
  sperrt die App nach einer einstellbaren Zeit.

**M5 – API-Schlüssel im Browser**
- Bereits dokumentiert, mit Proxy-Alternative (v19).
- Rest-Risiko: Ohne Tresor liegt der Schlüssel im Klartext.
- Lösung: Mit aktivem Tresor ist er verschlüsselt. Der Proxy bleibt die empfohlene Variante.

### Niedrig

**N1 – Defekter localStorage-Wert verhindert den App-Start**
- `calendar.js:96`: `JSON.parse(localStorage.getItem('calHidden'))` läuft beim Laden des Moduls. Ein ungültiger
  Wert bricht den Import aller Module ab, die App bleibt beim Ladebildschirm.
- Lösung (umgesetzt): abgesichertes Lesen mit Fallback.

**N2 – ZIP-Bombe beim Gesundheitsdaten-Import**
- `zip.js`/`healthimport.js`: Die im Archiv angegebene Größe wird geglaubt, die Garmin-JSON wird komplett entpackt.
- Folge: Speicher läuft voll, der Tab stürzt ab. Es gehen keine Daten verloren.
- Lösung (umgesetzt): Die entpackte Datenmenge wird beim Lesen gezählt und hart begrenzt.

**N3 – Persönliche Ausgangswerte im öffentlichen Code**
- `logic.js:7` `BASELINE` (Ø Ruhepuls, HRV, Schlaf usw.) sind deine Werte vom November 2026 und öffentlich lesbar.
- Geringes Risiko: keine Identität, nur Durchschnittswerte.
- Empfehlung, **nicht automatisch geändert**, weil sich sonst die Auswertung ändert: neutrale Standardwerte
  eintragen. Seit v19 nutzt die App ohnehin deinen persönlichen Normalbereich, sobald 14 Werte da sind.

**N4 – Test-Server lauscht im ganzen Netzwerk**
- `serve.mjs` hört auf alle Netzwerkadressen. Während des Testens sind die App-Dateien im WLAN abrufbar.
- Lösung (umgesetzt): nur noch `127.0.0.1`.

**N5 – Service Worker speichert jede gleiche-Herkunft-Antwort**
- Auch Dateien außerhalb der App (z. B. README) landen im Cache. Keine Nutzerdaten, aber unnötig.
- Lösung (umgesetzt): Nur App-Dateien aus der Liste und Seitenaufrufe werden gespeichert. Weiterleitungen und
  fremde Antworttypen werden nicht gespeichert.

**N6 – Bild-Adressen (`blob:`) werden in Trainingsansichten nicht freigegeben**
- Nur Speicherverbrauch, kein Sicherheitsrisiko. Nicht geändert.

## 4. HTTP-Header und GitHub Pages

| Header | Status bei GitHub Pages | Maßnahme |
|---|---|---|
| Strict-Transport-Security | gesetzt (1 Jahr); `github.io` steht zusätzlich auf der HSTS-Preload-Liste | nichts nötig |
| Content-Security-Policy | fehlt | `<meta http-equiv="Content-Security-Policy">` – wirkt im Browser für alle genutzten Direktiven |
| frame-ancestors / X-Frame-Options | fehlt, **per Meta nicht möglich** (Browser ignorieren `frame-ancestors` im Meta-Tag) | keine Meta-Attrappe. Folge: Die App ließe sich in fremde Seiten einbetten. In Safari bekommt ein eingebetteter Frame aber einen eigenen, leeren Speicher (Storage-Partitionierung), deine Daten sind darin nicht sichtbar |
| X-Content-Type-Options | fehlt, per Meta nicht möglich | GitHub liefert korrekte Content-Types; die App lädt keine fremden Inhalte |
| Referrer-Policy | fehlt als Header | `<meta name="referrer" content="no-referrer">` – diese Meta-Variante ist offiziell definiert und wirkt |
| Permissions-Policy | fehlt, per Meta nicht möglich | Die App fordert keine Berechtigungen an (kein Standort, kein Mikrofon, keine Kamera-API; Fotos nur über die normale Dateiauswahl) |

**Realistische Alternative für echte Header:** dieselben Dateien über Cloudflare Pages (kostenlos) mit einer
`_headers`-Datei veröffentlichen. Dort lassen sich alle oben genannten Header setzen. Wichtig: Eine neue
Adresse ist eine neue Herkunft mit **leerer Datenbank**. Vorher ein Backup machen und es auf der neuen Adresse
wiederherstellen.

## 5. Weitere Prüfpunkte ohne Befund

- **XSS:** keine Lücke gefunden (siehe Abschnitt 2). `innerHTML` wird weiter genutzt, aber durchgängig mit `esc()`.
  Ein Umbau aller Ansichten auf `createElement` hätte ein hohes Risiko, Funktionen zu beschädigen, und keinen
  messbaren Gewinn. Stattdessen sichern die CSP und ein automatischer XSS-Test diesen Stand ab.
- **Eigene HTML-Bereinigung:** nicht vorhanden und nicht nötig, weil nirgends Nutzer-HTML angezeigt wird.
- **URLs aus Daten:** Es werden keine `href`/`src` aus Nutzerdaten gebildet, außer `blob:`-Adressen eigener Fotos.
- **Daten in URLs:** Die Hash-Route enthält nur Datum oder Übungs-Kennung. Der Hash wird nie an einen Server gesendet.
- **Konsole:** Es werden nur Fehlermeldungen ausgegeben, keine Gesundheitsdaten.
- **Berechtigungen:** keine; die Zwischenablage nur nach Antippen; Dateien nur über die Dateiauswahl.
- **Externe Übertragung:** nur die freiwillige Nährwert-Schätzung (Foto + Beschreibung), erst nach Einrichtung durch dich.
- **Abhängigkeiten / CVEs:** keine Fremdbibliotheken. Eine Abhängigkeitsprüfung (z. B. `npm audit`) entfällt, es
  gibt kein `package.json`.

## 6. Verschlüsselung: Entscheidungen

- **Web Crypto API**, AES-256-GCM mit zufälligem 96-Bit-IV pro Datensatz (nie wiederverwendet), Authentifizierung durch GCM.
- **Schlüssel-Hierarchie:**
  - Ein zufälliger Datenschlüssel (DEK) verschlüsselt alle Daten.
  - Der DEK ist zweimal verpackt (AES-GCM): mit dem Passwort-Schlüssel (PBKDF2-SHA256, 600 000 Runden,
    16-Byte-Zufallssalz) und mit dem Wiederherstellungscode (128 Bit Zufall).
  - Passwort, Code und abgeleitete Schlüssel werden **nie gespeichert**. Im Speicher liegt der DEK nur als
    nicht exportierbarer `CryptoKey`.
- **Warum PBKDF2 und nicht Argon2:** Argon2 ist in Safari nicht eingebaut. Es bräuchte eine fremde
  WebAssembly-Bibliothek, und eigene Kryptografie ist ausgeschlossen. 600 000 Runden entsprechen der
  OWASP-Empfehlung für PBKDF2-SHA256.
- **Was unverschlüsselt bleibt:**
  - Die Schlüsselfelder der Datensätze (Datum, Woche, laufende Nummer, Name der Einstellung). IndexedDB braucht sie zum Sortieren.
  - Daraus ist ablesbar, **an welchen Tagen** es Einträge gibt, aber nicht was.
  - `theme` und `calHidden` im localStorage.
- **Wiederherstellung:** Wiederherstellungscode beim Einschalten (einmal angezeigt). Ohne Passwort **und** Code
  sind die Daten verloren; ein (verschlüsseltes) Backup bleibt die zweite Absicherung.
- **Ausschalten:** Mit Passwort werden alle Daten in einem Schritt entschlüsselt. Schlägt etwas fehl, bleibt der alte Stand erhalten.
- **Face ID / Passkeys (WebAuthn):**
  - Safari und Home-Bildschirm-Apps unterstützen Passkeys mit Face ID.
  - Eine reine WebAuthn-Anmeldung wäre aber nur eine **Bildschirm-Sperre ohne Verschlüsselung**: Die Daten
    blieben im Klartext und ließen sich am Schloss vorbei lesen.
  - Echte Entschlüsselung per Face ID bräuchte die PRF-Erweiterung (iOS 18+, iCloud-Schlüsselbund).
  - Weil alle Seiten unter `vearyxxx.github.io` dieselbe Passkey-Domain teilen, wird das **bewusst nicht
    eingebaut**. Es wäre erst mit eigener Domain sinnvoll.
  - Face ID wird also nicht vorausgesetzt. Entsperrt wird mit Passwort.

## 7. Verbleibende Risiken (nach v20)

1. **Ohne eingeschalteten Tresor** sind die Daten weiterhin unverschlüsselt. Der Tresor ist absichtlich optional,
   weil ein vergessenes Passwort ohne Code Datenverlust bedeutet.
2. **Entsperrte App:** Solange die App entsperrt ist, liegen die Daten im Speicher. Wer in dieser Zeit das
   entsperrte Telefon hat, sieht sie.
3. **Schadcode im Browser oder auf dem Gerät** (manipuliertes iOS, bösartige Erweiterung) kann das Passwort
   beim Eintippen mitlesen. Dagegen hilft keine Web-App.
4. **GitHub-Konto:** Wer dein GitHub-Konto übernimmt, kann veränderten Code ausliefern. Dieser Code könnte
   beim nächsten Entsperren das Passwort abgreifen. Gegenmaßnahme: Zwei-Faktor-Anmeldung bei GitHub.
5. **Fehlende Header**, die per Meta nicht gehen (frame-ancestors, nosniff, Permissions-Policy). Siehe Abschnitt 4.
6. **Proxy-Adressen außerhalb von `*.workers.dev`** blockiert die CSP. Eine eigene Domain müsste in
   `index.html` ergänzt werden.
7. **Speicherlöschung durch iOS:** Safari löscht Website-Daten nach 7 Tagen ohne Nutzung. Für Apps auf dem
   Home-Bildschirm gilt das nicht. Deshalb die App **immer vom Home-Bildschirm** öffnen und regelmäßig sichern.
8. **Nicht auf echtem iPhone getestet** – nur im Browser-Emulator. Siehe den Testplan in `TESTBERICHT.md`.
9. **Persönliche Ausgangswerte in `logic.js`** (`BASELINE`, Befund N3) sind weiterhin öffentlich im Repository.
   Nicht geändert, weil die Ampel-Logik sie braucht; bei Bedarf durch neutrale Werte ersetzen und die eigenen
   Werte in der App eintragen.
10. **Objekt-URLs für Fotos** (N6) werden nicht in jedem Fall freigegeben – nur ein Speicherthema, kein Datenleck.

## 8. Testergebnis

- **319 von 319 automatischen Tests** bestanden (`tests.html`), davon 74 neue Sicherheitstests. Details in `TESTBERICHT.md`.
- Tresor, Sperrbildschirm, Wiederherstellungscode, Passwortwechsel, Ausschalten, Löschen und Offline-Betrieb im Browser
  mit künstlichen Daten durchgespielt.
- Rückwärtskompatibilität: Datenbank wird beim ersten Start auf Version 5 gehoben (nur neuer Bereich `vault`,
  keine Daten verändert). Alte Backups (auch verschlüsselte mit 310 000 Runden) bleiben lesbar.
