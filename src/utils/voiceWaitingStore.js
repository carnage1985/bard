const fs = require('fs');
const path = require('path');
const { getDataFilePath, migrateLegacyFile } = require('./dataFilePath');

const LEGACY_CONFIG_PATH = path.join(__dirname, '..', 'voiceWaiting.json');
const CONFIG_PATH = getDataFilePath('voiceWaiting.json');

let config = {};
let lastConfigMtimeMs = 0;
let watching = false;
let loaded = false;

function persist(logger) {
  try {
    migrateLegacyFile('voiceWaiting.json', LEGACY_CONFIG_PATH, logger);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
    try {
      const stats = fs.statSync(CONFIG_PATH);
      lastConfigMtimeMs = stats.mtimeMs;
    } catch {
      lastConfigMtimeMs = Date.now();
    }
  } catch (err) {
    logger?.error('❌ Konnte voiceWaiting.json nicht speichern:', err);
    throw err;
  }
}

function readConfig(logger) {
  try {
    migrateLegacyFile('voiceWaiting.json', LEGACY_CONFIG_PATH, logger);
    const stats = fs.statSync(CONFIG_PATH);
    if (stats.mtimeMs === lastConfigMtimeMs && Object.keys(config).length) return config;

    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    config = JSON.parse(raw || '{}');
    lastConfigMtimeMs = stats.mtimeMs;
    loaded = true;
    logger?.info('🕒 voiceWaiting.json neu geladen.');
    migrateServerRoles(logger);
  } catch (err) {
    if (err.code === 'ENOENT') {
      const hasExistingConfig = Object.keys(config).length > 0;
      logger?.[hasExistingConfig ? 'warn' : 'info'](
        hasExistingConfig
          ? '⚠️ voiceWaiting.json nicht gefunden – vorhandene Konfiguration wird neu gespeichert.'
          : '🆕 voiceWaiting.json nicht gefunden – lege leere Datei an.',
      );
      if (!hasExistingConfig) config = {};
      loaded = true;
      try {
        persist(logger);
      } catch (persistErr) {
        logger?.error('❌ Konnte voiceWaiting.json nicht neu erstellen:', persistErr);
      }
    } else {
      logger?.error('❌ Konnte voiceWaiting.json nicht laden:', err);
    }
  }

  return config;
}

function ensureLoaded(logger) {
  if (!loaded) {
    readConfig(logger);
  }
}

function watchConfig(logger) {
  if (watching) return;
  watching = true;
  ensureLoaded(logger);
  fs.watchFile(CONFIG_PATH, { interval: 5000 }, () => readConfig(logger));
}

function setWaitingChannel(guildId, channelId, waitMinutes, notifyChannelId, logger) {
  ensureLoaded(logger);
  if (!config[guildId]) config[guildId] = {};
  // Die Ping-Rolle des Kanals bleibt beim erneuten Einrichten erhalten.
  config[guildId][channelId] = { ...config[guildId][channelId], waitMinutes, notifyChannelId };
  persist(logger);
}

function removeWaitingChannel(guildId, channelId, logger) {
  ensureLoaded(logger);
  if (!config[guildId]?.[channelId]) return false;

  delete config[guildId][channelId];
  if (!Object.keys(config[guildId]).length) {
    delete config[guildId];
  }
  persist(logger);
  return true;
}

function listWaitingChannels(guildId, logger) {
  ensureLoaded(logger);
  if (!guildId) return {};
  return config?.[guildId] ?? {};
}

// Ping-Rolle eines überwachten Kanals (Feld `roleId`), ohne Rolle wird @here verwendet
function getPingRole(guildId, channelId, logger) {
  return listWaitingChannels(guildId, logger)[channelId]?.roleId ?? null;
}

// `null` entfernt die Rolle. Gibt zurück, ob sich etwas geändert hat.
function setPingRole(guildId, channelId, roleId, logger) {
  ensureLoaded(logger);
  const entry = config[guildId]?.[channelId];
  if (!entry || (entry.roleId ?? null) === roleId) return false;
  if (roleId) entry.roleId = roleId; else delete entry.roleId;
  persist(logger);
  return true;
}

// Früher gab es eine Rolle pro Server (`__pingRoles`): einmalig auf die überwachten Kanäle ohne eigene Rolle übertragen.
function migrateServerRoles(logger) {
  if (!config.__pingRoles) return;
  for (const [guildId, roleId] of Object.entries(config.__pingRoles)) {
    for (const entry of Object.values(config[guildId] ?? {})) entry.roleId ??= roleId;
  }
  delete config.__pingRoles;
  persist(logger);
  logger?.info('📦 Voice-Wait: serverweite Ping-Rolle auf die überwachten Kanäle übertragen.');
}

// Personen, die nie einen Alleine-Ping auslösen wollen (Schlüssel `__neverPing`)
function isNeverPing(guildId, userId, logger) {
  ensureLoaded(logger);
  return Boolean(config?.__neverPing?.[guildId]?.includes(userId));
}

function setNeverPing(guildId, userId, value, logger) {
  ensureLoaded(logger);
  const list = new Set(config.__neverPing?.[guildId] ?? []);
  if (value) list.add(userId); else list.delete(userId);
  if (!config.__neverPing) config.__neverPing = {};
  if (list.size) config.__neverPing[guildId] = [...list];
  else delete config.__neverPing[guildId];
  if (!Object.keys(config.__neverPing).length) delete config.__neverPing;
  persist(logger);
}

// Aktive Alleine-Ping-Nachrichten (Schlüssel `__activePings`), damit sie nach einem Neustart gelöscht werden können
function getActivePing(guildId, voiceChannelId, logger) {
  ensureLoaded(logger);
  return config?.__activePings?.[guildId]?.[voiceChannelId] ?? null;
}

function listActivePings(guildId, logger) {
  ensureLoaded(logger);
  return config?.__activePings?.[guildId] ?? {};
}

function setActivePing(guildId, voiceChannelId, ping, logger) {
  ensureLoaded(logger);
  if (!config.__activePings) config.__activePings = {};
  if (!config.__activePings[guildId]) config.__activePings[guildId] = {};
  config.__activePings[guildId][voiceChannelId] = ping;
  persist(logger);
}

function clearActivePing(guildId, voiceChannelId, logger) {
  ensureLoaded(logger);
  if (!config.__activePings?.[guildId]?.[voiceChannelId]) return false;
  delete config.__activePings[guildId][voiceChannelId];
  if (!Object.keys(config.__activePings[guildId]).length) delete config.__activePings[guildId];
  if (!Object.keys(config.__activePings).length) delete config.__activePings;
  persist(logger);
  return true;
}

module.exports = {
  CONFIG_PATH,
  getActivePing,
  listActivePings,
  setActivePing,
  clearActivePing,
  isNeverPing,
  setNeverPing,
  getPingRole,
  setPingRole,
  watchConfig,
  setWaitingChannel,
  removeWaitingChannel,
  listWaitingChannels,
};
