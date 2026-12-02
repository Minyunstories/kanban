# Kanban für Unity

Ein andockbares Editor-Fenster, das ein Board der Kanban-App (https://minyunstories.github.io/kanban/) zeigt. Es liest und schreibt dasselbe GitHub-Repository, mit dem sich die App synchronisiert.

## Installieren

1. In Unity: **Window → Package Manager → + → Add package from git URL …**
2. Eintragen: `https://github.com/Minyunstories/Kanban.git?path=/unity`
3. **Window → Kanban** öffnen. Das Fenster dockt sich neben der Scene an; zieh es dorthin, wo du es haben willst. Unity merkt sich den Platz.

Eine neuere Version holst du im Package Manager mit **Update** (oder indem du das Paket entfernst und neu hinzufügst).

## Verbinden

Beim ersten Öffnen fragt das Fenster nach:

- **Repository**: das Daten-Repository aus der App (Einstellungen → Synchronisation), als `besitzer/name`.
- **Token**: ein Fine-grained Token von GitHub (Settings → Developer settings → Fine-grained tokens), nur für dieses Repository, mit **Contents: Read and write**. Der Token aus der App geht auch.

Beides wird nur auf diesem Rechner gespeichert (EditorPrefs), nicht im Unity-Projekt und nicht in Git.

## Was geht

- Board oben links wählen (Favoriten, nach Gruppen). Das Fenster merkt sich das Board pro Unity-Projekt. Liegt das Projekt in einem GitHub-Repository, für das du einen Projekt-Export importiert hast, wird dessen Board von selbst gewählt.
- Karten mit Labels, Priorität (farbiger Rand), Deadline (rot überfällig, gelb heute), Checkliste.
- Karten ziehen (auch zwischen Listen), unten in einer Liste eine neue Karte eintippen + Enter.
- Karte anklicken: Titel, Liste, Priorität, Deadline, erledigt, Labels, Beschreibung, Checkliste ändern, archivieren, oder in der App öffnen.
- **Aktualisieren** lädt neu; das passiert auch von selbst, wenn du ins Fenster zurückkommst.

Bilder, neue Listen, Boards und Löschen bleiben der App vorbehalten („In der App öffnen“).

## Wie es mit der App zusammenspielt

Jede Änderung betrifft genau eine Karte. Das Fenster liest die Datei der Karte frisch, ändert die Karte, gibt ihr einen neuen Zeitstempel (`updatedAt`) und schreibt die Datei zurück. Hat sich die Datei inzwischen geändert (z. B. durch die App), liest es sie neu und wiederholt die Änderung. Die App übernimmt die Karte beim nächsten Abgleich wie die Änderung eines weiteren Geräts: Bei derselben Karte gewinnt die neuere Änderung.

Das Datenformat steht in `KanbanModel.cs` (Dateien `kanban/gruppen.json`, `boards.json`, `listen.json`, `karten/JJJJ-MM.json`).
