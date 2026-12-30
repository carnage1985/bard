// src/jobs/listCommand.js
const { SlashCommandBuilder, MessageFlags } = require('discord.js');

const command = new SlashCommandBuilder()
  .setName('list')
  .setDescription('Zeigt alle verfügbaren Befehle.');

module.exports = (client, logger = console) => {
  client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'list') return;

    const lines = [
      '📋 **Verfügbare Befehle:**',
      '',
      '`/ping`',
      '→ Zeigt die Bot-Latenz an.',
      '',
      '`/list`',
      '→ Zeigt diese Befehlsübersicht.',
      '',
      '`/dndchar set channel: user: name:`',
      '`/dndchar remove channel: user:`',
      '`/dndchar list [channel:]`',
      '→ Verwaltet D&D-Charakternamen für Sprachkanäle. *(Benötigt: Manage Nicknames oder Manage Server)*',
      '',
      '`/voicewait set channel: minutes:`',
      '`/voicewait remove channel:`',
      '`/voicewait list`',
      '`/voicewait setrole role:` / `clearrole`',
      '→ Pingt (Ping-Rolle oder @here), wenn jemand alleine im Sprachkanal wartet. Die Person wird vorher per DM gefragt, ohne Antwort geht der Ping nach 30 s raus. *(Benötigt: Manage Channels oder Manage Server)*',
      '`/voicewait anmelden` / `abmelden` / `wiederfragen`',
      '→ Ping-Rolle für dich an-/abschalten bzw. „Nie pingen“ aufheben. *(Für alle)*',
      '',
      '`/cls [channel:]`',
      '→ Löscht alle Nachrichten des Bots im Kanal (Standard: aktueller Kanal, auch Text-Chat von Sprachkanälen). *(Benötigt: Nachrichten verwalten)*',
      '',
      '`/testnotification message:`',
      '→ Sendet eine Test-DM an den Bot-Besitzer. *(Benötigt: Administrator)*',
      '',
      '`/serverstatus set seconds: [channel:]`',
      '`/serverstatus remove`',
      '`/serverstatus refresh`',
      '`/serverstatus list`',
      '`/serverstatus test`',
      '→ Postet ein regelmäßig aktualisiertes Server-Status-Embed. *(Benötigt: Manage Channels oder Manage Server)*',
      '',
      '`/sh start` · `/sh status` · `/sh abbrechen` · `/sh regeln`',
      '→ Secret Hitler im Sprachkanal spielen (Rollen per DM, Spielplan als Webseite).',
      '',
      '`/ww start` · `/ww status` · `/ww abbrechen` · `/ww regeln`',
      '→ Werwolf im Sprachkanal (Rollen per DM, nachts stumm, Wolfs-Thread, Optionen in der Lobby).',
      '',
      '`/record start` · `/record stop`',
      '→ Nimmt deinen Sprachkanal auf, eine Spur pro Person. Alle werden stummgeschaltet; aufgenommen wird nur, wer auf „Zustimmen & entmuten“ klickt. *(Standard: nur Administratoren)*',
      '',
      '`/chat message:` oder **@Bot** <Nachricht>',
      '→ Chattet mit dem Bot via AI. Schreibe `reset` als Nachricht um den Verlauf zu löschen.',
    ];

    try {
      await interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
      logger.info(`📋 /list-Command ausgeführt von ${interaction.user.tag}`);
    } catch (err) {
      logger.error('❌ Fehler im /list-Command:', err);
    }
  });
};

module.exports.command = command;
