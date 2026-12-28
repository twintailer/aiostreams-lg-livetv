Inoffizielles Update für AIOStreams auf LG-Fernsehern mit webOS.

- Der Grafikthread beendet sich vor dem Abbau des Fensters. Damit entfällt der auf webOS 6 reproduzierte Absturz beim Schließen.
- Der Player kann starten, während die App die aktuelle HLS-Liste abruft. Das hilft vor allem bei langsamen Antworten und beim Umschalten zwischen Sendern derselben Quelle.
- Abgebrochene Starts verwerfen verspätete Antworten. Nicht unterstützte Listen verwenden weiterhin den bisherigen Wiedergabeweg.

Das Update verwendet die vorhandene App-ID und ist über den Homebrew Channel oder als IPK erhältlich.
