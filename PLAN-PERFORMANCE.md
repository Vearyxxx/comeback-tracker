# Umsetzungsplan – Performance Intelligence Update (v19)

Stand: 09.12.2026. Grundlage: Analyse von `insights.js`, `dashboard.js`, `glance.js`, `charts.js`, `ai.js`, `nutrition.js`, `tests.js`.

## Was es schon gibt (wird wiederverwendet, nicht neu gebaut)

| Vorhanden | Ort | Nutzung im Update |
|---|---|---|
| `personalBase()` – Median der letzten 28 Tage, sonst fester Ausgangswert | insights.js | Grundlage der persönlichen Referenzwerte |
| `formScore()` mit Teilwerten und Gewichten | insights.js | Score-Verlauf und Einflussfaktoren |
| `periodStats()` / `compareWindow()` – Vergleich 7/30/90 | insights.js | bleibt; Referenzkarte nutzt dieselben Mittelwerte |
| `insights()` – automatische Erkenntnisse | insights.js | wird **erweitert** (neue Pflichtfelder), nicht ersetzt |
| `lineChart()` / `barChart()` mit Tooltip | charts.js | erweitert um Normalbereich, Streudiagramm und synchronen Cursor |
| Kachel-Editor „Anpassen“ (an/aus, ↑↓) | glance.js | wird zu einem allgemeinen Sortier-Dialog verallgemeinert und für das Dashboard mitbenutzt |
| `dayTotals()` – Ernährung pro Tag | nutrition.js | Datenquelle für Zusammenhänge und Zeitachse |
| `S.meta` (Backup-fähig) | store.js | speichert die persönliche Dashboard-Ansicht |

## 1. Erweiterte Performance-Analyse (dashboard.js + insights.js)

Neue reine Funktionen in **insights.js**:

- `personalRef(days, key, today, win = 60)` → `{ median, lo, hi, n, source }`: persönlicher Normalbereich = Median und mittlere 50 % (25.–75. Perzentil) der letzten 60 Tage, mindestens 14 Werte. Sonst Rückfall auf `personalBase` bzw. den festen Ausgangswert, **sichtbar gekennzeichnet**.
- `trend(days, key, today, n = 90)` → `{ perMonth, n, r2, reliable }`: lineare Regression über die erfassten Tage. „Zuverlässig“ erst ab 20 Werten über mindestens 45 Tage.
- `dataQuality(days, key, today, n = 30)` → `{ n, share, level: 'gut' | 'lückenhaft' | 'zu wenig' }`.
- `scoreDrivers(days, today)` → Teilwerte des Tagesform-Scores, deren Beitrag in den letzten 7 Tagen am stärksten vom eigenen 28-Tage-Schnitt abweicht (positiv und negativ), jeweils mit n.

Neu auf der Seite **Verlauf**:

- Karte **„Persönliche Referenzwerte“**: HRV, Ruhepuls, Schlaf und Tagesform. Pro Wert: dein Normalbereich, heute, Ø 7/30/90 Tage, Trend pro Monat, Datenlage.
- Karte **„Was deine Tagesform bewegt“**: wichtigste Einflussfaktoren (aus `scoreDrivers`).
- Bestehende HRV-/Ruhepuls-Diagramme zeigen den **persönlichen Normalbereich als Band** statt nur der festen Linie.
- Der Tagesform-Verlauf bleibt als Diagramm (gibt es schon) und bekommt den Normalbereich dazu.

## 2. Zusammenhänge (neu: `correlate.js`, Seite `#/zusammenhaenge`)

Reine Funktionen: `pairs()`, `spearman()`, `strength()`, `correlations(days, sessions, nutritionOf, today, n)`.

| Paar | Methode |
|---|---|
| Schlaf ↔ HRV (gleicher Morgen) | Rangkorrelation (Spearman), robust gegen Ausreißer |
| Schlaf ↔ Ruhepuls | Spearman |
| Schlaf ↔ Befinden | Spearman |
| Trainingsminuten (Tag) ↔ HRV / Ruhepuls am **Folgetag** | Spearman |
| Trainingsminuten (Tag) ↔ Knie-Schmerz am Folgetag | Spearman |
| Ernährung ↔ Training | Gruppenvergleich: Ø Eiweiß/kcal an Trainingstagen vs. trainingsfreien Tagen (nur Tage mit Mahlzeiten) |

