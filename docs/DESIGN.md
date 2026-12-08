# Hort – Designspezifikation (Entwurf v1)

Stand: 5. Dezember 2026

Dieses Dokument beschreibt den aktuellen Designentwurf von Hort: Gestaltungsprinzipien, Design-Tokens, die vier Screens und die wiederkehrenden Komponenten. Es dient als Vorlage für die Umsetzung mit Claude Code.

- Online-Entwurf: https://claude.ai/artifact/EMcb286H8ki9JKsjo2sbJx (nur mit eigenem claude.ai-Konto sichtbar)
- Quelltexte der Screens als Referenz: `docs/design/*.dc.html` (HTML mit Inline-Styles; alle exakten Werte stehen dort). Hinweis: Die Dateien nutzen eine Vorlagensyntax des Design-Editors (`{{…}}`, `<sc-for>`, `<sc-if>`) und laufen nicht direkt im Browser. Sie sind Referenz für Layout, Werte und Texte, kein Code zum Übernehmen.

## 1. Überblick

| Screen             | Datei             | Zweck                                                                                                       | Erreichbar über                          |
| ------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **Cockpit**        | `Main.dc.html`    | Tägliche Startseite: häufig genutzte Links in Tabs und Gruppen, dazu Wiederentdecken und Aufräum-Vorschläge | Logo, Hauptnavigation, neuer Browser-Tab |
| **Bibliothek**     | `Library.dc.html` | Alle gespeicherten Links mit Sammlungen, smarten Listen, Tags und Filtern                                   | Hauptnavigation „Bibliothek“             |
| **Lesemodus**      | `Reader.dc.html`  | Archivierte Seite in Ruhe lesen, markieren, notieren                                                        | Leseliste, „Jetzt lesen“, Suchtreffer    |
| **Suche (Strg+K)** | `Palette.dc.html` | Eine Suchleiste für Titel, Volltext und Bedeutung, dazu Befehle                                             | Suchfeld in jedem Screen, Tastenkürzel   |

Alle Screens sind responsive Seiten (Referenzbreite 1440 px). Seitenleisten und Spalten brechen auf schmalen Bildschirmen um.

## 2. Gestaltungsprinzipien

- **Freundlich statt technisch.** Warmer, papierartiger Hintergrund statt kaltem Weiß, großzügige Rundungen, viel Weißraum.
- **Eine Hauptfarbe, ein Akzent.** Petrol für Aktionen und aktive Zustände; Bernstein für alles rund ums Wiederentdecken und Markieren.
- **Hort schlägt vor, du entscheidest.** KI- und Automatik-Vorschläge sind sichtbar als Vorschlag gekennzeichnet (gestrichelt, eigene Farbe) und werden erst durch Bestätigung wirksam.
- **Transparenz.** Jeder Suchtreffer zeigt, wie er gefunden wurde (Titel, Volltext, Bedeutung). KI-Inhalte zeigen, wo sie berechnet wurden („lokal · Ollama“).
- **Tastatur zuerst.** Strg+K öffnet Suche und Befehle von überall; Tastenkürzel stehen direkt an den Befehlen.
- **Nichts geht verloren.** Archivkopien sind sichtbar markiert; defekte Links öffnen automatisch die Archivkopie.

## 3. Design-Tokens

### 3.1 Farben

**Flächen und Text**

| Token            | Wert    | Verwendung                                           |
| ---------------- | ------- | ---------------------------------------------------- |
| `bg`             | #F6F4EF | Seitenhintergrund (warmes Papier)                    |
| `bg-reader`      | #FBFAF7 | Hintergrund im Lesemodus                             |
| `surface`        | #FFFFFF | Karten, Kopfleiste, Seitenleiste, Dialoge            |
| `surface-muted`  | #EDEAE2 | Segment-Umschalter, Tag-Chips, neutrale Icon-Kacheln |
| `border`         | #E7E3DA | Rahmen von Karten, Feldern, Buttons                  |
| `divider`        | #EDEAE2 | Trennlinien in Dialogen                              |
| `text`           | #1D1C1A | Haupttext, dunkler Button                            |
| `text-secondary` | #4A4740 | Navigation, Button-Texte                             |
| `text-muted`     | #6B675F | Metadaten, Hinweise, Zähler                          |
| `overlay`        | #8F8B83 | Abgedunkelter Hintergrund hinter der Suche           |

**Markenfarben**

