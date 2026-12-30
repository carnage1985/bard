// /musik: Bard spielt Musik ab, die ein Browser-Tab vom PC schickt (siehe docs/features.md).
const crypto = require('crypto');
const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const discordVoice = require('@discordjs/voice');
const board = require('../web/boardServer');
const { createOpusQueue, FRAME_MS } = require('../music/opusQueue');
const { createReceiver } = require('../music/receiver');

const EPHEMERAL = MessageFlags.Ephemeral;
const IDLE_MS = 15 * 60 * 1000; // so lange darf nichts ankommen, bevor Bard geht
const EMPTY_MS = 60 * 1000; // so lange darf der Kanal leer sein (z. B. kurzer Reconnect)
const SILENCE = Buffer.from([0xf8, 0xff, 0xfe]);
const SILENCE_FRAMES = 5; // Discord empfiehlt 5 stille Frames am Ende, sonst entstehen Artefakte

const command = new SlashCommandBuilder()
  .setName('musik')
  .setDescription('Überträgt Musik von deinem PC in den Sprachkanal.')
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) => sub.setName('start').setDescription('Holt Bard in deinen Sprachkanal und gibt dir den Link zum Senden.'))
  .addSubcommand((sub) => sub.setName('stop').setDescription('Beendet die Übertragung.'));

