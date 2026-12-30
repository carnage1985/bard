# Spiele: Stand, Entscheidungen, Roadmap

Secret Hitler (`/sh`, 5–10 Spieler) und Werwolf (`/ww`, 5–16 Spieler) sind umgesetzt. Rollen: `werewolf-roles.md`.

## Entscheidungen
- Buttons statt Spracherkennung; der Sprachkanal dient nur zum Reden, der Bot spricht dort nicht.
- Ein Spiel pro Server. Zugriffsschutz des Web-Boards ist der 12-stellige Hex-Code in der URL.
- Wolf-Absprache in einem privaten Thread (Fallback: nur DM). Nachts sind alle server-gemutet, Tote bleiben es.
- Zeitsteuerung nur bei Werwolf: Die Discord-Schicht setzt `state.deadline` (persistiert) und ruft `forceAdvance()`, die Engine kennt keine Uhr.
- Ein `.command` pro Job-Datei, daher derzeit ein Command je Spiel.

## Aufbau eines Spiels
1. **Engine** `src/games/<spiel>/engine.js`: reine Funktionen auf einem JSON-Zustand. Aktionen prüfen, werfen bei illegalem Zug und geben Events zurück. Dazu `publicView(s)` (ohne Geheimnisse), `roleInfo(s, id)` und bei Bedarf `waitingFor(s)`.
2. **Discord-Schicht** `src/jobs/<spiel>.js` mit eigenem customId-Präfix. Fester Aufbau in beiden Spielen: `handleCommand` / `handleComponent` → Engine-Aktion → `advance(game, events)` → `announce` (öffentliche Texte) und `sendPrompt`/`promptFor` (Privates).
3. **Kern** `src/games/core/`: `sessions` (get/set/remove/persist/restore), `messenger` (say/dm/deliverPrivate/setMute, `row`/`btn`/`playerSelect`), `lobby` (nur der Host ist automatisch dabei, join/leave/begin).
4. **Web-Renderer** `src/web/public/<spiel>.js` mit `registerRenderer(type, fn)`, dazu Eintrag in `board.html` und in der `ROUTE`-Whitelist von `boardServer.js`.
5. **Tests** inkl. Zufallssimulation, eingetragen in `package.json`. `/list` und Doku ergänzen.

Discord-Schicht danach mit Fake-Client prüfen und einmal mit echten Accounts durchspielen.

## Offen
- Gemeinsamer `/game`-Command mit Spielregister (Idee: `/game start spiel:<auswahl>`, `/sh` als Alias behalten). Dafür Prompt-/DM-Fallback und Vote-Message aus den Job-Dateien in den Kern heben.
- Weitere Spiele: Avalon/Resistance (nah an Secret Hitler), Spyfall/Insider, Codenames. Kriterium: wenig Echtzeit, viel Rollen-Geheimnis.
- Werwolf-Ideen: Amor, TTS-Ansagen, Verzögerung, damit tote Spezialrollen nicht durch fehlende Prompts auffallen.
