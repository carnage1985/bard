# Bard – Hinweise für Claude

Discord-Bot für einen Spiele-/D&D-Server (Node, CommonJS, discord.js 14, keine Datenbank, nur JSON-Dateien). Texte und Logs deutsch mit Emoji, Zeitzone Europe/Vienna. Das Repo ist öffentlich: keine Secrets committen.

## Wegweiser: nur lesen, was die Aufgabe braucht
| Aufgabe | Lesen |
|---|---|
| Chat, `/voicewait`, `/musik`, `/dndchar`, `/serverstatus`, `/cls`, Event-Autostart, Logging, Env, Betrieb | passender Abschnitt in `docs/features.md`, dann nur die dort genannte Datei |
| Werwolf-Rolle | `docs/werewolf-roles.md` + `src/games/werewolf/roles/_template.js` (Engine nicht nötig) |
| Werwolf-/Secret-Hitler-Regeln | `src/games/<spiel>/engine.js` + zugehöriger Test |
| Discord-Ablauf eines Spiels | `src/jobs/werewolf.js` bzw. `secretHitler.js` (groß): erst `grep -n "^  // ------\|^  async function"`, dann Abschnitt lesen |
| Neues Spiel, `/game`-Command | `docs/games-concept.md` |
| Web-Spielplan | `src/web/boardServer.js`, `src/web/public/<spiel>.js` |

Nie ganz lesen: `package-lock.json`. `npm test` mit `| tail -9` aufrufen, bei Fehlern gezielt nachsehen.

## Aufbau
```
src/index.js             Client, Logger, Fehler-Handler, Login
src/events/ready.js      lädt alle src/jobs/*.js, registriert Slash-Commands global
src/jobs/                ein Feature pro Datei: module.exports = (client, logger) => {}, optional EIN .command
src/utils/               JSON-Stores, Logger, Fehler-DMs, Gemini, Hosting-Server
src/games/core/          store (games.json), sessions (ein Spiel pro Server, Feld `type`), messenger, lobby
src/games/<spiel>/       reine Engine; werewolf zusätzlich setup.js, teams.js, roles/
src/music/               Puffer und Empfang für /musik
src/web/                 Live-Spielplan (HTTP + SSE), ein Server für alle Spiele
test/                    node --test
```

## Spielmodi (Secret Hitler `/sh`, Werwolf `/ww`)
Gespielt wird im Sprachkanal, Aktionen laufen über Buttons/Auswahlmenüs (customId `<präfix>:<aktion>:<guildId>:<arg>`, Präfix `sh`/`ww`), Geheimes per DM (Fallback: Button „Meine Aktion“, ephemeral), der öffentliche Spielplan ist eine Webseite auf dagon.at.
Werwolf: Die Engine kennt keine konkrete Rolle. **Eine Rolle = eine Datei** in `roles/<village|wolves|neutral>/`, automatisch geladen; Lobby-Menü und Prompts füllen sich daraus.

### Werwolf-Ablauf (Discord)
Lobby mit Host-Optionen (Spezialrollen, Wolfsanzahl, Zeitprofil, Rollen aufdecken) → Nacht (alle server-gemutet, Wölfe im privaten Thread, Aktionen per DM) → Tag (Diskussion, Abstimmung per Button + ephemeres Menü) → Phasen-Timer: `state.deadline` ist persistiert, ein Tick alle 5 s ruft bei Ablauf `forceAdvance()`. Aktionen pro Server werden per Lock serialisiert. Bot-Rechte: Private Threads erstellen, Threads verwalten, Mitglieder stummschalten (Fallbacks vorhanden).

## Konventionen
- Spiellogik = reine Engine ohne Discord-Abhängigkeit, Zufall nur über übergebenen `rng`, Zustand JSON-serialisierbar (Persistenz/Neustart); getestet mit `npm test` (`node --test`).
- Illegale Züge werfen einen Error, Aktionen geben Events zurück (Events mit `to` sind privat).
- Geheimnisse nur per DM/Ephemeral, nie in `publicView`/Board-State.
- Neuer Befehl: `src/jobs/listCommand.js` ergänzen. Die `/list`-Antwort ist eine einzige Nachricht, Discord erlaubt 2000 Zeichen (derzeit rund 1940).
- Neue Testdatei: in `package.json` unter `scripts.test` eintragen, die Dateien sind dort einzeln aufgelistet.
- Neue Env-Variable: auch in `docker-compose.yml`, dort wird nur durchgereicht, was aufgelistet ist.
- Persistenz in `DATA_DIR` (Docker-Volume `/data`) über `src/utils/dataFilePath.js`; laufende Spiele überleben Neustarts.
- Kein automatisches Deploy und keine CI: Ein Merge auf `main` ist erst live, wenn das Image in Portainer aus dem Git-Repo neu gebaut wird. Nach Code-Änderungen darauf hinweisen, Tests vorher lokal ausführen.
- Secret Hitler: CC BY-NC-SA 4.0, Credit im Board-Footer und in `/sh regeln` behalten, nur nicht-kommerziell. Werwolf: keine geschützten Kartennamen/Artworks.
- Discord-Teile der Spiele wurden bisher nur mit Fake-Clients getestet; vor Spielabenden einmal mit echten Accounts durchspielen.
- Doku aktuell halten: Verhalten in `docs/features.md`, hier nur, was fast jede Aufgabe braucht.
