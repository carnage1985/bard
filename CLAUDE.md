# Bard – Hinweise für Claude

Discord-Bot für einen Spiele-/D&D-Server (Node, CommonJS, discord.js 14, keine Datenbank, nur JSON-Dateien). Texte und Logs deutsch mit Emoji, Zeitzone Europe/Vienna. Das Repo ist öffentlich: keine Secrets committen.

## Wegweiser: nur lesen, was die Aufgabe braucht
| Aufgabe | Lesen |
|---|---|
| Chat, `/voicewait`, `/dndchar`, `/serverstatus`, `/cls`, Event-Autostart, Logging, Env, Betrieb | passender Abschnitt in `docs/features.md`, dann nur die dort genannte Datei |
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
src/web/                 Live-Spielplan (HTTP + SSE), ein Server für alle Spiele
test/                    node --test
```

## Spielmodi (Secret Hitler `/sh`, Werwolf `/ww`)
Gespielt wird im Sprachkanal, Aktionen laufen über Buttons/Auswahlmenüs (customId `<präfix>:<aktion>:<guildId>:<arg>`, Präfix `sh`/`ww`), Geheimes per DM (Fallback: Button „Meine Aktion“, ephemeral), der öffentliche Spielplan ist eine Webseite auf dagon.at.
Werwolf: Die Engine kennt keine konkrete Rolle. **Eine Rolle = eine Datei** in `roles/<village|wolves|neutral>/`, automatisch geladen; Lobby-Menü und Prompts füllen sich daraus.

### Werwolf-Ablauf (Discord)
Lobby mit Host-Optionen (Spezialrollen, Wolfsanzahl, Zeitprofil, Rollen aufdecken) → Nacht (alle server-gemutet, Wölfe im privaten Thread, Aktionen per DM) → Tag (Diskussion, Abstimmung per Button + ephemeres Menü) → Phasen-Timer: `state.deadline` ist persistiert, ein Tick alle 5 s ruft bei Ablauf `forceAdvance()`. Aktionen pro Server werden per Lock serialisiert. Bot-Rechte: Private Threads erstellen, Threads verwalten, Mitglieder stummschalten (Fallbacks vorhanden).

## Sprachaufnahme (`/record start|stop`)
`src/jobs/record.js` (Discord-Schicht) + `src/utils/recording.js` (reine Helfer, getestet): Bard tritt dem Sprachkanal bei (`@discordjs/voice`, braucht Node ≥ 22.12 und bringt Discords Pflicht-Verschlüsselung DAVE mit), schaltet alle server-stumm und markiert sie im Kanal des Befehls. **Zustimmung = Klick auf „Zustimmen & entmuten“** (Server-Mute kann man nicht selbst aufheben); nur wer geklickt hat, wird abonniert und aufgenommen, wer startet gilt als zugestimmt. Ende per `/record stop`, wenn außer Bots niemand mehr im Kanal ist oder der Bot getrennt wird.
- Ablage: `DATA_DIR/recordings/<guildId>/<datum>_<kanal>/<userId>.ogg` (Opus-Pakete unverändert in Ogg, ohne Decoder/ffmpeg) + `session.json` (Teilnehmer, Charaktername aus `/dndchar`, Zeitindex). **Stille wird nicht gespeichert**: `segments` = ab Dateiposition `a` (ms) gilt Session-Zeit `t` (ms) – damit lassen sich Transkripte mehrerer Spuren zeitlich mischen.
- Eigene Stummschaltungen stehen in `recordMutes.json` und werden beim Stopp, beim Kanalwechsel bzw. nächsten Betreten eines Sprachkanals und nach einem Neustart aufgehoben; fremde Stummschaltungen bleiben unangetastet.
- Rechte: Standard nur Administratoren (`setDefaultMemberPermissions`), bewusst **ohne** zusätzliche Prüfung im Code, damit eine Rolle über Servereinstellungen → Integrationen freigeschaltet werden kann. Bot braucht im Kanal: Verbinden, Mitglieder stummschalten.
- Ein Deploy (Push auf `main`) startet den Container neu und beendet eine laufende Aufnahme; die Spuren bis dahin bleiben abspielbar. Transkription/Zusammenfassung sind noch nicht umgesetzt (geplant: Whisper lokal).
- Der echte Audio-Empfang ist nur mit Fake-Client und echten Opus-Paketen getestet – vor dem ersten Spielabend einmal mit echten Accounts ausprobieren.

## Konventionen
- Spiellogik = reine Engine ohne Discord-Abhängigkeit, Zufall nur über übergebenen `rng`, Zustand JSON-serialisierbar (Persistenz/Neustart); getestet mit `npm test` (`node --test`).
- Illegale Züge werfen einen Error, Aktionen geben Events zurück (Events mit `to` sind privat).
- Geheimnisse nur per DM/Ephemeral, nie in `publicView`/Board-State.
- Neuer Befehl: `src/jobs/listCommand.js` ergänzen. Die `/list`-Antwort ist eine einzige Nachricht, Discord erlaubt 2000 Zeichen (derzeit rund 1780).
- Neue Testdatei: in `package.json` unter `scripts.test` eintragen, die Dateien sind dort einzeln aufgelistet.
- Neue Env-Variable: auch in `docker-compose.yml`, dort wird nur durchgereicht, was aufgelistet ist.
- Persistenz in `DATA_DIR` (Docker-Volume `/data`) über `src/utils/dataFilePath.js`; laufende Spiele überleben Neustarts.
- Push/Merge auf `main` baut `carnages/bard:latest` und deployt den Bot neu (auch bei reinen Doku-Änderungen). Die CI führt keine Tests aus, also vorher lokal testen.
- Secret Hitler: CC BY-NC-SA 4.0, Credit im Board-Footer und in `/sh regeln` behalten, nur nicht-kommerziell. Werwolf: keine geschützten Kartennamen/Artworks.
- Discord-Teile der Spiele wurden bisher nur mit Fake-Clients getestet; vor Spielabenden einmal mit echten Accounts durchspielen.
- Doku aktuell halten: Verhalten in `docs/features.md`, hier nur, was fast jede Aufgabe braucht.
