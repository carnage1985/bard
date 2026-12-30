# Funktionen, Logging, Env, Betrieb

Nachschlagewerk: nur den Abschnitt lesen, der zur Aufgabe passt. Die Spiele stehen in `CLAUDE.md` und `games-concept.md`.

## KI-Chat: `src/jobs/geminiChat.js`
`/chat` und @Bard (Dateiname historisch, läuft über **Groq**, Modell in `MODEL`). Verlauf pro Kanal nur im RAM: 10 Paare, 30 Min.; `reset` löscht ihn. Ohne `GROQ_API_KEY` werden keine Handler registriert, `/chat` ist bei Discord aber trotzdem sichtbar.

## Voice-Wait: `voiceWaiting.js` (Logik), `voiceWaitingCommand.js`, `utils/voiceWaitingStore.js`
Ping, wenn jemand X Minuten allein im überwachten Sprachkanal sitzt.
- Ablauf: `voiceStateUpdate` oder Scan jede Minute → `inspectChannel` → DM-Rückfrage (`vw:ping|skip|never`, 30 s) → `sendPing`. Keine Antwort oder DMs zu = es wird gepingt.
- Der Ping geht in den Kanal, in dem `/voicewait set` ausgeführt wurde. Hat der Kanal eine Ping-Rolle (`setrole channel: role:`, Feld `roleId` am Kanal-Eintrag), wird nur sie erwähnt, sonst `@here`. Die frühere serverweite Rolle (`__pingRoles`) wird beim Laden einmalig auf die überwachten Kanäle übertragen.
- `anmelden/abmelden` nehmen optional `channel:`. Ohne Kanal: Abmelden gilt überall, Anmelden nur, wenn es genau eine Ping-Rolle gibt, sonst nennt der Bot die Auswahl.
- Der Ping wird gelöscht, sobald die Person geht oder jemand dazukommt. Aktive Pings stehen als `__activePings` im Store und werden nach einem Neustart abgeglichen.
- Rechte: `set/remove/list/setrole/clearrole` Manage Channels oder Manage Server; `anmelden/abmelden/wiederfragen` alle.
- Texte: `utils/gemini.js` formuliert optional nur den Satz. Erwähnungen, Namen und Links setzt der Bot über Platzhalter; ohne Key, bei Fehler oder ungültiger Antwort gilt der Fallback-Text.

## D&D-Namen: `voiceCharacters.js`, `voiceCharactersCommand.js`, `utils/voiceCharactersStore.js`
`/dndchar set/remove/list` (Manage Nicknames oder Manage Server): setzt im Sprachkanal den Charakternamen als Nickname, beim Verlassen zurück. Original-Nicknames liegen nur im RAM: Startet der Bot währenddessen neu, wird nicht zurückgesetzt.

## Server-Status: `serverStatus.js`, `serverStatusCommand.js`, `utils/serverStatusStore.js`, `utils/hostingServers.js`
`/serverstatus set/remove/refresh/list/test` (Manage Channels oder Manage Server): ein Embed pro Server, Intervall 10–3600 s.
- Quelle: `/hosting/<ordner>/server.json` mit `id`, `name`, `icon`, `address`, `container`, `query{type,host,port}`, `maxPlayersFallback`, `activityPath`.
- Containerstatus über den Docker-Socket, Spielerzahlen über gamedig (`source|valve|a2s` → `protocol-valve`). Loopback-Query-Hosts werden durch den Host aus `address` ersetzt.
- Fehlgeschlagene Queries loggen über `logger.debug`, das unser Logger nicht hat, sind also unsichtbar. Zum Prüfen `/serverstatus test`.

## Musik vom PC: `jobs/musik.js`, `music/opusQueue.js`, `music/receiver.js`, `web/public/musik*`
`/musik start|stop` (Standard Manage Server, änderbar unter Servereinstellungen → Integrationen): Bard tritt dem Sprachkanal bei und gibt ephemeral einen Link zur Sendeseite aus.
- Weg: Browser nimmt ein Audiogerät auf (AudioWorklet), kodiert Opus (WebCodecs, 128 kbit/s stereo, 20 ms) und schickt alle 200 ms einen `POST .../<code>/audio`. Bard puffert 400 ms und reicht die Pakete unverändert an Discord weiter, ohne ffmpeg oder Encoder.
- Bewusst POST statt WebSocket: läuft über den vorhandenen Nginx-Block. Das sind rund 5 Zeilen pro Sekunde im Access-Log.
- Zugang: Code im Pfad plus Schlüssel, der im Link nur hinter dem `#` steht und als `Authorization`-Header kommt. Beides gilt nur für diese Übertragung. Ein neuer Tab löst den alten ab.
- Ende: `/musik stop`, Kanal 1 Min. leer, 15 Min. nichts empfangen, Bard getrennt oder neu gestartet (Sitzungen nur im RAM). Wird Bard verschoben, spielt es im neuen Kanal weiter.
- Pro Server gibt es nur eine Sprachverbindung. Jede Funktion, die beitritt, muss vorher `getVoiceConnection(guildId)` prüfen.
- RØDECaster Duo, Musik auf USB 2: Output → Routing → Ausgang USB 2 → Custom, dort alles außer USB 2 abschalten. Dann liefert das Aufnahmegerät von USB 2 am PC nur die Musik. Alternative: Multitrack über RØDEs Virtual-Devices-Treiber (USB 1 Output „Post-Fader“, USB 1 Input „Expanded“). Beides nicht am Gerät getestet.