| Token                          | Wert              | Verwendung                                                                                              |
| ------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------- |
| `primary`                      | #0E7C6B           | Primärbutton „Speichern“, Logo, Lesefortschritt, aktive Rahmen                                          |
| `primary-soft` / `primary-ink` | #DDF1EC / #0B5F52 | Aktiver Navigationspunkt, Badges „neu“ und „archiviert“, Treffer-Art „Titel“                            |
| `accent`                       | #F2B33D           | Punkt im Logo                                                                                           |
| `accent-soft` / `accent-ink`   | #FDF1D6 / #7A5410 | Karte „Heute vor einem Jahr“, Treffer-Art „Volltext“, Avatar, Zitat im Lesemodus                        |
| `highlight`                    | #FBE3A6           | Textmarkierung im Lesemodus                                                                             |
| `ai-soft` / `ai-ink`           | #ECE8FB / #4C3BA0 | KI-Kennzeichnung, Treffer-Art „Bedeutung“; KI-Vorschlag-Chip mit #F4F1FD und gestricheltem Rand #7C6BD6 |
| `warn-soft` / `warn-ink`       | #FCE6DA / #8A3B12 | Badge „Archiv“ bei defektem Link, Hinweis auf Duplikate                                                 |
| `info-soft` / `info-ink`       | #E3EEF9 / #1F4F80 | Favicon-Kacheln, Sammlungsfarbe                                                                         |
| `success`                      | #1F9D55           | Statuspunkt der Link-Prüfung                                                                            |

**Gruppen- und Tab-Farben** (als 10-px-Punkt vor dem Namen): #0E7C6B, #E8A33D, #7C6BD6, #E86A4A, #3B82C4, #8E887C.

### 3.2 Typografie

Schriften von Google Fonts (für Self-Hosting lokal einbinden, z. B. über Fontsource – keine Requests an Google aus dem Client).

| Rolle             | Schrift             | Größe / Gewicht                                | Einsatz                                                     |
| ----------------- | ------------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| Display           | Bricolage Grotesque | 36–40 px / 700, Laufweite −0,02 em             | Seitenüberschriften (Cockpit 36, Bibliothek 30, Artikel 40) |
| Überschrift Karte | Bricolage Grotesque | 20 px / 700                                    | Hervorgehobene Karten (z. B. „Heute vor einem Jahr“)        |
| Logo              | Bricolage Grotesque | 21–22 px / 700, Kleinschreibung „hort“         | Kopfleiste, Seitenleiste                                    |
| Text              | Inter               | 14–15 px / 400–500                             | Linktitel, Navigation, Buttons                              |
| Abschnittstitel   | Inter               | 15 px / 600                                    | Gruppen- und Kartenköpfe                                    |
| Metadaten         | Inter               | 12–13 px / 400                                 | Domain, Datum, Zähler                                       |
| Label             | Inter               | 12 px / 600, Großbuchstaben, Laufweite 0,06 em | „Smarte Listen“, „Treffer“, „Befehle“                       |
| Lesetext          | Literata            | 19 px / 400, Zeilenhöhe 1,7                    | Artikeltext im Lesemodus                                    |

### 3.3 Formen, Abstände, Icons

- **Radien:** Karten und Dialograhmen 18–22 px · Buttons und Felder 12 px · Favicon-Kacheln 9–10 px · Chips, Tabs und Badges voll gerundet (999 px).
- **Mindestgröße:** Klickflächen mindestens 44 px hoch (Buttons, Icon-Buttons, Avatar).
- **Abstände:** Kartenabstand 20 px · Seitenrand 32–40 px · Innenabstand Karten 18–20 px · Listenzeilen 8–10 px vertikal.
- **Schatten:** sparsam; nur aktiver Segment-Tab (1 px) und Suchdialog (0 24px 64px, 28 % Deckkraft).
- **Icons:** Linien-Icons, 2 px Strichstärke, 16–22 px, in der Textfarbe des Kontexts (z. B. Lucide).
- **Logo:** abgerundetes Quadrat (Radius 10 von 32) in Petrol mit weißem „H“-Zeichen und bernsteinfarbenem Mittelpunkt, daneben der Schriftzug „hort“.

## 4. Screens

### 4.1 Cockpit (`Main.dc.html`)

**Zweck:** Die Startseite für den Alltag – die Links, die man täglich braucht, mit einem Klick erreichbar.

**Aufbau**

