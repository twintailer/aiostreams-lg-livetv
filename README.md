# AIOStreams für LG-Fernseher mit schnellem Live-TV

Inoffizielles Update der [AIOStreams-App 0.18.0](https://github.com/Viren070/AIOStreams/tree/webos-v0.18.0) für webOS. Version 0.18.3 verkürzt bei passenden HLS-Sendern den Start und den Abstand zum Live-Signal.

Auf einem LG mit webOS 6 und fünf Sekunden langen Videostücken dauerte es bei drei Sendern vom Tastendruck bis zum laufenden Bild ungefähr **1,4 bis 1,7 Sekunden**. Die App meldete den Start schon nach 0,8 bis 1,1 Sekunden. Die Bildzeiten sind aus den Bildzählern des Fernsehers geschätzt. Sender, Netzwerk und Gerät beeinflussen diese Werte.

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

Version 0.18.3 stellt dem Player auf dem Fernseher eine kürzere Startliste bereit. Sie enthält in diesem Beispiel die letzten drei Stücke, also rund **15 Sekunden** plus den zeitlichen Versatz beim Anbieter. Der Zeitsprung entfällt. Die Liste wächst beim Nachladen wieder mit, damit der Player bei kurzen Netzschwankungen noch auf ältere Stücke zugreifen kann.

- Die App bearbeitet nur die Liste im Arbeitsspeicher. Der Fernseher lädt die Videodaten direkt vom jeweiligen Anbieter. Es ist kein zusätzlicher Server nötig.
- Der neue Start greift bei einfachen Live-HLS-Listen mit einer Qualitätsstufe. Bei mehreren Varianten, separaten Tonspuren, Verschlüsselung oder ungeeigneten Listen bleibt die bisherige Wiedergabe erhalten. Listen über 90 Sekunden laufen über den normalen Player.
- Wenn die kurze Liste nicht startet oder keine neuen Stücke mehr ankommen, öffnet die App den ursprünglichen Stream erneut. Dabei kann es länger dauern.
- Die Änderung betrifft Live-TV. Filme und Serien verwenden weiter den bisherigen Wiedergabeweg.

## Build und Tests

Der [Release-Workflow](.github/workflows/release.yml) prüft das offizielle IPK per SHA-256 und baut [Renderer v0.9.1](https://github.com/AIOStreams/renderer/tree/591e0909ed8ba7d33015b063489ca8b2ef57d382) mit [renderer.patch](renderer.patch). Der Patch erweitert den vorhandenen lokalen HTTP-Server um eine aktualisierbare Liste. Er lauscht nur auf 127.0.0.1 und erzeugt für jeden Start einen zufälligen Pfad.

[patch.py](patch.py) fügt [live.js](live.js) und den Rückfall auf die bisherige Wiedergabe in die originale `start.js` ein. [start.patch](start.patch) zeigt die gesamte Änderung zur Ansicht. Mit der erzeugten `app/start.js` führt `node --test test.cjs` die Tests ohne Fernseher oder echte Senderadressen aus. [build.mjs](build.mjs) packt die Dateien mit dem neuen Renderer und der Versionsnummer als IPK.

## Lizenz

AGPL-3.0 wie das Original. Quellen sind [AIOStreams webOS 0.18.0](https://github.com/Viren070/AIOStreams/tree/webos-v0.18.0) und [Renderer v0.9.1](https://github.com/AIOStreams/renderer/tree/v0.9.1). Diese Version ist unabhängig vom AIOStreams-Projekt. Bitte Probleme mit diesem Update hier melden und private Senderadressen aus Protokollen entfernen.
