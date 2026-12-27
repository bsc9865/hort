# Hort – Benutzerhandbuch

Dieses Handbuch ist für alle, die Hort im Alltag nutzen. Wie man einen Hort-Server einrichtet
und betreibt, steht im [Administrationshandbuch](admin-guide.de.md).
_English version: [user-guide.md](user-guide.md)._

Hort vereint vier Werkzeuge:

| Bereich        | Wofür                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------- |
| **Cockpit**    | Deine Startseite: die Links, die du täglich brauchst, in Tabs, Gruppen und Spalten.           |
| **Bibliothek** | Alles, was du je gespeichert hast – mit Tags, Sammlungen, Notizen, Suche und Katalog.         |
| **Archiv**     | Eine dauerhafte Kopie jeder Seite, eine aufgeräumte Leseansicht, Markierungen.                |
| **Finder**     | Eine Suche für alles – in der Web-App, in der Adresszeile des Browsers oder per Tastenkürzel. |

Alles lässt sich mit der Tastatur bedienen; <kbd>Strg</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd>
auf dem Mac) öffnet überall die Befehlspalette.

---

## Inhalt

1. [Erste Schritte](#1-erste-schritte)
2. [Speichern](#2-speichern)
3. [Das Cockpit](#3-das-cockpit)
4. [Die Bibliothek](#4-die-bibliothek)
5. [Finden](#5-finden)
6. [Archiv, Leseansicht und Markierungen](#6-archiv-leseansicht-und-markierungen)
7. [Die Bibliothek lebendig halten](#7-die-bibliothek-lebendig-halten)
8. [Regeln: automatisch aufräumen](#8-regeln-automatisch-aufräumen)
9. [Teilen](#9-teilen)
10. [KI-Funktionen (optional)](#10-ki-funktionen-optional)
11. [Die Browser-Erweiterung](#11-die-browser-erweiterung)
12. [Apps: Smartphone, Computer und offline](#12-apps-smartphone-computer-und-offline)
13. [Deine Daten: Import und Export](#13-deine-daten-import-und-export)
14. [Konto und Sicherheit](#14-konto-und-sicherheit)
15. [Tastenkürzel](#15-tastenkürzel)
16. [Fragen und Antworten](#16-fragen-und-antworten)

---

## 1. Erste Schritte

### Anmelden

Öffne die Adresse deines Hort (du bekommst sie von deinem Administrator, z. B.
`https://hort.example.org`). Melde dich mit E-Mail und Passwort an oder lege dein Konto über den
Einladungslink an, den du bekommen hast. Beim allerersten Start eines neuen Servers wird das
erste Konto zum Administrator.

Nutzt deine Firma Single Sign-on, zeigt die Anmeldeseite einen Knopf wie **Mit Firmenkonto
anmelden**: Er führt dich zur Firmenanmeldung und wieder zurück. Mit demselben Knopf auf einem
Einladungslink trittst du bei.

Passwort vergessen? Nutze **Passwort vergessen?** auf der Anmeldeseite: Kann dein Server
E-Mails versenden, schickt er dir einen Link zum Zurücksetzen; sonst steht dort, dass dein
Administrator dir einen erstellen kann.

### Sprache, Farbschema und Aussehen

**Einstellungen** (in der Navigation, oder <kbd>Strg</kbd>+<kbd>K</kbd> → „Zu den Einstellungen“) sind in
Kategorien geordnet – am Computer links, am Handy zuerst als Liste. Unter **Darstellung**:

- **Sprache**: Deutsch oder Englisch.
- **Farbschema**: hell, dunkel oder wie das System.
- **Aussehen**: Akzentfarbe (Standard **Petrol**) und **Mehr Kontrast**; Fortgeschrittene
  können eigenes CSS hinterlegen (**Für Fortgeschrittene → Eigenes CSS**; geht etwas schief, hilft `?nocss` an der
  Adresse).

Abmelden kannst du dich über den runden Knopf mit deinem Anfangsbuchstaben oben rechts
(**Konto**); dort steht auch, mit welchem Konto du angemeldet bist.

### Übernehmen, was du schon hast

Du kommst vom Browser, von Bookmark Ninja, Raindrop, Pocket, Pinboard, Linkwarden, Karakeep
oder einem anderen Werkzeug? **Einstellungen → Import & Export → Import** nimmt deren Exportdatei – siehe
[Abschnitt 13](#13-deine-daten-import-und-export). Ordner werden zu Sammlungen (die Ordner deiner
Lesezeichenleiste werden zu obersten Sammlungen), Tags und Notizen bleiben erhalten, Duplikate
werden zusammengeführt.

### Hilfe

Dieses Handbuch ist in Hort eingebaut: **Hilfe** im Kontomenü, oben in den **Einstellungen**, mit
<kbd>?</kbd> überall oder <kbd>Strg</kbd>+<kbd>K</kbd> → „Hilfe öffnen“. Es funktioniert offline und
in der Desktop- und iPhone-App. **Im Handbuch suchen** findet jeden Abschnitt mit deinen Wörtern;
Administratoren finden dort auch das **Administrationshandbuch**.

Das kleine **?** neben einem Seitentitel oder einer Einstellung öffnet den passenden Teil dieses
Handbuchs in einer Leiste am Rand – du bleibst, wo du bist; **Im Handbuch öffnen** zeigt das ganze
Kapitel. In der Leseansicht steckt es im **…**-Menü.

Ein neues Konto beginnt mit einer **kurzen Einführung**: sechs kurze Schritte auf der echten
Oberfläche – speichern, Cockpit, sortieren, suchen, Befehlspalette – mit kleinen Animationen zum
Ziehen und Ablegen. **Überspringen** oder <kbd>Esc</kbd> beendet sie, die Pfeiltasten blättern;
**Kurze Einführung starten** auf der Seite **Hilfe** (oder in der Befehlspalette) zeigt sie erneut.

---

## 2. Speichern

### In der Web-App

Drücke <kbd>N</kbd> oder **Hinzufügen**. Wähle, was du speichern willst:

- **Link** – Adresse einfügen. Titel, Beschreibung, Symbol und Vorschaubild holt der Server im
  Hintergrund; Tags, eine Notiz (Markdown), Sammlungen und eine Cockpit-Gruppe kannst du gleich
  mitgeben. Ist die Adresse schon gespeichert, sagt Hort dir das, statt sie doppelt anzulegen.
- **Notiz** – Titel und Markdown-Text ohne Web-Adresse.
- **Datei** – Bilder, PDFs und andere Dateien (bis 25 MB, sofern dein Administrator nichts
  anderes eingestellt hat). Der Text von PDFs und E-Books (EPUB) wird durchsuchbar; bei Bildern wird die
  Hauptfarbe gemessen, sodass `farbe:blau` sie findet.

Der Dialog zeigt Adresse, Titel, Tags, Sammlungen und die Cockpit-Gruppe. Beschreibung, Notiz,
Erinnerung, Seitenüberwachung und Bibliothek oder Katalog stecken unter **Mehr Optionen** (links in der Knopfleiste); der
Dialog merkt sich, ob du sie offen lässt, und zeigt sie bei einem Lesezeichen, das sie schon nutzt.

### Mit der Browser-Erweiterung

Am Computer der bequemste Weg: Auf jeder Seite das Hort-Symbol anklicken (oder
<kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>S</kbd>) und mit Tags, Notiz und Ziel speichern.
Einzelheiten in [Abschnitt 11](#11-die-browser-erweiterung).

### Mit dem Bookmarklet

Für Browser ohne Erweiterung: **Einstellungen → Apps & Geräte → Bookmarklet** zeigt einen Knopf, den du in die
Lesezeichenleiste ziehst. Ein Klick darauf öffnet auf jeder Seite ein kleines Speicherfenster.

### Vom Smartphone

- **Android**: Hort als App installieren (siehe [Abschnitt 12](#12-apps-smartphone-computer-und-offline)),
  dann in jeder App **Teilen → Hort**.
- **iPhone und iPad**: einmal den Kurzbefehl „In Hort sichern“ einrichten, dann **Teilen → In
  Hort sichern**: [Anleitung iOS-Kurzbefehl](ios-shortcut.md) (englisch).

### Per E-Mail

Hat dein Administrator ein Postfach eingerichtet, zeigt **Einstellungen → Benachrichtigungen → Speichern per E-Mail**
deine persönliche Adresse. Leite eine Mail dorthin weiter oder schreibe an sie: Jeder Link in
der Mail wird gespeichert (bei genau einem Link wird der Betreff zum Titel). **Neue Adresse**
macht die alte unwirksam.

---

## 3. Das Cockpit

Das Cockpit ist deine Startseite (die erste Seite nach dem Anmelden und auf Wunsch die
Neuer-Tab-Seite deines Browsers). Es besteht aus **Tabs** → **Gruppen** → **Links**. Links im
Cockpit sind deine Lesezeichen aus der Bibliothek, keine Kopien: Änderst du an einer Stelle
den Titel, ändert er sich überall.

### Das Cockpit aufbauen

- **Neuer Tab** – Name, Farbe und 1 bis 6 Spalten.
- **Neue Gruppe** in einem Tab – Name, Farbe und Spalte.
- **Link hinzufügen** in einer Gruppe – Adresse einfügen, oder einen Namen tippen und ein schon
  gespeichertes Lesezeichen wählen (**Aus deiner Bibliothek**; <kbd>Enter</kbd> nimmt das erste).
- Frisch importiert? **Aus Sammlungen übernehmen** (im leeren Cockpit, nach einem Import unter
  **Cockpit daraus erstellen** oder <kbd>Strg</kbd>+<kbd>K</kbd> → „Cockpit aus Sammlungen
  erstellen“) macht aus deinen Lesezeichen Links. Wähle den Aufbau: **Ein Tab, jede Sammlung eine
  Gruppe** (gut für einfache Ordner – alles nebeneinander auf einer Seite) oder **Ein Tab pro
  Sammlung** (ihre Untersammlungen werden die Gruppen; Links, die direkt darin liegen, kommen in
  eine Gruppe **Weitere Links**). Deine Sammlungen bleiben unverändert.
- Ein neues Konto begrüßt dich mit **Willkommen bei Hort**: was Cockpit, Bibliothek und Katalog
  sind, und drei Wege zum Start – **Lesezeichen aus dem Browser holen** (am schnellsten), **Erste
  Seite speichern** und **Leer anfangen**. Ein leeres Cockpit mit Lesezeichen, aber ohne
  Sammlungen bietet **Lesezeichen importieren** an.

### Anordnen

- **Ziehen und Ablegen**: Links innerhalb und zwischen Gruppen, Gruppen zwischen Spalten, Tabs
  in der Tab-Leiste. Ein Link, den du auf einen anderen Tab ziehst, landet dort. Das Verschieben
  in eine andere Gruppe lässt sich im Hinweis rückgängig machen. Am Handy stecken die
  Cockpit-Aktionen (neue Gruppe, Tab bearbeiten, Teilen, neuer Tab) in **Bearbeiten**.
- Jeder Link hat ein **…**-Menü (beim Darüberfahren oder mit Tastaturfokus; auf Touchscreens
  immer): **Bearbeiten**, **In andere Gruppe verschieben …**, **In den Katalog** und **Aus dem
  Cockpit entfernen** (mit Rückgängig; das Lesezeichen bleibt in deiner Bibliothek).
- Ohne Maus: Jeder Link, jede Gruppe und jeder Tab hat im Bearbeiten-Dialog **Verschieben**
  (hoch/runter, andere Gruppe, Position); der Gruppen-Dialog löscht die Gruppe mit **Gruppe löschen …**.
- Name, Farbe und Reihenfolge einer Gruppe: der Stift neben ihrem Namen.
- **Reihenfolge der Links** je Gruppe: manuell oder alphabetisch.
- Farben für Tabs, Gruppen und einzelne Links.

### Benutzen

- Ein Klick öffnet den Link (Hort zählt den Besuch, wenn du das erlaubst, siehe
  [Abschnitt 7](#7-die-bibliothek-lebendig-halten)).
- <kbd>F</kbd> filtert: ein paar Buchstaben tippen, <kbd>Enter</kbd> öffnet den ersten Treffer,
  <kbd>Esc</kbd> leert den Filter. Treffer in anderen Tabs erscheinen mit einem Sprunglink.
- Viele Tabs? Die Tab-Leiste scrollt; **Alle Tabs** listet sie mit Suche auf.

Einen Tab oder eine Gruppe zu löschen löscht nie Lesezeichen – sie bleiben in der Bibliothek.

---

## 4. Die Bibliothek

Die **Bibliothek** zeigt alles, was du gespeichert hast, das Neueste zuerst. Unter
**Darstellung** wählst du, wie: **Kompakt** (Standard: eine Zeile pro Lesezeichen – Titel,
Beschreibung, Website, Datum, Sammlungen und Tags), **Liste** (alles auf einen Blick: Hinweise,
Notizen, Zusammenfassungen, Linkprüfung), **Karten** (mit Vorschaubildern) oder **Pinnwand**
(Vorschaubilder in voller Größe, in Spalten – gut für Bilder und visuelle Seiten). **Sortierung**
ordnet die Liste: **Neueste zuerst** (Standard), **Älteste zuerst**, **Titel A–Z**, **Website A–Z**,
**Am häufigsten geöffnet** oder **Zuletzt geöffnet** (die letzten beiden zählen, wie oft du ein
Lesezeichen aus Hort heraus öffnest, siehe [Abschnitt 7](#7-die-bibliothek-lebendig-halten));
Suchen behalten ihre eigene Reihenfolge. Jede Sammlung merkt sich ihre eigene Darstellung und
Sortierung, die übrigen folgen der allgemeinen – in deinem Konto, also auf jedem Gerät. **Für
alle Sammlungen übernehmen** (in einer Sammlung) macht ihre Darstellung und Sortierung zur
allgemeinen und entfernt die eigenen Einstellungen der anderen Sammlungen. **Filter** öffnet
die Filter (Tag, Website, Typ, Lesestatus, Datum …); sie bleiben offen, solange einer gesetzt
ist. Ein Klick irgendwo auf einen Eintrag öffnet seinen Link in einem neuen Tab. In der
kompakten Darstellung erscheinen die häufigen Aktionen (Bearbeiten, Ins Cockpit, Archiv,
Papierkorb), wenn du mit der Maus auf einen Eintrag zeigst oder ihn mit der Tastatur
ansteuerst; der Knopf **…** daneben enthält den Rest – Katalog, Lesen, Ähnliche, **Als gelesen
markieren**, **Anheften**. Am Handy stecken alle Aktionen im Knopf **…**. **Ins Cockpit** legt ein
Lesezeichen in eine Cockpit-Gruppe; mit **+ Neue Gruppe …** legst du die Gruppe – und bei Bedarf
ihren Tab – gleich dort an.

### Ansichten

- **Bibliothek** – deine aktiven Lesezeichen.
- **Katalog** – ein ruhiger Ort für Links, die du selten brauchst, aber behalten willst. Sie
  stören weder in der Bibliothek noch im Cockpit, die Suche findet sie trotzdem. Ein Klick
  verschiebt ein Lesezeichen in den Katalog und zurück (**Zurück ins Cockpit** stellt seine
  Cockpit-Plätze wieder her).
- **Papierkorb** – gelöschte Lesezeichen, wiederherstellbar; wird nach der Anzahl Tage geleert,
  die du unter **Einstellungen → Lesezeichen → Papierkorb** wählst.
- **Werkzeuge** – ein Menü mit den Seiten, die mit der ganzen Bibliothek arbeiten: **Duplikate**,
  **Tags**, **Markierungen**, **Regeln**, **Fragen** (mit KI), **Wiederentdecken** und
  **Aufräumen**.

### Ein Lesezeichen bearbeiten

Im Menü des Lesezeichens **Bearbeiten**: Titel, Adresse, Beschreibung, Notiz (Markdown mit
Vorschau), Tags, Sammlungen, Lesestatus (Ungelesen / In Arbeit / Gelesen), angeheftet,
Erinnerungsdatum. Der Detailbereich zeigt außerdem Cockpit-Plätze, Archivstatus, Ergebnis der
Link-Prüfung und Markierungen.

### Tags

- Tag eintippen und aus den Vorschlägen wählen; neue Tags entstehen dabei automatisch.
- Tags lassen sich **verschachteln** (ein Tag in einem anderen) und einfärben; `tag:dev` findet
  auch die Lesezeichen der Unter-Tags.
- Seite **Tags** (<kbd>Strg</kbd>+<kbd>K</kbd> → „Tags verwalten“): umbenennen, verschachteln,
  einfärben, zwei Tags **zusammenführen**, löschen – mit Rückgängig.

### Sammlungen

Sammlungen sind Ordner, die sich verschachteln lassen – und anders als Ordner kann ein
Lesezeichen in mehreren davon liegen. Leg sie in der Seitenleiste an, gib ihnen ein **Symbol** und
eine Farbe und zieh Lesezeichen hinein. **Intelligente Listen** sind Sammlungen, die durch eine
Suche festgelegt sind (z. B. `tag:rezept is:unread`) und sich selbst füllen.

Für das **Symbol** findet **Symbol suchen** jedes Emoji über seinen deutschen oder englischen
Namen – „Hund“ oder „dog“ findet 🐕 🐶 🦮 🐩, „Italien“ die Flagge. Ohne Suche zeigt **Vorschläge**
gängige Symbole und die Liste **Kategorie** alle anderen (Tiere, Essen, Reisen, Flaggen …).
**Oder ein anderes Emoji** nimmt eines aus der Emoji-Auswahl deines Systems
(<kbd>Ctrl</kbd>+<kbd>⌘</kbd>+<kbd>Leertaste</kbd> am Mac, <kbd>Windows</kbd>+<kbd>.</kbd> unter
Windows).

**…** (neben **Teilen**) **→ Mit anderer Sammlung zusammenführen …** verschiebt alle Lesezeichen
und Unter-Sammlungen in die gewählte und löscht sie danach – praktisch nach einem Import mit
ähnlichen Ordnern. Das **…**-Menü neben **Neue Sammlung** hat **Alle aufklappen**, **Alle zuklappen**
und **Nach Namen sortieren** (jede Ebene alphabetisch).

Um Sammlungen umzuordnen, **ziehst** du sie in der Liste links: auf den oberen oder unteren Rand
einer anderen Sammlung, um sie davor oder dahinter zu setzen, auf ihre Mitte, um sie hineinzulegen,
auf **Alle Lesezeichen** (dort steht dann **Hierher: oberste Ebene**), um sie auf die oberste Ebene
zu holen. Am Handy hältst du eine Sammlung kurz gedrückt, bevor du ziehst. Mit der Tastatur wählst
du eine Sammlung aus und drückst <kbd>Alt</kbd> mit den Pfeiltasten: hoch und runter sortieren um,
rechts verschiebt sie in die Sammlung darüber, links holt sie aus ihrer Eltern-Sammlung heraus.
**Rückgängig** in der Meldung stellt den alten Platz wieder her.

Lesezeichen kommen genauso in eine Sammlung: **Zieh** ein Lesezeichen an seinem Titel, seinem Bild
oder dem Griff (⋮⋮) am Zeilenanfang aus der Liste auf eine Sammlung links. Es liegt danach nur noch in dieser Sammlung; hältst du beim
Loslassen <kbd>Alt</kbd> (am Mac <kbd>⌥</kbd>), wird es hinzugefügt und behält seine anderen
Sammlungen. Während du auswählst (**Auswählen**), nimmt das Ziehen eines ausgewählten Lesezeichens
alle ausgewählten mit. Verweilst du auf einer zugeklappten Sammlung, klappt sie auf. **Rückgängig**
in der Meldung legt sie zurück. Ohne Maus: **Auswählen**, dann **Sammlung…**.

Zum Löschen per Ziehen zieh ein Lesezeichen (oder die ausgewählten) auf **Hier ablegen: in den
Papierkorb** – die Fläche erscheint unten im Fenster, sobald du zu ziehen beginnst, in jeder
Darstellung. **Rückgängig** in der Meldung holt sie zurück; ohne Maus geht es mit **In den
Papierkorb** oder **Auswählen**.

**Sammlung löschen** (im **…** über der Liste, wenn eine Sammlung gewählt ist) löscht sie mit allen
Unter-Sammlungen. Du wählst, was mit den Lesezeichen passiert: **Lesezeichen behalten** (sie
bleiben in der Bibliothek) oder **Lesezeichen auch löschen** (sie kommen in den Papierkorb und
lassen sich von dort wiederherstellen).

### Vieles auf einmal

**Auswählen** über jeder Liste, Lesezeichen anhaken (Umschalt+Klick für einen Bereich) und dann
Tags hinzufügen, entfernen oder ersetzen, in eine Sammlung verschieben, den **Lesestatus…**
setzen, mit **Ins Cockpit…** in eine Cockpit-Gruppe legen oder in den Katalog oder den Papierkorb
legen. Ins Cockpit kommen nur Weblinks; Lesezeichen aus dem Katalog wandern zurück in die
Bibliothek. Jede Mehrfachänderung lässt sich in der folgenden Meldung **rückgängig** machen.

**Alle auswählen** nimmt die bisher geladenen Lesezeichen (je 50). Enthält die Ansicht mehr,
wählt der Knopf daneben alle aus (**Alle 400 in dieser Ansicht auswählen**; bis zu 1000 auf
einmal).

### Duplikate

<kbd>Strg</kbd>+<kbd>K</kbd> → „Duplikate finden“ listet Lesezeichen mit derselben Adresse
(auch wenn sie unterschiedlich geschrieben ist, z. B. mit Tracking-Parametern).
**Zusammenführen** behält eines und vereint Tags, Notizen und Sammlungen aller.

### Tote Links

Hort prüft deine Links im Hintergrund (abschaltbar unter **Einstellungen → Lesezeichen → Tote Links**).
Kaputte Links bekommen ein Abzeichen; für sie bietet Hort die **archivierte Kopie** an – und,
wenn du es erlaubst, eine Kopie aus der Wayback Machine. Links, die umgezogen sind, zeigen die
neue Adresse mit **Neue Adresse übernehmen**. „Kaputte Links anzeigen“ listet alle. Mit **Neue
Lesezeichen auch an die Wayback Machine senden** (an derselben Stelle, standardmäßig aus) legt
archive.org eine öffentliche Kopie jeder neuen Seite an – nie von Adressen aus deinem Heimnetz
oder Intranet.

### Erinnerungen

Gib einem Lesezeichen ein **Erinnerungsdatum**, und es taucht an diesem Tag unter
**Wiederentdecken** wieder auf (und in deiner E-Mail-Zusammenfassung, wenn du eine gewählt hast).

---

## 5. Finden

### Das Suchfeld

<kbd>/</kbd> springt ins Suchfeld. Hort durchsucht Titel, Adressen, Beschreibungen, Notizen,
Tags – und den Volltext archivierter Seiten, hochgeladener PDFs und E-Books. Der Wortanfang genügt
(`typ` findet „TypeScript“); Umlaute und Akzente spielen keine Rolle. Ab drei Buchstaben werden
Wörter auch mitten in Titeln, Beschreibungen, Adressen und Tags gefunden (`funk` findet
„Amateurfunk“) – nach den übrigen Treffern. Passt nichts, probiert Hort den vorderen Teil deiner
Wörter und zeigt die Funde unter **Meintest du …?** (ein Tippfehler wie `wikipeda` findet trotzdem
Wikipedia).

**Auch gefunden** über den Treffern zeigt Sammlungen und Tags, deren Namen passen, und
Markierungen, deren Text passt – jeweils mit einem Klick dorthin.

Über den Treffern wählst du, wo gesucht wird: **Alles**, **Titel & Tags** (auch Adresse,
Beschreibung und Notiz), **Volltext** (archivierte Seiten und PDFs) oder – mit eingeschalteter
KI-Suche – **Nach Bedeutung**. An jedem Treffer steht, wie er gefunden wurde (**Titel & Tags**,
**Volltext** oder **Bedeutung**), und die Trefferzahl zeigt, wie lange die Suche gedauert hat.

Mit **Operatoren** grenzt du ein (beliebig kombinierbar; ein `-` davor schließt aus):

| Operator                                | Findet                                                       |
| --------------------------------------- | ------------------------------------------------------------ |
| `"genaue Wortfolge"`                    | die Wörter in dieser Reihenfolge                             |
| `-wort`                                 | ohne dieses Wort                                             |
| `tag:dev` · `tag:"mail client"`         | mit diesem Tag (und seinen Unter-Tags)                       |
| `in:Arbeit` · `in:"Arbeit / Tools"`     | in dieser Sammlung (und ihren Untersammlungen)               |
| `site:github.com`                       | von dieser Website, inklusive Subdomains                     |
| `url:docs`                              | mit diesem Teil in der Adresse                               |
| `is:unread` · `is:read` · `is:pinned`   | nach Lesestatus, angeheftet                                  |
| `is:catalog` · `is:trashed`             | im Katalog / im Papierkorb                                   |
| `is:broken` · `is:redirect`             | tote oder umgezogene Links                                   |
| `is:archived`                           | mit archivierter Kopie                                       |
| `is:reminder` · `is:due`                | mit Erinnerung / Erinnerungsdatum erreicht                   |
| `is:watched` · `is:changed`             | überwachte / geänderte Seiten                                |
| `type:note` · `type:pdf` · `type:image` | nach Art (link, note, image, pdf, file)                      |
| `after:2024-01-01` · `before:30d`       | gespeichert nach/vor einem Datum oder vor einer Zeitspanne   |
| `opened:30d` · `-opened:6m` · `opens:5` | kürzlich geöffnet / seit 6 Monaten nicht / mindestens 5-mal  |
| `is:unopened`                           | nie geöffnet                                                 |
| `archive:only` · `archive:no`           | Wörter nur im Text archivierter Seiten / nur woanders        |
| `farbe:blau` (englisch: `color:blue`)   | Bilder nach ihrer Hauptfarbe                                 |
| `source:email`                          | per E-Mail gespeichert (auch `extension`, `import`, `api` …) |

Ein Befehl, den Hort unter einem anderen Namen kennt, etwa `sammlung:` statt `in:`, wird als
Text gesucht; eine Zeile über den Ergebnissen bietet den richtigen zum Anklicken an.

Die vollständige Liste: [Suchsyntax](search.md) (englisch). Hat dein Administrator die KI
eingeschaltet, versteht die Suche auch die Bedeutung („Artikel über besseren Schlaf“ findet
Seiten, die diese Wörter nie benutzen), und **Ähnliche** an jedem Lesezeichen findet verwandte.

### Befehlspalette

<kbd>Strg</kbd>+<kbd>K</kbd> öffnet ein Feld für alles: zu jeder Seite springen, eine Sammlung
oder einen Cockpit-Tab öffnen, ein Lesezeichen finden und öffnen, Farbschema oder Sprache
wechseln, Aktionen ausführen. Beginnt der Name eines Lesezeichens mit dem, was du tippst, steht
es oben: <kbd>Enter</kbd> öffnet es sofort (**Bibliothek nach … durchsuchen** ist der nächste
Eintrag). Auch ein Tippfehler findet es: Passt nichts, versucht es die Palette mit dem vorderen
Teil deiner Wörter und zeigt die Funde unter **Meintest du …?**.

### Aus dem Browser

Mit der Erweiterung:

- in der Adresszeile `hort` und ein Leerzeichen tippen, dann den Suchbegriff;
- oder <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd> für ein Schnellsuche-Fenster.

---

## 6. Archiv, Leseansicht und Markierungen

### Das Archiv

Hort bewahrt eine Kopie jeder gespeicherten Seite auf (wenn **Einstellungen → Lesezeichen → Archiv → Neue
Lesezeichen automatisch archivieren** an ist): die komplette Seite als eine Datei, eine
**Leseansicht**, einen **Screenshot** und auf Wunsch ein **PDF**. Du öffnest sie mit **Seitenkopie**
am Lesezeichen. Verschwindet das Original, bleibt deine Kopie. Du kannst Domains ausnehmen
(z. B. deine Bank) und Seiten überspringen lassen, die nicht archiviert werden wollen.

### Leseansicht

**Leseansicht** öffnet den Artikel ohne Werbung und Ablenkung. Wähle Schrift, Größe (<kbd>+</kbd> /
<kbd>-</kbd>), Breite und Farbschema. Hort merkt sich, wo du aufgehört hast, und markiert den
Artikel als gelesen, wenn du das Ende erreichst.

### Markierungen

Text in der Leseansicht auswählen und eine Farbe wählen; auf Wunsch eine Notiz dazu schreiben.
<kbd>H</kbd> zeigt die Markierungen des Artikels. Alle Markierungen aller Artikel stehen auf der
Seite **Markierungen**, durchsuchbar.

Mit der Erweiterung markierst du auch **direkt auf der Originalseite** – siehe
[Abschnitt 11](#11-die-browser-erweiterung).

### Markierungen wiederholen

**Markierungen wiederholen** zeigt dir deine Markierungen in wachsenden Abständen erneut
(Spaced Repetition), damit hängen bleibt, was du markiert hast. Bewerte jede Karte danach, wie
gut du dich erinnert hast.

### Seitenänderungen

Schalte **Seite auf Änderungen überwachen** für ein Lesezeichen ein, und Hort vergleicht die
Seite regelmäßig. Geänderte Seiten bekommen ein Abzeichen und erscheinen unter
**Wiederentdecken → Geänderte Seiten**, mit den Änderungen nebeneinander.

---

## 7. Die Bibliothek lebendig halten

Lesezeichensammlungen werden gern zum Friedhof. Hort hilft dagegen – immer als Vorschlag,
nichts ändert sich ohne dich.

- **Nutzung** (**Einstellungen → Lesezeichen → Nutzung**): Hort kann zählen, wann du ein Lesezeichen öffnest
  (nur auf deinem Server gespeichert). Abschaltbar.
- **Aufräumen**: Oft genutzte Lesezeichen werden fürs Cockpit vorgeschlagen, seit Monaten nicht
  geöffnete für den Katalog.
- **Wiederentdecken**: fällige Erinnerungen, die nächsten 7 Tage, **An diesem Tag** (was du an
  diesem Datum in früheren Jahren gespeichert hast), Zufallsfunde (den ganzen Tag dieselben) und
  geänderte Seiten. An diesem Tag und Zufallsfunde beginnen, wenn dein Konto zwei Wochen alt ist –
  ein frischer Import füllt sie also nicht.
- **Tags und Sammlungen aufräumen**: findet ähnliche Tags zum Zusammenführen, unbenutzte Tags,
  leere Sammlungen und mehrfach gespeicherte Adressen und schlägt Lösungen vor, die du einzeln
  annimmst (mit Rückgängig).
- **Zusammenfassung per E-Mail** (**Einstellungen → Benachrichtigungen**, wenn dein Server
  E-Mails versendet): täglich oder wöchentlich fällige Erinnerungen und Wiederentdecktes.

---

## 8. Regeln: automatisch aufräumen

**Regeln** (<kbd>Strg</kbd>+<kbd>K</kbd> → „Regeln öffnen“) erledigen Routinearbeit für dich:

- **Wann**: beim Speichern oder nach Zeitplan.
- **Wenn**: eine Suchanfrage – alle Operatoren aus [Abschnitt 5](#5-finden), z. B.
  `site:github.com`, `url:rezept`, `"release notes"`, `source:email`, `type:pdf`.
- **Dann** (bis zu zehn Aktionen): Tags hinzufügen oder entfernen, zu einer Sammlung hinzufügen
  oder in sie verschieben, zu einer Cockpit-Gruppe hinzufügen, die Seite archivieren, in den
  Katalog verschieben, als gelesen markieren, anheften.

Die **Vorschau** zeigt vor dem Speichern, welche Lesezeichen eine Regel treffen würde.
**Jetzt ausführen** wendet sie auf vorhandene Lesezeichen an – mit Rückgängig. Beispiele:
[Regeln](rules.md) (englisch).

---

## 9. Teilen

- **Öffentlicher Link** für eine Sammlung oder einen Cockpit-Tab: nur lesend, wahlweise mit
  Passwort und Ablaufdatum. Bei einer Sammlung ist er der zweite Reiter von **Teilen**. Alle Links verwaltest du unter **Einstellungen → Teilen → Geteilte Links**.
- **Mit Personen teilen** (bei einer Sammlung **Teilen → Mit Personen**) für andere Konten auf demselben
  Server: Betrachter lesen; Bearbeiter fügen außerdem hinzu, ändern und entfernen; Admins
  verwalten zusätzlich die Personen. Geteilte Sammlungen erscheinen unter **Geteilt mit mir**.
- **RSS-Feed** für eine Sammlung oder intelligente Liste, um ihr in jedem Feedreader zu folgen.
- Dein Administrator kann öffentliche Links und Feeds für den ganzen Server abschalten; der
  Teilen-Dialog weist dann darauf hin.

---

## 10. KI-Funktionen (optional)

KI ist aus, solange dein Administrator sie nicht einschaltet – und selbst dann **schlägt sie nur
vor**; du entscheidest. Sie läuft mit einem Modell, das dein Administrator gewählt hat, oft
vollständig auf deinem eigenen Server.

- **Semantische Suche** und **Ähnliche**: Suche nach Bedeutung.
- **Vorgeschlagene Tags** bei neuen Lesezeichen: mit einem Klick annehmen oder ablehnen. Hort
  lernt aus deinen Entscheidungen.
- **Zusammenfassung** eines archivierten Artikels, auf Knopfdruck.
- **Frag deine Bibliothek**: Stell eine Frage in deinen Worten; die Antwort nennt die
  Lesezeichen, auf denen sie beruht.
- **Einsortieren (KI)**: Vorschläge, wohin Lesezeichen ohne Sammlung gehören könnten.

Jede dieser Funktionen kannst du für dich unter **Einstellungen → KI → KI-Funktionen** abschalten.

---

## 11. Die Browser-Erweiterung

Für Chrome, Edge, Firefox und Safari auf dem Mac (Installation: [Erweiterung](extension.md), englisch). Beim ersten
Start trägst du in den Optionen der Erweiterung deine Hort-Adresse ein und klickst **Mit Hort verbinden**,
dann im geöffneten Hort-Tab **Verbinden**; die Erweiterung bekommt einen eigenen API-Token. Ein selbst
erstelltes API-Token (**Einstellungen → Sicherheit & API → API-Tokens → Token erstellen**) geht auch.
**Einstellungen → Apps & Geräte → Browser-Erweiterung** zeigt diese Schritte mit deiner Adresse und den Links.
Auf dem Mac **bringt die Hort-Desktop-App die Erweiterung für Safari** mit: App einmal öffnen, dann
in Safari → Einstellungen → Erweiterungen **Hort** einschalten. Safari kennt kein Stichwort in der
Adresszeile und keinen Lesezeichen-Sync; alles andere funktioniert gleich.

| Funktion                                | So geht's                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Aktuelle Seite speichern                | Symbol in der Symbolleiste oder <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>S</kbd>; Tags, Notiz, Sammlung, Cockpit-Gruppe, Katalog |
| „Schon gespeichert“                     | Das Popup zeigt es und lässt dich stattdessen das vorhandene Lesezeichen bearbeiten                                             |
| Seiten mit Anmeldung                    | **Seite archivieren, wie ich sie sehe** ankreuzen: Die Archivkopie entsteht aus der Seite in deinem Browser                     |
| Alle Tabs eines Fensters speichern      | **Alle Tabs speichern**, wahlweise in eine neue Sammlung                                                                        |
| Sitzung wiederherstellen                | Öffnet alle Lesezeichen einer Sammlung als Tabs in einem neuen Fenster                                                          |
| Schnellsuche                            | `hort` + Leerzeichen in der Adresszeile, oder <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd>                                   |
| Auf der Seite markieren                 | **Auf dieser Seite markieren**, Text auswählen, **In Hort markieren**                                                           |
| Mit Browser-Lesezeichen synchronisieren | Optionsseite: hält einen Browser-Ordner und eine Sammlung gleich                                                                |
| Cockpit als neuer Tab                   | Variante „Hort – cockpit new tab“ installieren                                                                                  |

**Mit Browser-Lesezeichen synchronisieren**: Neue Lesezeichen kommen auf die andere Seite; ein
im Browser gelöschtes verlässt nur die Sammlung (es bleibt in Hort); eines, das du aus der
Sammlung entfernst, verschwindet aus dem Browser-Ordner. Läuft alle 15 Minuten und nach
Änderungen. Für den ganzen Lesezeichenbaum über mehrere Browser hinweg nimm
[Floccus](floccus.md) (englisch).

---

## 12. Apps: Smartphone, Computer und offline

Hort passt sich kleinen Bildschirmen an (Navigation unten, große Schaltflächen).

- **Als App installieren**: **Einstellungen → Apps & Geräte → App → App installieren** (Android, Chrome, Edge)
  oder in Safari **Teilen → Zum Home-Bildschirm** (iPhone, iPad).
- **Offline lesen**: **Einstellungen → Apps & Geräte → Offline lesen** bewahrt deine angehefteten und
  ungelesenen Artikel (bis zu 100) auf diesem Gerät auf. Ohne Verbindung öffnest du
  **Offline gespeicherte Artikel lesen** oder gehst auf `/offline`. Beim Abmelden werden sie
  gelöscht.

### Desktop-App (Windows, macOS, Linux)

Die Desktop-App zeigt deinen Hort in einem eigenen Fenster und bringt ein Tastenkürzel mit, das
von überall ein Lesezeichen findet. Deine Lesezeichen bleiben auf deinem Server; die App behält
nur eine Kopie dessen, was du geladen hast.

- **Installieren**: Wo du sie herunterlädst, sagt dir dein Administrator – eine `.dmg` für
  macOS, eine `.msi` oder `.exe` für Windows, ein `.AppImage` oder `.deb` für Linux. Auf dem Mac ziehst du
  Hort in den Programme-Ordner und öffnest es wie gewohnt. Die Pakete für Windows und Linux
  sind noch nicht signiert: Warnt Windows beim ersten Start, wählst du **Weitere Informationen
  → Trotzdem ausführen**.
- **Verbinden**: Beim ersten Start gibst du die Adresse deines Hort-Servers ein – die, die du
  auch im Browser öffnest – und klickst auf **Verbinden**. Dann meldest du dich mit deinem
  Passwort an oder klickst auf **Mit dem Browser anmelden**: Dein Browser öffnet Hort, du
  klickst dort auf **Verbinden**, und die App ist angemeldet. Das klappt auch mit der
  Firmenanmeldung (Single Sign-on).
- **Schnellsuche**: <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>Leertaste</kbd>
  (<kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>Leertaste</kbd> auf dem Mac) öffnet aus jedem Programm ein
  kleines Suchfenster. Es zeigt sofort deine Cockpit-Links und durchsucht beim Tippen die
  Bibliothek. <kbd>↑</kbd>/<kbd>↓</kbd> wählen aus, <kbd>Enter</kbd> öffnet den Link im
  Browser, <kbd>Alt</kbd>+<kbd>Enter</kbd> zeigt die Suche in Hort, <kbd>Esc</kbd> schließt.
  Das Tastenkürzel änderst du unter **Einstellungen → Apps & Geräte → Desktop-App**.
- **Im Hintergrund**: Schließt du das Fenster, bleibt Hort in der Menüleiste (macOS) bzw. im
  Infobereich (Windows, Linux), und das Tastenkürzel funktioniert weiter. Das Menü dort bietet
  **Hort öffnen**, **Schnellsuche**, **Bei Anmeldung starten** und **Hort beenden**.
- **Ohne Verbindung**: Die App zeigt den zuletzt geladenen Stand – Cockpit, Listen, geöffnete
  Artikel – mit einem Hinweis und macht von selbst weiter, sobald der Server wieder antwortet.
  Du kannst weiterarbeiten: Lesezeichen speichern, bearbeiten und löschen, Tags und Sammlungen
  anlegen und umbenennen, das Cockpit ändern. Deine Änderungen erscheinen sofort; ein Hinweis
  zählt die, die auf den Server warten, und sie werden von selbst gesendet, sobald er wieder
  antwortet – auch nach einem Neustart der App. Wurde dasselbe inzwischen woanders geändert,
  gilt je Feld die Änderung, die zuletzt beim Server ankommt. Eine Änderung an etwas, das
  inzwischen gelöscht wurde, erscheint in einem Hinweis, statt verloren zu gehen. Was den
  Server braucht (KI, Archivieren, Import und Export, Verwaltung), wartet auf die Verbindung.
- Änderungen von anderswo (im Browser, mit der Erweiterung, an einem anderen Computer)
  erscheinen innerhalb einer Minute.
- Links zu anderen Seiten öffnen sich in deinem normalen Browser; Exporte und andere Downloads
  landen in deinem Download-Ordner. Eine Meldung nennt die gespeicherte Datei; **Im Finder zeigen**
  (unter Windows und Linux **Im Ordner zeigen**) öffnet den Ordner mit der Datei.
- **Mehrere Server** (z. B. Firma und Privat): **Einstellungen → Apps & Geräte → Desktop-App → Server hinzufügen**,
  dann dort einmal anmelden. Jeder Server behält seine eigene Anmeldung, seine Daten und seine
  wartenden Änderungen. Bei mehr als einem zeigt die Kopfzeile **Server: …** – ein Klick darauf
  wechselt; auch die Befehlspalette (**Zu Server „…“ wechseln**), das Symbol in der Menüleiste
  bzw. im Infobereich und die Anmeldeseite wechseln. In der Liste kannst du einen Server
  **Umbenennen** und **Entfernen**. Im Browser brauchst du das alles nicht: Jeder Server hat dort
  seine eigene Adresse.
- **Updates**: Beim ersten Start fragt die App, ob sie selbst nach neuen Versionen suchen darf.
  Mit **Ja, automatisch suchen** fragt sie einmal am Tag bei GitHub nach, mit **Nein** gar
  nicht. Gibt es eine neue Version, klickst du auf **Aktualisieren und neu starten**. Deine
  Antwort änderst du unter **Einstellungen → Apps & Geräte → Desktop-App → Automatisch nach Updates suchen**,
  und **Nach Updates suchen** sieht sofort nach.

---

## 13. Deine Daten: Import und Export

Deine Daten gehören dir – du kannst sie jederzeit vollständig mitnehmen.

### Import (Einstellungen → Import)

Hort erkennt das Format selbst. **So bekommst du die Datei aus deinem Browser** (zum Aufklappen
unter der Einleitung) zeigt, wo Chrome, Edge, Firefox und Safari ihre Lesezeichen exportieren;
die anderen Dienste und die Hacker-News-Favoriten stehen unter **Andere Dienste**.

| Von                                      | Datei                                                                |
| ---------------------------------------- | -------------------------------------------------------------------- |
| Chrome, Firefox, Safari, Edge            | exportierte Lesezeichen (HTML)                                       |
| Bookmark Ninja und die meisten Werkzeuge | HTML-Export                                                          |
| Raindrop.io                              | CSV                                                                  |
| Pocket                                   | CSV/ZIP oder HTML                                                    |
| Pinboard, Linkwarden, Karakeep, Omnivore | JSON (Omnivore auch ZIP)                                             |
| Instapaper                               | CSV                                                                  |
| X/Twitter, Reddit, YouTube (Takeout)     | Archivdateien (Lesezeichen, gespeicherte Beiträge, „Später ansehen“) |
| Hacker News                              | **Favoriten holen** mit deinem Benutzernamen                         |
| Hort                                     | JSON-Export (vollständige Wiederherstellung)                         |
| Hort, Tabellen                           | CSV mit einer Spalte `url` (auch Horts CSV-Export)                   |

Zweimal importieren erzeugt keine Duplikate. Einzelheiten: [Import](import.md) (englisch).

### Export (Einstellungen → Export)

- **HTML** – für jeden Browser und jedes Lesezeichen-Werkzeug.
- **JSON** – alles, was Hort weiß (Tags, Sammlungen, Cockpit, Notizen, Markierungen, Regeln …);
  das vollständige Backup deines Kontos.
- **CSV** – für Tabellenkalkulationen.
- **Markdown** und **Obsidian** – eine Notiz je Lesezeichen, mit Markierungen.
- **E-Book (EPUB)** für E-Reader: in der Leseansicht für einen Artikel, oder im **…**-Menü einer
  Sammlung für alle ihre Artikel mit Leseansicht (neueste zuerst, mit Unter-Sammlungen).
- **E-Reader-Apps** (KOReader, Thorium, Moon+ Reader …) können deine Artikel über Horts
  OPDS-Katalog selbst durchsuchen: **Einstellungen → Sicherheit & API → API-Tokens → Auf dem
  E-Reader lesen (OPDS)** zeigt die Adresse, und **Token für den E-Reader erstellen** erzeugt das
  Passwort. Details: [OPDS](opds.md) (englisch).

### Feeds abonnieren (Einstellungen → Import & Export)

**Feeds abonnieren** folgt einem RSS- oder Atom-Feed – einem Blog, einer Nachrichtenseite, einem
YouTube-Kanal: **Adresse des Feeds** einfügen (die Adresse der Website geht auch – Hort findet den Feed, den sie
nennt), auf Wunsch Sammlung und Tags wählen und
**Abonnieren**. Hort speichert sofort die neuesten fünf Artikel und danach jeden neuen, etwa
stündlich. Jeden Feed kannst du sofort prüfen (**Jetzt prüfen**), pausieren oder beenden (**Abo
beenden**); die gespeicherten Lesezeichen bleiben. Ein Artikel, den du löschst, kommt nicht wieder.

### Automatische Sicherung (Einstellungen → Import & Export)

**Automatische Sicherung** legt deinen JSON-Export in einen WebDAV-Ordner von dir – täglich oder
wöchentlich, z. B. in deiner Nextcloud (`https://deine-cloud/remote.php/dav/files/NAME/Hort`). Trag
den Ordner, deinen Benutzernamen und am besten ein App-Passwort ein (es wird nie wieder angezeigt),
wähle, wie viele Sicherungen du behalten willst (**Letzte Sicherungen behalten (Anzahl)**), und **Speichern**; **Jetzt sichern** probiert es
sofort. Adressen im Heimnetz funktionieren nur, wenn dein Administrator sie erlaubt, und
Administratoren können eigene Sicherungen abschalten.

---

## 14. Konto und Sicherheit

- **Zwei-Faktor-Anmeldung** (**Einstellungen → Sicherheit & API → Zwei-Faktor-Anmeldung**): ein 6-stelliger Code
  aus einer Authenticator-App nach dem Passwort. Bewahre die zehn Wiederherstellungscodes
  sicher auf.
- **API-Tokens** (**Einstellungen → Sicherheit & API → API-Tokens**): für die Erweiterung, Skripte, Floccus und
  KI-Assistenten (MCP). Gib jedem ein eigenes Token, wähle **Nur lesen** oder **Lesen und schreiben**, und
  widerrufe es, wenn es nicht mehr gebraucht wird.
- **Webhooks**: benachrichtigen andere Dienste, wenn Lesezeichen angelegt, geändert oder
  gelöscht werden.
- Hort lädt in deinem Browser nichts von Dritten: Symbole und Vorschauen holt dein Server.

---

## 15. Tastenkürzel

| Tasten                                                   | Wo                        | Aktion                                   |
| -------------------------------------------------------- | ------------------------- | ---------------------------------------- |
| <kbd>Strg</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>              | überall                   | Befehlspalette                           |
| <kbd>/</kbd>                                             | überall                   | zur Suche                                |
| <kbd>N</kbd>                                             | überall                   | Lesezeichen, Notiz oder Datei hinzufügen |
| <kbd>?</kbd>                                             | überall                   | Hilfe öffnen                             |
| <kbd>F</kbd>                                             | Cockpit                   | Links filtern                            |
| <kbd>Enter</kbd> / <kbd>Esc</kbd>                        | Cockpit-Filter            | ersten Treffer öffnen / leeren           |
| <kbd>H</kbd>                                             | Leseansicht               | Markierungen anzeigen                    |
| <kbd>+</kbd> / <kbd>-</kbd>                              | Leseansicht               | Text größer / kleiner                    |
| <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>S</kbd>          | Browser (Erweiterung)     | aktuelle Seite speichern                 |
| <kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd>          | Browser (Erweiterung)     | Schnellsuche                             |
| <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>Leertaste</kbd> | überall (Desktop-App)     | Schnellsuche                             |
| `hort` + Leerzeichen                                     | Adresszeile (Erweiterung) | in Hort suchen                           |

Jede Schaltfläche und jeder Dialog ist mit <kbd>Tab</kbd>, <kbd>Enter</kbd> und den Pfeiltasten
erreichbar.

---

## 16. Fragen und Antworten

**Löscht das Löschen eines Cockpit-Tabs meine Lesezeichen?** Nein. Tabs und Gruppen ordnen
Lesezeichen nur an; sie bleiben in der Bibliothek.

**Was ist der Unterschied zwischen Katalog und Papierkorb?** Der Katalog bewahrt Links auf, die
du behalten, aber selten nutzen willst; der Papierkorb ist für Links, die weg sollen, und wird
automatisch geleert.

**Eine Seite wurde nicht archiviert.** Manche Seiten blockieren automatische Besuche oder
wollen nicht archiviert werden. Versuch **Kopie aktualisieren**; scheitert es weiter, sind
Leseansicht und Screenshot für diese Website womöglich nicht verfügbar.

**Warum ist der Titel direkt nach dem Speichern leer?** Der Server holt Titel und Vorschau im
Hintergrund; sie erscheinen nach wenigen Sekunden.

**Können andere meine Lesezeichen sehen?** Nur, was du teilst. Die App zeigt Administratoren
Konten, keine Bibliotheken – wer den Server betreibt, kommt technisch aber an Datenbank und
Backups heran. Nutze also einen Hort, dessen Betreiber du vertraust (oder betreibe deinen
eigenen).

**Wie bekomme ich alles heraus?** **Einstellungen → Import & Export → Export → JSON** (vollständig) oder HTML
(für andere Werkzeuge).