- **Kopfleiste (weiß):** Logo · Hauptnavigation als Pillen (Cockpit, Bibliothek, Leseliste, Katalog) · breites Suchfeld „Suchen, öffnen oder Befehl eingeben …“ mit Hinweis „Strg K“ · Primärbutton „+ Speichern“ · Avatar.
- **Begrüßung:** „Guten Abend“ mit Statuszeile (neue Links, fällige Erinnerungen, Synchronisationsstatus).
- **Tab-Umschalter:** Segment-Leiste mit farbigem Punkt pro Tab (Beispiel: Alltag, Funk, Projekte, Lesen) und „+“ zum Anlegen.
- **Gruppenraster:** Karten in automatisch umbrechenden Spalten (mind. 260 px breit). Jede Karte: Farbpunkt, Gruppenname, Anzahl Links, Linkliste mit Favicon-Kachel (Anfangsbuchstabe auf getönter Fläche), Titel und Domain.
- **Badges in Linkzeilen:** „neu“ (Petrol) für frisch gespeicherte Links; „Archiv“ (Koralle) für nicht erreichbare Seiten – ein Klick öffnet die Archivkopie.
- **Rechte Spalte „Wiederentdecken“:**
  - Karte „Heute vor einem Jahr“ in Bernstein mit Titel, Speicherdatum, Lesezeit und den Aktionen „Jetzt lesen“ und „Später erinnern“.
  - Karte „Aufräum-Vorschläge“ mit Untertitel „Hort schlägt vor, du entscheidest.“ – z. B. lange nicht geöffnete Links in den Katalog, oft genutzte Links ins Cockpit, Duplikate zusammenführen; Button „Alle ansehen“.
  - Statuszeile der Link-Prüfung (grüner Punkt, Anzahl geprüfter und defekter Links).

**Interaktion:** Tabs wechseln per Klick; Linkzeilen sind vollständig klickbar; Suchfeld öffnet die Suche.

### 4.2 Bibliothek (`Library.dc.html`)

**Zweck:** Alles Gespeicherte finden, filtern und ordnen.

**Aufbau**

- **Seitenleiste (weiß):**
  - Hauptbereiche mit Zählern: Cockpit, Alle Links, Leseliste, Katalog, Papierkorb.
  - **Smarte Listen** mit Stern-Icon in Violett (gespeicherte Suchen, z. B. „GitHub, letzte 30 Tage“).
  - **Sammlungen** mit Farbpunkt und Anzahl.
  - **Tags** als Chips.
- **Kopf:** Seitentitel, Suchfeld „In 1.284 Links suchen …“, Ansichtsumschalter (Karten, Liste, Kompakt).
- **Filterleiste:** Pillen für Sortierung, Typ, Ungelesen und gestrichelte Pille „+ Filter“.
- **Kartenraster:** Karten mit farbigem Cover (Anfangsbuchstabe der Domain als Platzhalter für Vorschaubilder), Badge „archiviert“, Domain und Zeitangabe, Titel, Tags.
- **KI-Tag-Vorschlag:** gestrichelter violetter Chip mit „+“, Tooltip „KI-Vorschlag – zum Übernehmen klicken“.

**Interaktion:** Ansichtsumschalter mit gedrücktem Zustand; Navigation zurück ins Cockpit und in die Leseliste.

### 4.3 Lesemodus (`Reader.dc.html`)

**Zweck:** Ablenkungsfrei lesen, markieren und Wissen festhalten.

**Aufbau**

- **Kopfleiste:** Zurück zur Leseliste · Badge „Archivkopie vom …“ · Icon-Buttons Schriftgröße (Aa), Markieren, Erinnern · dunkler Button „Original öffnen“ · Lesefortschritt als Petrol-Linie am unteren Rand.
- **Artikelspalte (max. 680 px):** Metazeile (Domain, Lesezeit, Fortschritt in %), Titel in Bricolage Grotesque, Fließtext in Literata. Markierungen erscheinen bernsteinfarben hinterlegt.
- **Seitenspalte:**
  - **Markierungen:** Zitat der Markierung und Notizfeld „Deine Notiz“.
  - **Zusammenfassung:** Stichpunkte, gekennzeichnet mit Badge „lokal · Ollama“.
  - **Ähnlich in deinem Hort:** verwandte gespeicherte Links mit Favicon-Kachel.

### 4.4 Suche (Strg+K) (`Palette.dc.html`)

**Zweck:** Eine Suchleiste für alles – Links finden und Befehle ausführen.

**Aufbau**

