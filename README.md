# AIOStreams für LG-Fernseher mit schnellem Live-TV

Inoffizielle Version der [AIOStreams](https://github.com/Viren070/AIOStreams)-App 0.18.0 für LG-Fernseher (webOS). Sie ändert genau eine Sache: Live-Sender (HLS) starten nach etwa 2,5 statt 15 Sekunden.

## Installieren

1. Im **Homebrew Channel** oben rechts das Zahnrad öffnen und **Add repository** wählen.
2. Diese Adresse eintragen:

   ```
   https://raw.githubusercontent.com/twintailer/aiostreams-lg-livetv/main/apps.json
   ```

3. Zurück zur Liste, **AIOStreams (schnelles Live-TV)** öffnen und **Install** drücken.

Ist AIOStreams schon installiert, wird die App nur aktualisiert. Die Anmeldung bleibt erhalten.

## Gut zu wissen

- Sender laufen weiter hinter der Echtzeit als vorher: um die Länge der Senderliste, oft 30 bis 60 Sekunden.
- Klappt der schnelle Start bei einem Sender nicht, öffnet ihn die App wie bisher. Listen, die mehr als 90 Sekunden zurückreichen, öffnet sie immer wie bisher.
- Getestet auf einem LG-Fernseher mit webOS 6.
- Ein Update aus dem offiziellen Repository ersetzt diese Version.

## Warum das hilft

LG's player decodes a live playlist from its beginning up to the point where playback starts, usually three segments before the end. With a 50 second playlist that is about 15 seconds of work before the first picture. This build starts at the beginning of the playlist instead, retries when the player gets stuck, and shows the picture once it runs smoothly. The whole change is in [`start.patch`](start.patch).

## Build

The [release workflow](.github/workflows/release.yml) downloads the official 0.18.0 package, checks its SHA-256, applies `patch.py` to `start.js` and packs it again with `build.mjs`. Nothing else in the package changes, apart from the version number.

## License

AGPL-3.0, like the original. Sources: [AIOStreams `webos-v0.18.0`](https://github.com/Viren070/AIOStreams/tree/webos-v0.18.0), [renderer `v0.9.1`](https://github.com/AIOStreams/renderer/tree/v0.9.1). Not affiliated with the AIOStreams project; please report problems with this build here, not there.
