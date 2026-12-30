const { SlashCommandBuilder, ChannelType, PermissionsBitField, MessageFlags } = require('discord.js');
const {
  watchConfig,
  setWaitingChannel,
  removeWaitingChannel,
  listWaitingChannels,
  getPingRole,
  setPingRole,
  setNeverPing,
} = require('../utils/voiceWaitingStore');

const command = new SlashCommandBuilder()
  .setName('voicewait')
  .setDescription('Konfiguriert den Alleine-Ping für Voice-Channels.')
  .addSubcommand(sub => sub
    .setName('set')
    .setDescription('Aktiviert den Alleine-Ping für einen Voice-Channel.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Voice-Channel').setRequired(true))
    .addIntegerOption(opt => opt.setName('minutes').setDescription('Minuten alleine bis zum Ping (1–240)').setRequired(true).setMinValue(1).setMaxValue(240))
  )
  .addSubcommand(sub => sub
    .setName('remove')
    .setDescription('Deaktiviert den Alleine-Ping für einen Voice-Channel.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Voice-Channel').setRequired(true))
  )
  .addSubcommand(sub => sub
    .setName('list')
    .setDescription('Zeigt alle konfigurierten Voice-Channels.')
  )
  .addSubcommand(sub => sub
    .setName('setrole')
    .setDescription('Legt für einen Voice-Channel die Rolle fest, die statt @here erwähnt wird.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Voice-Channel').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    .addRoleOption(opt => opt.setName('role').setDescription('Ping-Rolle').setRequired(true))
  )
  .addSubcommand(sub => sub
    .setName('clearrole')
    .setDescription('Entfernt die Ping-Rolle eines Voice-Channels, dort wird wieder @here verwendet.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Voice-Channel').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
  )
  .addSubcommand(sub => sub
    .setName('anmelden')
    .setDescription('Du bekommst die Ping-Rolle und wirst bei Alleine-Pings benachrichtigt.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Für welchen Sprachkanal?').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
  )
  .addSubcommand(sub => sub
    .setName('abmelden')
    .setDescription('Du verlierst die Ping-Rolle und wirst nicht mehr bei Alleine-Pings benachrichtigt.')
    .addChannelOption(opt => opt.setName('channel').setDescription('Für welchen Sprachkanal? (leer = alle)').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
  )
  .addSubcommand(sub => sub
    .setName('wiederfragen')
    .setDescription('Hebt „Nie pingen“ auf: Der Bot fragt dich wieder, wenn du alleine im Sprachkanal bist.')
  );

const SELF_SERVICE = ['anmelden', 'abmelden', 'wiederfragen'];

function hasPermission(member) {
  return member.permissions.has(PermissionsBitField.Flags.ManageChannels)
    || member.permissions.has(PermissionsBitField.Flags.ManageGuild);
}

function mentionLabel(roleId) {
  return roleId ? `<@&${roleId}>` : '`@here`';
}

// Überwachte Kanäle mit Ping-Rolle, gruppiert: Rolle → Kanal-IDs
function groupChannelsByRole(guildId, logger) {
  const groups = new Map();
  for (const [channelId, { roleId }] of Object.entries(listWaitingChannels(guildId, logger))) {
    if (roleId) groups.set(roleId, [...(groups.get(roleId) ?? []), channelId]);
  }
  return groups;
}

function formatChannels(channelIds) {
  return channelIds.map(id => `<#${id}>`).join(', ');
}

function formatList(guildId, logger) {
  const data = listWaitingChannels(guildId, logger);
  const lines = Object.entries(data).map(([channelId, entry]) => {
    const waitMinutes = entry?.waitMinutes ?? '?';
    const notifyChannel = entry?.notifyChannelId ? `<#${entry.notifyChannelId}>` : '*(unbekannt)*';
    return `• <#${channelId}> → Ping nach **${waitMinutes}** Min. alleine → Benachrichtigung in ${notifyChannel} an ${mentionLabel(entry?.roleId)}`;
  });
  if (!lines.length) lines.push('ℹ️ Keine Voice-Channels für den Alleine-Ping konfiguriert.');
  return lines.join('\n');
}

module.exports = (client, logger = console) => {
  watchConfig(logger);

  function reply(interaction, content) {
    return interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  // An-/Abmelden für einen Kanal; ohne Kanal: abmelden überall, anmelden nur, wenn die Rolle eindeutig ist.
  async function handleSubscription(interaction, subscribe) {
    const { guildId, member } = interaction;
    const channel = interaction.options.getChannel('channel');
    const groups = groupChannelsByRole(guildId, logger);
    let roleIds;

    if (channel) {
      if (!listWaitingChannels(guildId, logger)[channel.id]) {
        await reply(interaction, `ℹ️ <#${channel.id}> wird nicht überwacht.`);
        return;
      }
      const roleId = getPingRole(guildId, channel.id, logger);
      if (!roleId) {
        await reply(interaction, `ℹ️ Für <#${channel.id}> ist keine Ping-Rolle eingerichtet – der Alleine-Ping nutzt dort \`@here\`.`);
        return;
      }
      roleIds = [roleId];
    } else {
      roleIds = [...groups.keys()];
      if (!roleIds.length) {
        await reply(interaction, 'ℹ️ Es ist keine Ping-Rolle eingerichtet – der Alleine-Ping nutzt `@here`.');
        return;
      }
      if (subscribe && roleIds.length > 1) {
        await reply(interaction, `ℹ️ Die Sprachkanäle haben eigene Ping-Rollen. Wähle bei \`/voicewait anmelden\` im Feld \`channel\` einen aus: ${formatChannels([...groups.values()].flat())}`);
        return;
      }
    }

    try {
      for (const roleId of roleIds) {
        if (subscribe) await member.roles.add(roleId);
        else if (channel || member.roles.cache.has(roleId)) await member.roles.remove(roleId);
      }
    } catch (err) {
      logger.error('❌ Voice-Wait: Rolle konnte nicht geändert werden:', err);
      await reply(interaction, '❌ Ich kann die Rolle nicht vergeben. Der Bot braucht **Rollen verwalten** und seine Rolle muss über der Ping-Rolle stehen.');
      return;
    }

    // Teilen sich Kanäle eine Rolle, gilt die Änderung für alle davon, also alle nennen.
    const where = ` für ${formatChannels(roleIds.flatMap(id => groups.get(id)))}`;
    await reply(interaction, subscribe
      ? `✅ Du hast jetzt <@&${roleIds[0]}> und bekommst Alleine-Pings${where}.`
      : `✅ Du bekommst keine Alleine-Pings mehr${where}.`);
  }

  // Setzt (role) oder entfernt (null) die Ping-Rolle eines überwachten Kanals.
  async function handleRoleConfig(interaction, role) {
    const { guildId } = interaction;
    const channel = interaction.options.getChannel('channel');

    if (!listWaitingChannels(guildId, logger)[channel.id]) {
      await reply(interaction, `❌ <#${channel.id}> wird noch nicht überwacht. Richte ihn zuerst mit \`/voicewait set\` ein.`);
      return;
    }

    const changed = setPingRole(guildId, channel.id, role?.id ?? null, logger);
    if (changed) logger.info(`📝 Voice-Wait Ping-Rolle geändert: guild=${guildId} channel=${channel.id} role=${role?.id ?? 'keine'}`);
    if (role) {
      await reply(interaction, `✅ Alleine-Pings für <#${channel.id}> erwähnen jetzt <@&${role.id}>. Mitglieder holen sie sich mit \`/voicewait anmelden\`.`);
      return;
    }
    await reply(interaction, changed
      ? `✅ Ping-Rolle entfernt, für <#${channel.id}> wird wieder \`@here\` verwendet.`
      : `ℹ️ Für <#${channel.id}> war keine Ping-Rolle eingerichtet.`);
  }

  client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'voicewait') return;

    const sub = interaction.options.getSubcommand();

    if (!SELF_SERVICE.includes(sub) && !hasPermission(interaction.member)) {
      await interaction.reply({ content: '❌ Du brauchst das Recht **Manage Channels** oder **Manage Server**, um das zu nutzen.', flags: MessageFlags.Ephemeral });
      return;
    }

    try {
      if (sub === 'wiederfragen') {
        setNeverPing(interaction.guildId, interaction.user.id, false, logger);
        await interaction.reply({ content: '✅ Der Bot fragt dich wieder, bevor ein Alleine-Ping rausgeht.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (SELF_SERVICE.includes(sub)) {
        await handleSubscription(interaction, sub === 'anmelden');
        return;
      }

      if (sub === 'setrole' || sub === 'clearrole') {
        await handleRoleConfig(interaction, sub === 'setrole' ? interaction.options.getRole('role') : null);
        return;
      }

      if (sub === 'set') {
        const channel = interaction.options.getChannel('channel');
        const waitMinutes = interaction.options.getInteger('minutes');

        if (![ChannelType.GuildVoice, ChannelType.GuildStageVoice].includes(channel.type)) {
          await interaction.reply({ content: '❌ Das angegebene Ziel ist kein Voice- oder Stage-Channel.', flags: MessageFlags.Ephemeral });
          return;
        }

        setWaitingChannel(interaction.guildId, channel.id, waitMinutes, interaction.channelId, logger);
        client.emit('voiceWaitConfigChanged', channel);
        logger.info(`📝 Voice-Wait gesetzt: guild=${interaction.guildId} channel=${channel.id} waitMinutes=${waitMinutes} notifyChannel=${interaction.channelId}`);
        await interaction.reply({ content: `✅ <#${channel.id}> wird jetzt überwacht. Wenn dort jemand **${waitMinutes}** Minute(n) alleine ist, kommt hier in <#${interaction.channelId}> ein Ping an ${mentionLabel(getPingRole(interaction.guildId, channel.id, logger))}.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        return;
      }

      if (sub === 'remove') {
        const channel = interaction.options.getChannel('channel');
        const removed = removeWaitingChannel(interaction.guildId, channel.id, logger);
        if (!removed) {
          await interaction.reply({ content: 'ℹ️ Für diesen Channel war kein Alleine-Ping hinterlegt.', flags: MessageFlags.Ephemeral });
          return;
        }
        client.emit('voiceWaitConfigChanged', channel);
        logger.info(`🗑️ Voice-Wait entfernt: guild=${interaction.guildId} channel=${channel.id}`);
        await interaction.reply({ content: `✅ Alleine-Ping für <#${channel.id}> entfernt.`, flags: MessageFlags.Ephemeral });
        return;
      }

      if (sub === 'list') {
        const listText = formatList(interaction.guildId, logger);
        await interaction.reply({ content: listText, flags: MessageFlags.Ephemeral });
      }
    } catch (err) {
      logger.error('❌ Fehler im /voicewait-Command:', err);
      const errMsg = { content: '❌ Da ist etwas schiefgelaufen. Schau ins Log für Details.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.editReply(errMsg).catch(() => {});
      else await interaction.reply(errMsg).catch(() => {});
    }
  });
};

module.exports.command = command;