- **Dialog** mittig über abgedunkeltem Hintergrund, max. 720 px breit, Radius 22 px.
- **Eingabezeile:** Lupe in Petrol, großes Suchfeld (19 px), Hinweis „Esc“.
- **Suchart-Umschalter:** Alles · Titel & Tags · Volltext · Nach Bedeutung.
- **Trefferliste** mit Trefferzahl (die Laufzeit, z. B. „23 ms“, steht im Tooltip): Favicon-Kachel, Titel, Ausschnitt oder Metadaten, rechts ein Badge mit der Treffer-Art – **Titel** (Petrol), **Volltext** (Bernstein), **Bedeutung** (Violett). Die aktive Zeile ist hinterlegt.
- **Befehle:** z. B. „Als smarte Liste speichern“ (Strg S) und „Frag deinen Hort: …“ (Tab).
- **Fußzeile:** Tastenhinweise (↑ ↓ auswählen, Enter öffnen, Strg Enter Archivkopie) und Suchoperatoren (tag: site: in: is:unread).

## 5. Komponenten-Inventar

| Komponente         | Beschreibung                                                                                                           | Varianten                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Favicon-Kachel     | Quadrat 28–36 px, Radius 8–10 px, Anfangsbuchstabe auf getönter Fläche (später echtes Favicon, Buchstabe als Fallback) | 6 Tönungen (Petrol, Bernstein, Koralle, Violett, Blau, Stein)         |
| Gruppen-Karte      | Weiße Karte mit Farbpunkt, Titel, Zähler, Linkliste                                                                    | –                                                                     |
| Link-Karte         | Cover, Metazeile, Titel, Tags                                                                                          | mit/ohne Badge „archiviert“, mit/ohne KI-Vorschlag                    |
| Segment-Umschalter | Graue Leiste, aktives Segment weiß mit Schatten                                                                        | Tabs mit Farbpunkt, Ansichten, Suchart (als Pillen)                   |
| Navigation-Pille   | Voll gerundet, aktiv in `primary-soft`                                                                                 | Kopfleiste, Seitenleiste                                              |
| Button             | Höhe 44 px, Radius 12 px                                                                                               | Primär (Petrol), Dunkel (Text), Sekundär (Rahmen), Icon-Button, Ghost |
| Chip / Tag         | Voll gerundet, `surface-muted`                                                                                         | Tag, Filter, gestrichelter Filter, KI-Vorschlag (violett gestrichelt) |
| Badge              | Klein, 11–12 px, 600                                                                                                   | neu, Archiv, archiviert, Archivkopie, lokal · Ollama, Treffer-Art     |
| Suchfeld-Button    | Sieht aus wie ein Feld, öffnet die Suche                                                                               | mit Tastenhinweis                                                     |
| Hinweiskarte       | Getönte Karte mit Label, Titel, Aktionen                                                                               | Wiederentdecken (Bernstein)                                           |
| Vorschlagsliste    | Icon-Kachel, Text mit fett gesetzter Aktion                                                                            | Katalog, Cockpit, Duplikate                                           |

## 6. Barrierefreiheit im Entwurf

- Echte Bedienelemente: Buttons, Links, Eingabefeld und Textfeld mit Label; Tabs mit `role="tab"` und `aria-selected`, Umschalter mit `aria-pressed`.
- Icon-only-Buttons haben `aria-label` (Konto, Schriftgröße, Markieren, Erinnern, Tab hinzufügen); dekorative Icons sind `aria-hidden`.
- Farbige Texte stehen auf passend hellen Flächen (z. B. #0B5F52 auf #DDF1EC), damit der Kontrast für kleine Schrift reicht.
- Treffer-Arten und Status sind zusätzlich zur Farbe immer mit Text beschriftet.
- Klickflächen mindestens 44 px.

## 7. Noch nicht im Entwurf

Diese Screens und Zustände fehlen noch und sollten vor oder während Phase 1 ergänzt werden:

- Mobile Ansichten (Cockpit, Teilen-Menü / Share-Target)
- Dunkler Modus (Token-Satz für dunkle Flächen)
- Browser-Erweiterung: Popup zum Speichern
- Leere Zustände (erstes Öffnen, leere Sammlung, keine Treffer) und Onboarding mit Import
- Einstellungen (KI-Anbieter, Archivierung, Export, Konto)
- Listen- und Kompaktansicht der Bibliothek
- Detail-/Bearbeiten-Ansicht eines Links
- Fehler- und Ladezustände