module.exports = (client, logger = console, voice = discordVoice) => {
  const webBase = (process.env.WEB_BASE_URL || '').replace(/\/+$/, '');
  const webPort = Number(process.env.WEB_PORT) || 3000;
  const sessions = new Map(); // guildId -> Sitzung (nur im RAM, ein Neustart beendet sie)

  function stop(session, reason) {
    if (sessions.get(session.guildId) !== session) return;
    sessions.delete(session.guildId);
    clearInterval(session.timer);
    board.unmount(session.code);
    if (session.connection.state.status !== voice.VoiceConnectionStatus.Destroyed) session.connection.destroy();
    logger.info(`⏹️ Musik beendet in #${session.channelName} (${reason}).`);
  }

  // Läuft alle 20 ms; holt verpasste Takte nach, damit das Tempo auch bei Timer-Schwankungen stimmt.
  function tick(session) {
    const now = Date.now();
    if (now - session.nextFrame > 500) session.nextFrame = now; // Prozess hing: nicht alles auf einmal senden
    while (session.nextFrame <= now) {
      session.nextFrame += FRAME_MS;
      const packet = session.queue.next();
      if (packet) {
        session.connection.playOpusPacket(packet);
        session.silenceLeft = SILENCE_FRAMES;
      } else if (session.silenceLeft > 0) {
        session.connection.playOpusPacket(SILENCE);
        if (--session.silenceLeft === 0) session.connection.setSpeaking(false);
      }
    }

    if (now - session.lastAudio > IDLE_MS) { stop(session, 'zu lange kein Ton'); return; }
    const channel = client.channels.cache.get(session.channelId);
    if (channel?.members.some((m) => !m.user.bot)) session.lastHuman = now;
    else if (now - session.lastHuman > EMPTY_MS) stop(session, 'Kanal ist leer');
  }

  function watchConnection(session) {
    const { connection } = session;
    const { VoiceConnectionStatus: S } = voice;
    connection.on('error', (err) => logger.error('❌ Musik: Fehler in der Sprachverbindung:', err));
    connection.on(S.Destroyed, () => stop(session, 'Verbindung beendet'));
    connection.on(S.Disconnected, async () => {
      try { // Beim Verschieben oder kurzen Aussetzern verbindet sich die Bibliothek selbst neu.
        await Promise.any([
          voice.entersState(connection, S.Signalling, 5000),
          voice.entersState(connection, S.Connecting, 5000),
        ]);
      } catch {
        stop(session, 'Bard wurde getrennt');
      }
    });
  }

  const startText = (session) => [
    `🎵 Bard ist in <#${session.channelId}> bereit.`,
    `**[Sendeseite öffnen](<${webBase}/${session.code}/#${session.key}>)** (am PC, in Chrome oder Edge)`,
    'Dort den Musikkanal deines Mischpults auswählen und auf „Senden“ klicken. Der Tab muss offen bleiben.',
    '-# Gib den Link nicht weiter: Wer ihn hat, kann hier Ton abspielen. Beenden mit `/musik stop`.',
  ].join('\n');

  async function start(interaction) {
    const reply = (content) => interaction.reply({ content, flags: EPHEMERAL });
    if (!webBase) return reply('❌ Dafür muss `WEB_BASE_URL` gesetzt sein, sonst gibt es keine Sendeseite.');

    const channel = interaction.member?.voice?.channel;
    const running = sessions.get(interaction.guildId);
    if (running) {
      return reply(running.userId === interaction.user.id
        ? startText(running)
        : `❌ <@${running.userId}> überträgt bereits in <#${running.channelId}>. Beenden mit \`/musik stop\`.`);
    }
    if (!channel) return reply('❌ Geh zuerst in einen Sprachkanal.');
    if (channel.type !== ChannelType.GuildVoice) return reply('❌ Das geht nur in normalen Sprachkanälen, nicht in Stage-Kanälen.');
    if (voice.getVoiceConnection(interaction.guildId)) return reply('❌ Bard ist gerade für etwas anderes in einem Sprachkanal.');
    const perms = channel.permissionsFor(interaction.guild.members.me);
    const missing = [['ViewChannel', 'Kanal ansehen'], ['Connect', 'Verbinden'], ['Speak', 'Sprechen']]
      .filter(([flag]) => !perms?.has(PermissionFlagsBits[flag])).map(([, name]) => name);
    if (missing.length) return reply(`❌ Mir fehlen Rechte in <#${channel.id}>: **${missing.join(', ')}**.`);

    // Vor dem ersten await eintragen, damit ein Doppelklick keine zweite Sitzung startet.
    const now = Date.now();
    const session = {
      guildId: interaction.guildId,
      channelId: channel.id,
      channelName: channel.name,
      userId: interaction.user.id,
      code: crypto.randomBytes(6).toString('hex'),
      key: crypto.randomBytes(16).toString('hex'),
      queue: createOpusQueue(),
      silenceLeft: 0,
      nextFrame: now,
      lastAudio: now,
      lastHuman: now,
      connection: voice.joinVoiceChannel({
        channelId: channel.id,
        guildId: interaction.guildId,
        adapterCreator: interaction.guild.voiceAdapterCreator,
        selfDeaf: true, // Bard hört nicht zu
        selfMute: false,
      }),
    };
    sessions.set(session.guildId, session);
    watchConnection(session);

    await interaction.deferReply({ flags: EPHEMERAL });
    try {
      await voice.entersState(session.connection, voice.VoiceConnectionStatus.Ready, 20000);
    } catch (err) {
      if (sessions.get(session.guildId) !== session) return interaction.editReply('⏹️ Die Übertragung wurde schon wieder beendet.');
      logger.error('❌ Musik: Beitritt zum Sprachkanal fehlgeschlagen:', err);
      stop(session, 'Beitritt fehlgeschlagen');
      return interaction.editReply('❌ Ich konnte dem Sprachkanal nicht beitreten. Versuch es bitte noch einmal.');
    }

    board.start({ port: webPort, logger });
    board.mount(session.code, createReceiver({
      key: session.key,
      onPackets: (packets) => { session.queue.push(packets); session.lastAudio = Date.now(); },
      info: () => ({ channel: session.channelName }),
    }));
    session.nextFrame = Date.now();
    session.timer = setInterval(() => tick(session), FRAME_MS);
    await interaction.editReply(startText(session));
    logger.info(`🎵 Musik gestartet von ${interaction.user.tag} in #${session.channelName}.`);
  }

  client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'musik') return;
    try {
      if (interaction.options.getSubcommand() === 'start') { await start(interaction); return; }
      const session = sessions.get(interaction.guildId);
      if (session) stop(session, `von ${interaction.user.tag}`);
      await interaction.reply({ content: session ? '⏹️ Übertragung beendet.' : 'ℹ️ Es läuft keine Übertragung.', flags: EPHEMERAL });
    } catch (err) {
      logger.error('❌ Fehler im /musik-Command:', err);
    }
  });

  client.on('voiceStateUpdate', (oldState, newState) => {
    if (newState.id !== client.user?.id) return;
    const session = sessions.get(newState.guild.id);
    if (!session) return;
    if (!newState.channelId) {
      if (oldState.channelId) stop(session, 'Bard wurde getrennt');
    } else { // verschoben: im neuen Kanal weiterspielen
      session.channelId = newState.channelId;
      session.channelName = newState.channel?.name ?? session.channelName;
    }
  });
};

module.exports.command = command;
