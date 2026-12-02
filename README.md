# Kanban

Ein schlankes Kanban-Board für den Browser, angelehnt an Trello, für eine Person.

- **Übersicht** mit allen Boards, in **Gruppen** sortiert, mit **Favoriten** und „Zuletzt geöffnet“. Boards lassen sich zwischen Gruppen ziehen.
- **Boards** mit eigenen **Listen**, die du anlegst, umbenennst und per Ziehen anordnest.
- **Karten** mit Titel, Beschreibung (Links werden anklickbar), **Bildern und Screenshots** (einfügen mit Strg+V oder hineinziehen), **Deadline** mit Uhrzeit und Haken, und **Priorität** (Hoch, Mittel, Niedrig).
- **Schnell eintragen**: „Trailer schneiden !1 bis 24.12.“
- **Hintergründe**: Farbe und dezentes Muster pro Board.
- **Archiv** pro Board, **Filter** für Karten.
- **Offline** nutzbar und als App installierbar, am PC wie am Handy (Ziehen auf dem Handy: kurz halten, dann ziehen).
- **Synchronisation** zwischen Geräten über ein eigenes privates GitHub-Repository. Der Zugangsschlüssel bleibt im Browser des jeweiligen Geräts.

Alle Daten liegen lokal im Browser und im eigenen privaten Repository. Diese Seite speichert und sieht nichts davon.

## Entwicklung

```
npm install
npm run dev      # lokal starten
npm test         # Tests
npm run build    # Produktionsstand in dist/
```

Gebaut mit React, TypeScript und Vite.
