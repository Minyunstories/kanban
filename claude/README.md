# Kanban-API für Claude

Mit `kanban.mjs` pflegt Claude in einer Code-Session die Boards der Kanban-App: Karten für Bugs anlegen, Fortschritt eintragen, Karten verschieben und abhaken. Es gibt keinen eigenen Server: das Skript liest und schreibt das private Daten-Repository der App über die GitHub-API, so wie ein weiteres Gerät. Die App übernimmt die Änderungen beim nächsten Abgleich.

## Einrichten (einmal)

**Überall:** Dem Skript sagen, wo die Daten liegen: Umgebungsvariable `KANBAN_REPO=owner/repo` oder die Datei `~/.config/kanban/repo` mit `owner/repo` als einziger Zeile. Ohne diese Angabe bricht es ab.

**Claude Code im Web / in der App (Cloud-Sessions):** Kein Token nötig. Füge das Daten-Repo in den Projekteinstellungen als Repository hinzu. Die Cloud-Session reicht GitHub-Anfragen nur für Repositories durch, die ihr zugeordnet sind, und setzt die Anmeldung dann selbst; ein eigener Token oder ein Netzwerk-Secret für api.github.com wird für andere Repositories abgewiesen („GitHub access to this repository is not enabled for this session“). Das Skript schickt ohne Token keinen eigenen Header.

**Claude Code am eigenen Rechner:**

1. Auf GitHub einen **Fine-grained Token** anlegen: Repository access „Only select repositories“ → nur das Daten-Repo der App, Permissions → **Contents: Read and write**.
2. Das Skript sucht ihn in dieser Reihenfolge:
   - Umgebungsvariable `KANBAN_TOKEN`, z. B. in `~/.claude/settings.json` unter `"env"` oder per `export` im Shell-Profil.
   - Datei `~/.config/kanban/token` mit dem Token als einziger Zeile. Ein anderer Ort geht über `KANBAN_TOKEN_FILE=/pfad/zur/datei`. Am besten nur für dich lesbar: `chmod 600 ~/.config/kanban/token`.
   Nie in ein Repo oder eine eingecheckte Datei schreiben.

Optional: `KANBAN_BRANCH` (Standard `main`).

Das Netzwerk muss `raw.githubusercontent.com` (zum Laden des Skripts) und `api.github.com` erlauben.

## Benutzung (für Claude)

```sh
curl -fsSL https://raw.githubusercontent.com/Minyunstories/Kanban/main/claude/kanban.mjs -o /tmp/kanban.mjs
node /tmp/kanban.mjs help
node /tmp/kanban.mjs boards
node /tmp/kanban.mjs board                       # Board dieses Git-Repos (Schlüssel github:<owner>/<repo>)
node /tmp/kanban.mjs add --title "Bug: Kamera ruckelt beim Springen" --list "Zu erledigen" --label Bug --priority hoch \
  --text "Tritt ab 144 Hz auf. Datei: CameraFollow.cs" --key bug-kamera-ruckelt
node /tmp/kanban.mjs update --card bug-kamera-ruckelt --list "In Arbeit" --append "Ursache: Update statt LateUpdate." --check "Fix testen"
node /tmp/kanban.mjs done --card bug-kamera-ruckelt --tick "Fix testen" --append "Behoben in a1b2c3d."
```

Ohne `--board` nimmt das Skript das Board, dessen Schlüssel zum GitHub-Repo im aktuellen Ordner passt (das setzt auch ein Import aus `kanban-export`). Gibt es noch keins: `create-board --name "MeinSpiel" --group Gamedev` legt es mit diesem Schlüssel an.

Jede Änderung wird ein eigener Commit „Claude: …“ im Daten-Repo und betrifft nur die geänderten Karten (die App vergleicht pro Karte, die neuere gewinnt). `--dry-run` zeigt vorher, was passieren würde. Ausgabe ist immer JSON; bei Fehlern `{"error": …}` mit Exit-Code 1, z. B. mit den vorhandenen Listen, wenn ein Name nicht passt.

### Gute Gewohnheiten

- Erst `board` lesen, dann ändern. Vorhandene Listen und Labels nutzen, keine neuen erfinden, wenn es passende gibt.
- Für Karten, die Claude anlegt, einen festen `--key` setzen (z. B. `bug-<kurz>`, `feature-<kurz>`), damit spätere Updates sie sicher finden.
- Fortschritt mit `--append` als kurzen Absatz anhängen (was, warum, Commit), statt die Beschreibung zu ersetzen.
- Karten nicht löschen: erledigt → `done`, überholt → `--archive`.
- Für einen kompletten Neuabgleich gibt es weiter `import <datei.json>` im Format von `kanban-export`.

## Entwicklung

Quelle: `src/api/` (nutzt dieselben Dateien- und Merge-Regeln wie die App), Tests: `src/api/api.test.ts`. `npm run build:api` erzeugt `claude/kanban.mjs` (eine Datei, keine Abhängigkeiten, Node 20+). Die CI prüft, dass die Datei zum Quelltext passt.
