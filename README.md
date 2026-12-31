# AIOStreams für LG-Fernseher mit schnellem Live-TV

Inoffizielles Update der [AIOStreams-App 0.18.0](https://github.com/Viren070/AIOStreams/tree/webos-v0.18.0) für webOS. Die aktuell veröffentlichte Version steht in [apps.json](apps.json).

## Neu in 0.18.7

Bei Live-TV mit 720 × 576 Pixeln kann webOS das Pixelverhältnis nur an die Bildausgabe melden. Wenn die Playerdaten die Breite unverändert lassen, fragt die App den optionalen [lokalen Helfer](sd-ratio.js) nach der Anzeigebreite. Bei 16:11 ergeben sich gerundet 1047 × 576. Damit nutzt das Bild auf einem UHD-Fernseher die volle Breite, ohne seitlich etwas abzuschneiden. Ein 4:3-Signal mit 16:15 ergibt 768 × 576.

Der Helfer läuft separat auf demselben TV und benötigt Zugriff auf `com.webos.service.videooutput/getStatus`. Das IPK installiert ihn nicht. Er antwortet nur auf `127.0.0.1:18765/sd` mit der Breite des aktiven AIOStreams-SD-Bildes oder 0. Die App sendet keine Senderadresse. Ohne Helfer gelten weiterhin die Playerdaten. Filme und Serien bleiben unverändert.

## Neu in 0.18.6

Live-TV berücksichtigt jetzt das Pixelverhältnis des Senders. Bei SPORT1 HD kann das Signal mit 1280 × 1080 Bildpunkten übertragen werden, die auf dem Fernseher ein 16:9-Bild ergeben. Die App richtet das Videofenster und die sichtbare Fläche gemeinsam aus, damit keine schwarzen Ränder rund um das Bild entstehen.

Filme und Serien behalten ihre bisherige Darstellung. Schwarze Balken, die bereits im Sendebild enthalten sind, bleiben sichtbar.

## Neu in 0.18.5

Mit den Pfeiltasten der Magic Remote wechselst du in AIOStreams direkt zur Tastennavigation. Der Zeiger verschwindet und die bisherige Mausauswahl wird aufgehoben. Kleine Bewegungen beim Drücken oder Halten einer Taste ändern die Auswahl nicht mehr.

Um wieder mit dem Zeiger zu navigieren, bewege die Fernbedienung bewusst oder verwende das Mausrad. Die Änderung gilt nur innerhalb der App.

## Neu in 0.18.4

- **Schließen der App.** Der Grafikthread erhält ein ausdrückliches Stoppsignal. Zuvor wartete er beim Beenden auf eine Verbindung, die er selbst offen hielt. Der Renderer kann das Grafikfenster jetzt nach dem Ende dieses Threads freigeben.
- **Senderwechsel.** Nach einem erfolgreichen Start kann der LG bei weiteren Sendern derselben Quelle den Player vorbereiten, während die App die aktuelle HLS-Liste anfordert. Bei unbekannten Quellen wartet die App zunächst bis zu 45 Millisekunden auf die Liste. Nach einem Fehlschlag prüft sie die Quelle beim nächsten Mal wieder vollständig.
- **Grenzen.** Der Gewinn ist bei schnellen Antworten klein. Je länger das Abrufen der Liste dauert, desto mehr davon kann mit dem Aufbau des Players zusammenfallen. Die App lädt erst nach der Senderwahl. Es gibt keine Hintergrundwiedergabe anderer Sender.

Im Vergleich auf einem LG mit webOS 6 lag die Zeit vom Start des Players bis zum laufenden Bild bei schnellen Antworten im Mittel bei 1,13 Sekunden mit dem bisherigen Ablauf und 1,10 Sekunden mit parallelem Start (je fünf Versuche). Mit 280 Millisekunden zusätzlicher Wartezeit auf die Liste waren es 1,39 und 1,13 Sekunden (je drei Versuche). Die Werte sind aus den Bildzählern geschätzt. Für die Bedienung ab Tastendruck kommt die Zeit der Oberfläche hinzu.

## Installation über den Homebrew Channel

1. Im Homebrew Channel oben rechts das Zahnrad öffnen und **Add repository** wählen.
2. Diese Adresse eintragen

   ```
   https://raw.githubusercontent.com/twintailer/aiostreams-lg-livetv/main/apps.json
   ```

3. Zurück zur Liste, **AIOStreams (schnelles Live-TV)** öffnen und installieren oder aktualisieren.

Das Paket verwendet die App-ID der offiziellen App. Eine vorhandene Installation wird aktualisiert. Ein Update aus dem offiziellen Repository kann diese Version wieder ersetzen.

## Wie der Start funktioniert

Der LG-Player decodiert beim Öffnen einer Live-Liste auch ältere Stücke vor dem gewünschten Startpunkt. Version 0.18.2 startet deshalb am Anfang der Liste und korrigiert die Uhr mit einem Zeitsprung. Bei einer Liste mit zehn Stücken zu je fünf Sekunden ergibt das rund 50 Sekunden Rückstand.

Seit Version 0.18.3 stellt die App dem Player auf dem Fernseher eine kürzere Startliste bereit. Sie enthält in diesem Beispiel die letzten drei Stücke, also rund **15 Sekunden** plus den zeitlichen Versatz beim Anbieter. Der Zeitsprung entfällt. Die Liste wächst beim Nachladen wieder mit, damit der Player bei kurzen Netzschwankungen noch auf ältere Stücke zugreifen kann.

- Die App bearbeitet nur die Liste im Arbeitsspeicher. Der Fernseher lädt die Videodaten direkt vom jeweiligen Anbieter. Es ist kein zusätzlicher Server nötig.
- Der neue Start greift bei einfachen Live-HLS-Listen mit einer Qualitätsstufe. Bei mehreren Varianten, separaten Tonspuren, Verschlüsselung oder ungeeigneten Listen bleibt die bisherige Wiedergabe erhalten. Listen über 90 Sekunden laufen über den normalen Player.
- Wenn die kurze Liste nicht startet oder keine neuen Stücke mehr ankommen, öffnet die App den ursprünglichen Stream erneut. Dabei kann es länger dauern.
- Die Änderung betrifft Live-TV. Filme und Serien verwenden weiter den bisherigen Wiedergabeweg.

## Build und Tests

Der [Release-Workflow](.github/workflows/release.yml) prüft das offizielle IPK per SHA-256 und baut [Renderer v0.9.1](https://github.com/AIOStreams/renderer/tree/591e0909ed8ba7d33015b063489ca8b2ef57d382) mit [renderer.patch](renderer.patch). Der Patch steuert den Zeiger über SDL, korrigiert das Beenden des Grafikthreads und erweitert den vorhandenen lokalen HTTP-Server um eine aktualisierbare Liste. Er lauscht nur auf 127.0.0.1 und erzeugt für jeden Start einen zufälligen Pfad.

Der Workflow testet den Wechsel zur Tastennavigation, das Halten von Pfeiltasten und die Rückkehr zur Maussteuerung mit den Rust-Tests in `crates/webos/src/navigation.rs`.

[patch.py](patch.py) fügt [live.js](live.js), die optionale [SD-Korrektur](sd.js) und den Rückfall auf die bisherige Wiedergabe in die originale `start.js` ein. [start.patch](start.patch) zeigt die gesamte Änderung zur Ansicht. Mit der erzeugten `app/start.js` führt `node --test test.cjs` die Tests ohne Fernseher oder echte Senderadressen aus. [build.mjs](build.mjs) packt die Dateien mit dem neuen Renderer und der Versionsnummer als IPK.

## Lizenz

AGPL-3.0 wie das Original. Quellen sind [AIOStreams webOS 0.18.0](https://github.com/Viren070/AIOStreams/tree/webos-v0.18.0) und [Renderer v0.9.1](https://github.com/AIOStreams/renderer/tree/v0.9.1). Diese Version ist unabhängig vom AIOStreams-Projekt. Bitte Probleme mit diesem Update hier melden und private Senderadressen aus Protokollen entfernen.