## Kleinere Befehle und Jobs
- `clsCommand.js`: `/cls` löscht Bot-Nachrichten im Kanal, durchsucht max. 1000 Nachrichten (Manage Messages).
- `testNotificationCommand.js`: `/testnotification`, Test-DM an den Besitzer (Administrator).
- `ping.js`, `listCommand.js`: Latenz, Befehlsübersicht.
- `startEvent.js`: startet alle 15 Min. fällige Discord-Events (höchstens 15 Min. alt) mit „autostart“ in der Beschreibung, postet im Sprachkanal des Events und erwähnt `@Rolle` aus der Beschreibung (Rollenname ohne Leerzeichen). Braucht `GUILD_ID`. Alle Logs, auch Fehler, gehen nur in die Konsole.
- `health.js`: Status-Log um 9 und 21 Uhr.

## Logging und Fehler: `utils/logger.js`, `utils/criticalErrorNotifier.js`
- Konsole + Discord-Kanal `LOG_CHANNEL_ID`, Errors zusätzlich an ntfy. `{ toDiscord: false }` als letztes Argument unterdrückt Discord **und** ntfy. Levels: `info`, `log`, `warn`, `error`.
- Kritische Fehler (Client-/Shard-Fehler, `unhandledRejection`, `uncaughtException`) gehen per DM an den Besitzer; vorübergehende Gateway-Fehler erst ab 3 in 15 Min. Der Prozess läuft nach `uncaughtException` weiter.

## Daten (`DATA_DIR`)
`games.json` (atomar geschrieben, migriert `secretHitler.json`), `voiceWaiting.json`, `voiceCharacters.json`, `serverStatus.json`.

## Env-Variablen
| Variable | Zweck | In `docker-compose.yml` |
|---|---|---|
| `BOT_TOKEN` | Discord-Token (Pflicht) | ja |
| `LOG_CHANNEL_ID` | Log-Kanal | ja |
| `GROQ_API_KEY` | KI-Chat | ja |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Voice-Wait-Texte, Standardmodell in `utils/gemini.js` | ja |
| `WEB_BASE_URL`, `WEB_PORT` | Web-Spielplan und Musik-Sendeseite (`https://dagon.at/sh`, Standard-Port 3000); ohne URL aus | ja |
| `GUILD_ID` | Event-Autostart, ohne Wert übersprungen | **nein** |
| `NTFY_URL`, `NTFY_TOKEN` | Fehler an ntfy | **nein** |
| `OWNER_USER_ID` | wirkt nur bei `/testnotification`; für Fehler-DMs ist die ID in `src/index.js` fest eingetragen | **nein** |
| `HOSTING_DIR` | Standard `/hosting` | nein |
| `DATA_DIR` | im Dockerfile `/data` | nein |

## Betrieb
- Das Image wird in Portainer direkt aus dem Git-Repo gebaut, es gibt keinen automatischen Build. `carnages/bard:latest` auf Docker Hub wird nicht mehr aktualisiert: Beim Neuerstellen des Containers nicht neu pullen, sonst läuft der alte Stand.
- Container mit `network_mode: host`; Mounts: `/data`, `/hosting` (nur lesen), Docker-Socket.
- Nginx: `deploy/nginx/dagon.at-sh.conf` leitet `dagon.at/sh/<code>/` an Port 3000 weiter (SSE: `proxy_buffering off`), auch für Werwolf.
- Intents: Guilds, GuildMembers, GuildVoiceStates, GuildMessages, MessageContent, DirectMessages (GuildMembers und MessageContent im Developer Portal aktivieren).
- Bot-Rechte je nach Funktion: Nachrichten senden/verwalten, @here/Rollen erwähnen, Nicknames verwalten, Rollen verwalten (über der Ping-Rolle), Mitglieder stummschalten, Verbinden und Sprechen, private Threads erstellen, Threads verwalten, Events verwalten.
