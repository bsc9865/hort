# Hort – Administrationshandbuch

Dieses Handbuch ist für die Person, die einen Hort-Server installiert und betreibt – für sich,
eine Familie oder ein Team. Die Bedienung steht im [Benutzerhandbuch](user-guide.de.md).
_English version: [admin-guide.md](admin-guide.md)._

---

## Inhalt

1. [Was du brauchst](#1-was-du-brauchst)
2. [Installation](#2-installation)
3. [HTTPS und eigene Domain](#3-https-und-eigene-domain)
4. [Konfiguration im Überblick](#4-konfiguration-im-überblick)
5. [Nutzer und Zugang](#5-nutzer-und-zugang)
6. [E-Mail: Passwort zurücksetzen, Zusammenfassungen, Speichern per E-Mail](#6-e-mail-passwort-zurücksetzen-zusammenfassungen-speichern-per-e-mail)
7. [Archivieren und Seiten abrufen](#7-archivieren-und-seiten-abrufen)
8. [KI (optional)](#8-ki-optional)
9. [Backups und Wiederherstellung](#9-backups-und-wiederherstellung)
10. [Updates](#10-updates)
11. [Anbindungen](#11-anbindungen)
12. [Sicherheits-Checkliste](#12-sicherheits-checkliste)
13. [Überwachung und Fehlersuche](#13-überwachung-und-fehlersuche)

---

## 1. Was du brauchst

- Einen Rechner mit **Docker und Compose**: einen Linux-Server oder VPS, ein NAS (Synology,
  QNAP, Unraid …), einen Raspberry Pi 4/5 (64 Bit) oder einen beliebigen Desktop. Das Image gibt
  es für amd64 und arm64.
- **Arbeitsspeicher**: etwa 150 MB für Hort selbst; zum Archivieren startet für ein paar
  Sekunden je Seite ein Headless-Browser (insgesamt 1 GB RAM einplanen, 2 GB, wenn mehrere
  Personen viel auf einmal speichern).
- **Festplatte**: Ohne Archivierung bleibt die Datenbank klein (wenige MB je tausend
  Lesezeichen). Mit Archivierung grob 1–3 MB je Seite einplanen (Kopie, Screenshot,
  durchsuchbarer Text); Uploads zählen voll. Das sind Richtwerte – nach ein paar Wochen mit
  `docker system df -v` nachsehen.
- Keine weiteren Dienste: Datenbank (SQLite), Suche, Job-Warteschlange und Archivierer sind
  eingebaut. E-Mail und KI sind optional und nutzen Server, die du schon hast.

---

## 2. Installation

### Mit Docker Compose

```sh
git clone https://github.com/bsc9865/hort.git
cd hort
docker compose up -d
```

`http://<server>:3000` öffnen und das erste Konto anlegen – **es wird Administrator**. Danach
schließt sich die Registrierung automatisch; weitere Personen kommen über Einladungslinks dazu
(siehe [Abschnitt 5](#5-nutzer-und-zugang)).

Ab dem ersten Release gibt es ein fertiges Image: In `docker-compose.yml` `build: .` durch
`image: ghcr.io/bsc9865/hort:1` ersetzen (bleibt auf Version 1.x) und mit
`docker compose up -d` starten.

### Synology NAS

Erprobtes Setup: DSM 7.2 mit **Container Manager**, Heimnetz plus VPN. Eine fertige Datei:
[`docker/synology/docker-compose.yml`](../docker/synology/docker-compose.yml).

1. In der **File Station** den Ordner `/volume1/docker/hort/data` anlegen.
2. Ihn einmalig für den Container-Nutzer (UID 1000) beschreibbar machen: **Systemsteuerung →
   Aufgabenplaner → Erstellen → Ausgelöste Aufgabe → Benutzerdefiniertes Skript**, Benutzer
   `root`, mit `chown -R 1000:1000 /volume1/docker/hort/data`; speichern und einmal **Ausführen**.
3. **Container Manager → Projekt → Erstellen**: Name `hort`, Pfad `/volume1/docker/hort`, Quelle
   „docker-compose.yml erstellen“, Datei einfügen, fertigstellen. `http://<NAS-IP>:3000` öffnen
   und das erste Konto anlegen.
4. Updates: **Container Manager → Image** → `ghcr.io/bsc9865/hort` → **Aktualisieren** (oder den
   Tag `1` in der **Registrierung** erneut herunterladen), dann **Projekt → hort → Aktion →
   Erstellen**, um damit neu zu starten. Deine Daten bleiben im Ordner; Migrationen laufen beim
   Start.

Backups: In Hort **Einstellungen → Administration → Automatische Backups** einschalten (Ordner `/data/backups`,
also `/volume1/docker/hort/data/backups`) und `/volume1/docker/hort` in **Hyper Backup** aufnehmen.
Die Backup-ZIPs sind auch bei laufendem Hort konsistent. Bei den üblichen 2 GB Arbeitsspeicher
begrenzt die Datei Hort auf 1 GB; das reicht auch fürs Archivieren.

### HTTPS auf der Synology (Heimnetz und VPN)

Ohne HTTPS funktioniert Hort, lässt sich aber nicht als App installieren und keine Artikel
offline aufbewahren. Ein echtes Zertifikat fürs Heimnetz, ohne offenen Port und ohne eigene
Domain: [`docker/synology/docker-compose.https.yml`](../docker/synology/docker-compose.https.yml).

1. **Feste Adresse für die NAS** – FRITZ!Box: **Heimnetz → Netzwerk → (die NAS) → Bearbeiten →
   Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen**.
2. **Ein kostenloser Name bei [deSEC](https://desec.io)** (gemeinnütziger DNS-Anbieter aus
   Berlin): registrieren, eine dynDNS-Domain wie `deinname.dedyn.io` anlegen, einen Eintrag
   hinzufügen: Subname `hort`, Typ `A`, Wert = Adresse der NAS (z. B. `192.168.178.20`). Ein
   **API-Token** erstellen.
3. **Ausnahme in der FRITZ!Box** – sie blockiert öffentliche Namen, die ins Heimnetz zeigen
   (DNS-Rebind-Schutz): **Heimnetz → Netzwerk → Netzwerkeinstellungen → DNS-Rebind-Schutz**,
   `hort.deinname.dedyn.io` eintragen. Prüfen am Computer: `nslookup hort.deinname.dedyn.io`
   zeigt die Adresse der NAS.
4. Ordner `/volume1/docker/hort/data` und `/volume1/docker/hort/caddy`; die `chown`-Aufgabe
   für `data` wie oben.
5. In der Datei `hort.yourname.dedyn.io` (zweimal) und das Token ersetzen, dann das Projekt
   wie oben anlegen. Der erste Start baut den kleinen Caddy-Webserver (einige Minuten); er holt
   danach das Zertifikat über deSEC und erneuert es selbst.
6. `https://hort.deinname.dedyn.io:8443` öffnen (Port 443 behält der Webserver der DSM).

Unterwegs über das FRITZ!Box-VPN funktioniert dieselbe Adresse, weil VPN-Geräte die FRITZ!Box
nach Namen fragen. Name und private Adresse sind öffentlich sichtbar (DNS, Zertifikats-Logs);
beides öffnet nichts – Hort bleibt nur zu Hause und über das VPN erreichbar.

### Wo deine Daten liegen

Alles steckt in einem Docker-Volume, `hort-data`, eingehängt unter `/data`:

| Pfad            | Inhalt                                                    |
| --------------- | --------------------------------------------------------- |
| `/data/hort.db` | die Datenbank (alle Nutzer, Lesezeichen, Einstellungen)   |
| `/data/archive` | archivierte Seitenkopien, Screenshots, PDFs               |
| `/data/assets`  | zwischengespeicherte Favicons und Vorschaubilder          |
| `/data/uploads` | hochgeladene Dateien (Bilder, PDFs, andere Dateien)       |
| `/data/backups` | automatische Backups, wenn der lokale Ordner genutzt wird |

Der Container läuft als Nutzer ohne Sonderrechte mit schreibgeschütztem Dateisystem; er
schreibt nur nach `/data` und `/tmp`.

---

## 3. HTTPS und eigene Domain

Für die Nutzung außerhalb deines Heimnetzes (und zum Installieren als App auf dem Smartphone)
braucht Hort HTTPS. Stell einen Reverse Proxy davor, der die Zertifikate übernimmt, leite auf
Port 3000 weiter und setze:

```sh
PUBLIC_URL=https://hort.example.org
TRUST_PROXY=true   # nur, wenn der Proxy X-Forwarded-*-Header setzt
```

Diese Zeilen in eine `.env`-Datei neben `docker-compose.yml` schreiben, dann
`docker compose up -d`.

**Caddy** (automatische Let's-Encrypt-Zertifikate):

```
hort.example.org {
  reverse_proxy localhost:3000
}
```

**nginx** (Ausschnitt):

```nginx
server {
  server_name hort.example.org;
  client_max_body_size 30m;   # Uploads (standardmäßig 25 MB) plus Overhead
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Traefik und andere funktionieren genauso. Nur zu Hause erreichbar? Ein VPN wie WireGuard oder
Tailscale erspart es, Hort überhaupt ins Internet zu stellen.

### Auf einem gemieteten Server (VPS)

Jeder kleine Linux-Server mit Docker reicht (2 vCPU und 2–4 GB RAM genügen für ein paar
Personen, mit Archivierung). [`docker/server/docker-compose.yml`](../docker/server/docker-compose.yml)
betreibt Hort hinter Caddy, das das Let's-Encrypt-Zertifikat selbst holt und erneuert:

1. Beim Anbieter deiner Domain einen **A-Eintrag** anlegen (und **AAAA**, wenn der Server IPv6
   hat), z. B. `hort` → IP-Adresse des Servers.
2. Auf dem Server: Docker installieren, in der Firewall die Ports 22, 80 und 443 öffnen.
3. Hort starten:

```sh
mkdir -p ~/hort && cd ~/hort
curl -fsSLO https://raw.githubusercontent.com/bsc9865/hort/main/docker/server/docker-compose.yml
echo "HORT_DOMAIN=hort.example.org" > .env
docker compose up -d
```

`https://hort.example.org` öffnen und das erste Konto anlegen – es wird Administrator, also
direkt nach dem Start erledigen. Updates: `docker compose pull && docker compose up -d`.

---

## 4. Konfiguration im Überblick

Alle Einstellungen sind Umgebungsvariablen (in `docker-compose.yml` oder `.env`). Das meiste,
was Personen betrifft – E-Mail, KI, Backups, Registrierung –, stellst du stattdessen in der
Web-App ein.

| Variable                     | Standard           | Zweck                                                                                                                                                                                                                        |
| ---------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HORT_PORT`                  | `3000`             | Port auf dem Host.                                                                                                                                                                                                           |
| `PUBLIC_URL`                 | –                  | Öffentliche Adresse, z. B. `https://hort.example.org`. Nötig für sichere Cookies und Links in Mails.                                                                                                                         |
| `TRUST_PROXY`                | `false`            | `X-Forwarded-*` vom Reverse Proxy vertrauen (Client-IPs für Rate Limits, HTTPS-Erkennung).                                                                                                                                   |
| `TZ`                         | `UTC`              | Zeitzone für geplante Backups und Zusammenfassungen, z. B. `Europe/Berlin`.                                                                                                                                                  |
| `ARCHIVE`                    | `true`             | Seiten mit dem mitgelieferten Headless-Chromium archivieren. `false` schaltet es ab.                                                                                                                                         |
| `LINK_CHECK`                 | `true`             | Gespeicherte Links im Hintergrund auf tote Seiten prüfen.                                                                                                                                                                    |
| `ALLOW_PRIVATE_NETWORKS`     | `false`            | Abruf von Seiten in privaten Netzen erlauben (Homelab-Wiki, NAS). Aus schützt vor SSRF.                                                                                                                                      |
| `AI_DISABLED`                | `false`            | `true` entfernt alle KI-Funktionen samt Oberfläche endgültig.                                                                                                                                                                |
| `UPLOAD_MAX_MB`              | `25`               | Größter Datei-Upload in MB.                                                                                                                                                                                                  |
| `HTTPS_PROXY` / `HTTP_PROXY` | –                  | Proxy für ausgehende Verbindungen, z. B. `http://proxy.example.org:3128` (Zugangsdaten als `http://nutzer:pass@…`). Gilt für Seitenabruf, Archiv, Link-Prüfung, Webhooks und – über Node – für KI-Server und Single Sign-on. |
| `NO_PROXY`                   | –                  | Direkt erreichte Hosts, kommagetrennt: Namen, `.domain`-Endungen, IPs (z. B. `.example.org,10.0.0.5`).                                                                                                                       |
| `WAYBACK_API_URL`            | archive.org        | Abfrage-Endpunkt der Wayback Machine (nur genutzt, wenn Personen es einschalten).                                                                                                                                            |
| `WAYBACK_SAVE_URL`           | web.archive.org    | „Save Page Now“ der Wayback Machine (nur genutzt, wenn Personen es einschalten).                                                                                                                                             |
| `DATA_DIR`                   | `/data`            | Datenverzeichnis im Container.                                                                                                                                                                                               |
| `PORT` / `HOST`              | `3000` / `0.0.0.0` | Port und Bind-Adresse im Container.                                                                                                                                                                                          |

---

## 5. Nutzer und Zugang

**Einstellungen → Administration → Nutzer** (nur Administratoren):

- **Registrierung**: offen („Jeder, der die Adresse kennt, kann sich registrieren“) oder
  geschlossen. Nach dem ersten Konto ist sie standardmäßig geschlossen.
- **Einladungslinks**: Rolle (Nutzer oder Admin) und Gültigkeit in Tagen wählen. Jeder Link
  funktioniert einmal und auch bei geschlossener Registrierung. Gleich kopieren – er wird nur
  einmal angezeigt – und der Person schicken.
- **Rollen**: Nutzer verwalten ihre eigenen Daten; Admins zusätzlich Nutzer und die
  instanzweiten Einstellungen (E-Mail, KI, Backups, Postfach).
- **Link zum Zurücksetzen des Passworts**: für jemanden, der sein Passwort vergessen hat
  (einmalig, zeitlich begrenzt). Mit eingerichteter E-Mail geht auch „Passwort vergessen?“
  selbst.
- **Löschen** eines Kontos mit allen Daten (nicht umkehrbar).

Jedes Konto ist getrennt: Bibliotheken sind privat, solange Personen keine Sammlungen
miteinander teilen.

### Single Sign-on (OpenID Connect)

Personen können sich mit ihrem Firmenkonto anmelden – Microsoft Entra ID, Keycloak, Authentik,
Google Workspace oder jeder andere OpenID-Connect-Anbieter.

1. Beim Anbieter eine App registrieren („Web“ / vertraulicher Client) mit der Weiterleitungsadresse,
   die Hort unter **Einstellungen → Administration → Single Sign-on (OpenID Connect)** anzeigt, z. B.
   `https://hort.example.org/api/auth/oidc/callback`. Die Scopes `openid email profile` erlauben.
2. In Hort **Issuer-URL**, **Client-ID** und **Client-Secret** eintragen (bei einem öffentlichen
   Client das Secret leer lassen – Hort nutzt immer PKCE), eine **Beschriftung des Knopfs** wie
   „Firmenkonto“, Single Sign-on einschalten, speichern und **Verbindung testen**.

   | Anbieter        | Issuer-URL                                           |
   | --------------- | ---------------------------------------------------- |
   | Microsoft Entra | `https://login.microsoftonline.com/<Tenant-ID>/v2.0` |
   | Keycloak        | `https://sso.example.org/realms/<Realm>`             |
   | Authentik       | `https://auth.example.org/application/o/<App-Slug>/` |
   | Google          | `https://accounts.google.com`                        |

**Wer hineinkommt:** Single Sign-on legt von sich aus keine Konten an. Es meldet Personen an, die
schon ein Hort-Konto mit derselben (bestätigten) E-Mail-Adresse haben, und Personen, die einen
**Einladungslink** öffnen und dort den Anmeldeknopf wählen – das legt ihr Konto an. Danach ist das
Konto mit der Identität der Person beim Anbieter verknüpft, eine geänderte E-Mail-Adresse spielt
keine Rolle. Wer das Unternehmen verlässt, entfernst du auch in Hort (**Einstellungen → Administration → Nutzer**).

**Nur Single Sign-on:** Mit diesem Schalter bleiben Passwörter, Registrierung und „Passwort
vergessen?“ nur Administratoren – als Notzugang, falls der Anbieter ausfällt. Anmeldungen über
den Anbieter überspringen Horts eigenen zweiten Faktor; nutzt stattdessen die
Mehrfaktor-Anmeldung eures Anbieters.

Der Anbieter darf in eurem Netz liegen und einfaches `http` nutzen (beides nur für diese
Adresse erlaubt). Microsoft Entra sendet keinen `email_verified`-Claim; Hort akzeptiert dann den
`email`-Claim. Achte darauf, dass Personen ihre E-Mail-Adresse im Verzeichnis nicht selbst
ändern können.

### Öffentliche Links und Feeds

Personen können Sammlungen und Cockpit-Tabs per **öffentlichem Link** teilen und **RSS-Feeds**
veröffentlichen – beides ohne Anmeldung erreichbar. **Einstellungen → Administration → Öffentliche Links und
Feeds** schaltet beides für den ganzen Server ab, z. B. wenn Hort interne Informationen enthält.
Bestehende Links und Feeds antworten dann mit „nicht gefunden“, bleiben aber erhalten und
funktionieren nach dem Wiedereinschalten wieder. Im LAN oder VPN heißt „öffentlich“ ohnehin nur:
alle, die den Server erreichen.

### Zwei-Faktor-Anmeldung

Personen schalten sie selbst ein (**Einstellungen → Sicherheit & API → Zwei-Faktor-Anmeldung**). Hat jemand
Smartphone und Wiederherstellungscodes verloren, schaltest du sie für das Konto ab:

```sh
docker compose exec hort node dist/scripts/reset-two-factor.js person@example.org
```

---

## 6. E-Mail: Passwort zurücksetzen, Zusammenfassungen, Speichern per E-Mail

Alles optional.

### Versand (SMTP)

**Einstellungen → Administration → E-Mail (für alle auf dieser Instanz)**: SMTP-Server, Port, Verschlüsselung,
Benutzername, Passwort und Absender (z. B. `Hort <hort@example.org>`), dann **Testmail an
mich**. Damit funktionieren „Passwort vergessen?“ und die täglichen oder wöchentlichen
Zusammenfassungen, die Personen unter **Einstellungen → Benachrichtigungen** wählen. Setze
`PUBLIC_URL`, sonst können Links in Mails nicht auf deinen Server zeigen.

### Speichern per E-Mail (IMAP)

**Einstellungen → Administration → Speichern per E-Mail (Postfach)**: ein Postfach, das Hort alle paar Minuten
abruft – IMAP-Server, TLS, Benutzername, Passwort, Ordner und die **Adresse des Postfachs**
ohne „+“ (z. B. `hort@example.org`). Jede Person bekommt dann unter **Einstellungen → Benachrichtigungen → Speichern
per E-Mail** eine geheime Adresse wie `hort+3f9c…@example.org`; Links in Mails an diese
Adresse landen in ihrer Bibliothek. Dein Mail-Anbieter muss „Plus-Adressen“ ins Postfach
zustellen (die meisten tun das). Nimm ein Postfach nur für Hort: verarbeitete Mails werden als
gelesen markiert.

---

## 7. Archivieren und Seiten abrufen

- Das Image enthält ein Headless-Chromium; es läuft nur, während eine Seite archiviert wird.
  `ARCHIVE=false` schaltet das Archivieren ab (Personen behalten dann Links ohne Kopien).
- Jede Person entscheidet unter **Einstellungen → Lesezeichen → Archiv**, ob neue Lesezeichen archiviert
  werden, ob ein PDF entsteht und welche Domains nie archiviert werden; Seiten, die nicht
  archiviert werden wollen (`noarchive`), lassen sich überspringen.
- Hort holt Titel, Symbole und Seiten **auf dem Server**, nie aus den Browsern der Personen. Aus
  Sicherheitsgründen lehnt es Adressen in privaten Netzen ab; setze
  `ALLOW_PRIVATE_NETWORKS=true`, wenn Personen Intranetseiten speichern.
- Anfragen haben Zeit- und Größenlimits; die Prüfung toter Links verteilt ihre Arbeit über die
  Zeit.
- **Wayback Machine**: Personen können sich entscheiden, tote Links dort nachzuschlagen; sonst
  geht nichts an archive.org.

---

## 8. KI (optional)

KI ist aus, bis du sie einschaltest, und jede Funktion macht nur Vorschläge. Empfohlen: ein
lokaler Modellserver wie [Ollama](https://ollama.com) neben Hort, damit keine Daten deinen
Server verlassen. Jeder OpenAI-kompatible Dienst funktioniert mit eigenem Schlüssel.

1. Ollama starten (z. B. als zweiten Dienst in `docker-compose.yml`) und die Modelle laden,
   z. B. `nomic-embed-text` für die Suche und ein kleines Chat-Modell für Tags und
   Zusammenfassungen.
2. **Einstellungen → Administration → KI (für alle auf dieser Instanz)**: Anbieter, Adresse (z. B.
   `http://ollama:11434`), API-Schlüssel falls nötig, Modelle → **Verbindung testen** → **KI
   einschalten**.
3. Personen können einzelne Funktionen für sich abschalten.

`AI_DISABLED=true` entfernt die KI dauerhaft. Einzelheiten: [KI](ai.md) (englisch).

---

## 9. Backups und Wiederherstellung

### Automatische Backups

**Einstellungen → Administration → Automatische Backups**: täglich oder wöchentlich zur gewählten Uhrzeit
(Server-Zeitzone `TZ`), die letzten N behalten, Ziel:

- ein **Ordner** im Container (Standard: `/data/backups` – im selben Volume, also zusätzlich
  woandershin kopieren),
- **WebDAV** (Nextcloud, NAS),
- **S3-kompatibler** Speicher (AWS, MinIO, Garage, Backblaze …).

Jedes Backup ist ein ZIP mit einer konsistenten Kopie der Datenbank, einem JSON-Export je
Person und den hochgeladenen Dateien. **Archivierte Seiten und zwischengespeicherte Bilder sind
nicht enthalten** (sie können groß sein) – dafür ab und zu das ganze Volume sichern (unten)
oder Personen neu archivieren lassen.

### Eigene Sicherungen der Nutzer

Neben dem Server-Backup kann jede Person ihren eigenen JSON-Export in einen WebDAV-Ordner legen
lassen (**Einstellungen → Import & Export → Automatische Sicherung**). Ihr Passwort liegt wie die
Backup-Zugangsdaten oben in der Datenbank und wird nie wieder angezeigt. Adressen im privaten Netz
werden abgelehnt, außer bei `ALLOW_PRIVATE_NETWORKS=true`. Um eigene Sicherungen zu verbieten,
entferne den Haken bei **Nutzer dürfen eigene Sicherungen einrichten** unter **Einstellungen →
Administration → Eigene Sicherungen der Nutzer**; die Einstellungen der Leute bleiben erhalten.

### Das ganze Volume sichern

```sh
docker compose stop hort
docker run --rm -v hort_hort-data:/data -v "$PWD":/backup debian:trixie-slim \
  tar czf /backup/hort-data-$(date +%F).tar.gz -C /data .
docker compose start hort
```

(Das Volume heißt `<Ordner>_hort-data`; `docker volume ls` zeigt es.)

### Wiederherstellen

- **Ganzer Server aus einem Backup-ZIP**: Hort stoppen, `hort.db` aus dem ZIP ins Volume legen
  (dort `hort.db-wal` und `hort.db-shm` löschen), den Ordner `uploads` aus dem ZIP nach
  `/data/uploads` kopieren, Hort starten. Schritt für Schritt: [Backups](backup.md) (englisch).
- **Ganzer Server aus einem Volume-Archiv**: Hort stoppen, das Archiv in ein leeres Volume
  entpacken, Hort starten.
- **Eine Person**: Sie meldet sich (auf einem beliebigen Hort-Server) an und importiert
  `exports/<email>.json` unter **Einstellungen → Import & Export → Import**. Hochgeladene Dateien werden nur dann
  wieder verknüpft, wenn das Konto sie schon hat (eine Sicherheitsmaßnahme); bei Bedarf über
  eine Wiederherstellung des ganzen Servers zurückholen.

Probier eine Wiederherstellung einmal auf einem zweiten Rechner aus – ein Backup, das nie
zurückgespielt wurde, ist eine Hoffnung, kein Backup.

---

## 10. Updates

Datenbank-Migrationen laufen beim Start automatisch; deine Daten bleiben im Volume.

Mit dem fertigen Image:

```sh
docker compose pull && docker compose up -d
```

Beim Bauen aus dem Quellcode:

```sh
git pull && docker compose up -d --build
```

Lies vor einer neuen Hauptversion (2.0, 3.0 …) den [Changelog](../CHANGELOG.md). Mach vor dem
Update ein Backup; zurück auf eine ältere Version nach einer Migration wird nicht unterstützt.

---

## 11. Anbindungen

- **API**: Alles, was die Web-App kann, gibt es als REST-API mit OpenAPI-Referenz unter
  `/api-docs` auf deinem Server. Personen legen **API-Tokens** (nur lesen oder lesen und
  schreiben) in ihren Einstellungen an. Siehe [API](api.md) (englisch).
- **Webhooks**: je Person, für angelegte/geänderte/gelöschte Lesezeichen
  ([Webhooks](webhooks.md)).
- **MCP**: KI-Assistenten (Claude, ChatGPT und andere) können mit einem Token suchen und
  Lesezeichen anlegen ([MCP](mcp.md)).
- **Floccus**: Lesezeichen-Sync über mehrere Browser hinweg über Horts WebDAV-Endpunkt `/dav/`
  ([Floccus](floccus.md)).
- **OPDS**: E-Reader-Apps durchsuchen die Artikel jeder Person und laden sie als E-Book über
  `/opds/`, angemeldet mit einem API-Token ([OPDS](opds.md)). Wie `/dav/` muss es über deinen
  Reverse Proxy bei Hort ankommen.
- **RSS**-Feeds von Sammlungen und **öffentliche Links**.
- **Browser-Erweiterung** für Chrome, Edge und Firefox ([Erweiterung](extension.md)).

### Desktop-App

Die Desktop-App (Windows, macOS, Linux) ist die Web-App im eigenen Fenster, mit einem globalen
Tastenkürzel für die Schnellsuche und einem Symbol im Infobereich. Sie spricht mit deinem
Server wie ein Browser und braucht dort nichts Zusätzliches.

- **Pakete**: Jedes GitHub-Release enthält `Hort_<version>_universal.dmg` (macOS, Apple
  Silicon und Intel), eine `.msi` und eine Setup-`.exe` (Windows) sowie ein `.AppImage` und ein
  `.deb` (Linux). Gib sie an deine Leute weiter oder baue sie selbst (Rust muss installiert
  sein):

  ```sh
  pnpm install && pnpm --filter @hort/desktop exec tauri build
  ```

- **Signatur**: Das macOS-Paket ist mit einer Developer ID signiert und von Apple notarisiert,
  wenn das Release mit den Apple-Secrets gebaut wurde ([Releases](releasing.md), englisch).
  Die Pakete für Windows und Linux sind noch nicht signiert; Windows warnt beim ersten Start
  (siehe Benutzerhandbuch). Ein Mac-Build ohne die Secrets ist nur ad hoc signiert – meldet
  macOS dann, die App sei beschädigt, entfernst du einmal die Download-Markierung:

  ```sh
  xattr -dr com.apple.quarantine /Applications/Hort.app
  ```

- **Netzwerk**: Die App braucht dieselbe Adresse, die im Browser verwendet wird, erreichbar vom
  jeweiligen Computer (Heimnetz oder VPN). Das Zertifikat muss dem Betriebssystem vertraut
  sein – ein Let's-Encrypt-Zertifikat ist das; ein selbst signiertes muss in den
  Zertifikatspeicher des Systems. Die Proxy-Einstellungen des Systems werden verwendet.
- **Anmeldung über den Browser** nutzt die Seite `/connect-app`: Der Browser gibt einen
  Einmal-Code an die App auf `127.0.0.1` weiter (nur auf demselben Computer, keine
  Firewall-Änderung nötig). Das funktioniert mit Passwort, Zwei-Faktor-Anmeldung und Single
  Sign-on. Jede App bekommt eine eigene Sitzung, die endet, wenn sich die Person in der App
  abmeldet.
- **Auf dem Computer gespeichert**: die Server-Adresse, die Sitzung und eine Kopie der
  geladenen Daten in den Programmordnern des Benutzers (macOS:
  `~/Library/Application Support/app.hort.desktop` und `~/Library/Caches/app.hort.desktop`).
- **Updates** ([ADR 0085](adr/0085-desktop-auto-update.md)): Die App fragt jede Person einmal,
  ob sie selbst nach neuen Versionen suchen darf; mit Ja liest sie einmal am Tag die
  Release-Übersicht auf GitHub (ab Version 1.2.0). Updates sind mit dem eigenen Schlüssel des
  Projekts signiert und werden erst nach einem Klick installiert. Rechner ohne Internetzugang
  finden einfach kein Update; die Pakete kannst du weiterhin selbst verteilen.

---

## 12. Sicherheits-Checkliste

- [ ] Hort hinter HTTPS betreiben (`PUBLIC_URL` gesetzt) oder nur im VPN.
- [ ] Registrierung geschlossen lassen; Personen per Link einladen – oder Single Sign-on nutzen.
- [ ] Admins bitten, die Zwei-Faktor-Anmeldung einzuschalten.
- [ ] Automatische Backups an einen zweiten Ort (WebDAV oder S3) einrichten und eine
      Wiederherstellung testen.
- [ ] `ALLOW_PRIVATE_NETWORKS=false` lassen, solange niemand Intranetseiten braucht.
- [ ] Regelmäßig aktualisieren (`docker compose pull && docker compose up -d`).
- [ ] Für „Speichern per E-Mail“ ein eigenes Postfach nutzen.
- [ ] Entscheiden, ob öffentliche Links und Feeds erlaubt sind (**Einstellungen → Administration → Öffentliche
      Links und Feeds**).

Eingebaut: Passwörter mit Argon2id gehasht, Rate Limits für Anmeldung, Passwort-Reset und
öffentliche Links, API-Tokens mit Zugriffsstufen und widerrufbar, eine strenge Content Security
Policy, Größenlimits für Anfragen, Schutz vor Server-Side Request Forgery, keine Anfragen an
Dritte aus dem Browser, keine Telemetrie. Sicherheitslücken meldest du wie in
[SECURITY.md](../SECURITY.md) beschrieben.

---

## 13. Überwachung und Fehlersuche

- **Zustand**: `GET /api/health` liefert `{"status":"ok","version":"…"}`; der Container hat einen
  eingebauten Health-Check (`docker compose ps` zeigt „healthy“).
- **Logs**: `docker compose logs -f hort` (JSON-Zeilen; fehlgeschlagene Hintergrundjobs werden
  mit ihrem Typ protokolliert).

| Problem                                                    | Wahrscheinliche Ursache und Lösung                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Anmeldung scheitert hinter einem Proxy                     | `PUBLIC_URL` passt nicht zur Adresse im Browser, oder `TRUST_PROXY` fehlt.                                         |
| „App installieren“ fehlt                                   | Die Seite kommt nicht über HTTPS (Ausnahme: localhost).                                                            |
| Seiten werden nicht archiviert                             | `ARCHIVE=false`, die Website blockiert automatische Browser, oder zu wenig Speicher; siehe Logs.                   |
| Intranetseiten zeigen „Adresse nicht erlaubt“              | `ALLOW_PRIVATE_NETWORKS=true` setzen.                                                                              |
| Es kommen keine Mails an                                   | **Testmail an mich** prüfen; SMTP-Port/Verschlüsselung; Absenderadresse beim Anbieter erlaubt.                     |
| Speichern per E-Mail tut nichts                            | Postfach-Einstellungen, Anbieter stellt Plus-Adressen nicht zu, oder Mails an die falsche geheime Adresse.         |
| Uploads scheitern mit „zu groß“                            | `UPLOAD_MAX_MB`, und `client_max_body_size` in nginx.                                                              |
| Hinter einer Firmen-Firewall werden keine Seiten abgerufen | `HTTPS_PROXY` / `HTTP_PROXY` setzen (und `NO_PROXY` für interne Hosts); das Log zeigt beim Start „Outgoing proxy“. |
| KI-Test schlägt fehl                                       | Die Adresse muss vom Hort-Container aus erreichbar sein (z. B. `http://ollama:11434` in derselben Compose-Datei).  |