Regeln:
- Angezeigt erst ab **14 Wertepaaren**, sonst „Noch zu wenig Daten (x von 14)“.
- Stärke in Worten (kaum / schwach / mittel / deutlich), dazu n und Zeitraum.
- Jede Karte trägt fest den Satz: „Ein Zusammenhang zeigt nur, dass zwei Werte gemeinsam schwanken – nicht, dass das eine das andere verursacht.“
- Streudiagramm pro Paar (neu `scatterChart()` in charts.js).

## 3. Gemeinsame Zeitachse (neu: `timeline.js`, Seite `#/zeitachse`)

- Zeitraum: 14 / 30 / 90 / 180 Tage.
- Messwerte ein-/ausblenden (Chips): Schlaf, HRV, Ruhepuls, Training, Cardio, Knie-Schmerz, Befinden, Eiweiß, kcal, Physio. Auswahl wird gespeichert.
- Alle Diagramme teilen dieselbe Datumsachse. **Synchroner Cursor**: Antippen/Ziehen in einem Diagramm zeigt denselben Tag in allen (Erweiterung des vorhandenen Tooltips in charts.js, Gruppe per `data-sync`).
- Physio-Termine als Markierungen in einer Ereignisleiste.

## 4. Bessere Performance Insights (insights.js)

Jede Erkenntnis bekommt die Pflichtfelder
`title, change, period, n, reference, text (Interpretation), uncertainty` – zusätzlich bleiben `tone, icon, basis` (Abwärtskompatibilität).
Unsicherheit wird **automatisch** formuliert: wenige Werte, Lücken, nur fester Ausgangswert statt eigener Basis, Veränderung im Bereich normaler Tagesschwankung.
Keine Diagnosen; Formulierungen wie „kann“, „passt oft zu“, nie „du hast“.

## 5. Dashboard-Personalisierung

- `openOrderEditor()` (verallgemeinerter Kachel-Dialog aus glance.js) für die Karten der Seite Verlauf: **sortieren, ein-/ausblenden**.
- **Favoriten**: bis zu 4 Messwerte oben auf der Verlauf-Seite, mit aktuellem Wert, Normalbereich und Mini-Verlauf.
- Speicherung in `S.meta.dashLayout = { order, hidden, favs }` → ist im Backup enthalten.
- Mobile: Karten einspaltig, Favoriten zweispaltig.

## 6. Technische Sicherheit (API-Schlüssel)

Befund: Der Schlüssel liegt im Klartext in IndexedDB und wird direkt an api.anthropic.com gesendet (`anthropic-dangerous-direct-browser-access`). Er ist nicht im Backup (getestet).

Lösung (optional, Standard bleibt unverändert):
- `proxy/worker.js`: Cloudflare-Worker als Vermittler. Der echte Schlüssel liegt nur als Secret im Worker. Die App sendet ein eigenes App-Token. Der Worker prüft Herkunft (nur deine GitHub-Pages-Adresse), Token, Größe und erlaubt **nur** den Messages-Endpunkt mit festem Modell.
- ai.js: wenn Proxy-Adresse + Token hinterlegt → über den Proxy, sonst wie bisher.
- Proxy-Adresse und Token sind Geräte-Einstellungen → **nie im Backup**.
- Gesundheitsdaten verlassen das Gerät weiterhin nur bei der ausdrücklich gestarteten Nährwert-Schätzung (Foto + Beschreibung).
- Grenze: Den Worker kann die App nicht selbst anlegen; dafür braucht es ein (kostenloses) Cloudflare-Konto. Anleitung in `README.md`.

## 7. Qualität

- IndexedDB-Version bleibt 4 (keine neuen Stores nötig) → bestehende Daten unberührt.
- Neue Tests: Referenzbereich, Trend, Datenlage, Einflussfaktoren, Spearman (bekannte Werte), Mindestanzahl, Folgetag-Verschiebung, Gruppenvergleich, Insight-Pflichtfelder, synchroner Cursor (Markup), Proxy-Daten nie im Backup.
- `sw.js` → v19 mit `correlate.js` und `timeline.js` in der Offline-Liste.
- Mobil (375 px), iPad, helles Design und Offline prüfen.

## Reihenfolge

1. Analysefunktionen + Tests (insights.js)
2. Verlauf: Referenzwerte, Einflussfaktoren, Normalbereich in Diagrammen
3. Insights mit Pflichtfeldern
4. Zusammenhänge
5. Zeitachse mit synchronem Cursor
6. Personalisierung
7. Proxy-Option
8. Tests, Mobil-Prüfung, Doku, v19
