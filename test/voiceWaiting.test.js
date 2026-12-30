const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bard-voice-'));
delete process.env.GEMINI_API_KEY;

const { test, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { execFileSync } = require('child_process');
const { ChannelType } = require('discord.js');
const store = require('../src/utils/voiceWaitingStore');
const voiceWaiting = require('../src/jobs/voiceWaiting');
const voiceCommand = require('../src/jobs/voiceWaitingCommand');

const logger = { info() {}, warn() {}, error(...args) { throw new Error(args.join(' ')); } };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

after(() => {
  fs.unwatchFile(store.CONFIG_PATH);
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
});

let guildNo = 0;
let g;
let roles;
let run;
beforeEach(() => {
  g = `g${++guildNo}`;
  roles = { cache: new Map(), add: async id => roles.cache.set(id, {}), remove: async id => roles.cache.delete(id) };
  const client = new EventEmitter();
  voiceCommand(client, logger);
  run = async (sub, { channel, role, admin = true } = {}) => {
    let answer;
    client.emit('interactionCreate', {
      isChatInputCommand: () => true, commandName: 'voicewait', guildId: g, channelId: 'text', user: { id: 'bob' },
      member: { roles, permissions: { has: () => admin } },
      options: {
        getSubcommand: () => sub,
        getChannel: () => (channel ? { id: channel, type: ChannelType.GuildVoice } : null),
        getRole: () => (role ? { id: role } : null),
        getInteger: () => 5,
      },
      reply: async msg => { answer = msg.content; },
    });
    await flush();
    return answer;
  };
});

test('Rolle gilt nur für ihren Kanal und überlebt erneutes Einrichten', async () => {
  await run('set', { channel: 'a' });
  await run('set', { channel: 'b' });
  await run('setrole', { role: 'ra', channel: 'a' });
  assert.equal(store.getPingRole(g, 'a', logger), 'ra');
  assert.equal(store.getPingRole(g, 'b', logger), null);

  assert.match(await run('set', { channel: 'a' }), /<@&ra>/);
  assert.equal(store.getPingRole(g, 'a', logger), 'ra');
  const list = await run('list');
  assert.match(list, /<#a>.*<@&ra>/);
  assert.match(list, /<#b>.*@here/);

  assert.match(await run('clearrole', { channel: 'a' }), /@here/);
  assert.equal(store.getPingRole(g, 'a', logger), null);
});

test('Alte serverweite Rolle wird einmalig auf die Kanäle übertragen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bard-voice-alt-'));
  const file = path.join(dir, 'voiceWaiting.json');
  const entry = { waitMinutes: 5, notifyChannelId: 't' };
  fs.writeFileSync(file, JSON.stringify({ g: { a: entry, b: { ...entry, roleId: 'rb' } }, x: { c: entry }, __pingRoles: { g: 'alt' } }));
  execFileSync(process.execPath, ['-e', `require(${JSON.stringify(require.resolve('../src/utils/voiceWaitingStore'))}).listWaitingChannels('g')`], { env: { ...process.env, DATA_DIR: dir } });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    g: { a: { ...entry, roleId: 'alt' }, b: { ...entry, roleId: 'rb' } }, x: { c: entry },
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('setrole braucht einen überwachten Kanal und Rechte', async () => {
  assert.match(await run('setrole', { role: 'r', channel: 'x' }), /^❌/);
  await run('set', { channel: 'a' });
  assert.match(await run('setrole', { role: 'r', channel: 'a', admin: false }), /^❌/);
  assert.equal(store.getPingRole(g, 'a', logger), null);
});

test('Anmelden pro Kanal, abmelden einzeln oder überall', async () => {
  const user = { admin: false };
  for (const c of ['a', 'b', 'c']) await run('set', { channel: c });
  assert.match(await run('anmelden', { ...user, channel: 'a' }), /@here/);
  await run('setrole', { role: 'ra', channel: 'a' });
  await run('setrole', { role: 'rb', channel: 'b' });

  const choice = await run('anmelden', user); // mehrdeutig: Auswahl statt Rolle
  assert.match(choice, /<#a>, <#b>/);
  assert.equal(roles.cache.size, 0);

  await run('anmelden', { ...user, channel: 'a' });
  await run('anmelden', { ...user, channel: 'b' });
  assert.deepEqual([...roles.cache.keys()], ['ra', 'rb']);
  await run('abmelden', { ...user, channel: 'a' });
  assert.deepEqual([...roles.cache.keys()], ['rb']);
  await run('anmelden', { ...user, channel: 'a' });
  roles.cache.set('fremd', {});
  await run('abmelden', user);
  assert.deepEqual([...roles.cache.keys()], ['fremd']);
});

test('Nur eine Ping-Rolle: Anmelden ohne Kanal funktioniert', async () => {
  await run('set', { channel: 'a' });
  await run('setrole', { role: 'std', channel: 'a' });
  assert.match(await run('anmelden', { admin: false }), /<@&std>.*<#a>/);
  assert.ok(roles.cache.has('std'));
  await run('abmelden', { admin: false });
  assert.equal(roles.cache.size, 0);
});

test('Ping erwähnt die Rolle des Kanals, ohne Rolle @here', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1e12 });
  try {
    const sent = [];
    const text = { id: 't', send: async (msg) => { sent.push(msg); return { id: `m${sent.length}` }; }, messages: { delete: async () => {}, fetch: async id => ({ id }) } };
    const guild = { id: g, channels: { cache: new Map() } };
    for (const id of ['a', 'b']) {
      const member = { id: `u${id}`, displayName: id, user: { bot: false }, send: async () => { throw new Error('DMs zu'); } };
      const members = { filter: () => Object.assign(new Map([[member.id, member]]), { first: () => member }) };
      guild.channels.cache.set(id, { id, name: id, type: ChannelType.GuildVoice, guild, members });
      store.setWaitingChannel(g, id, 1, 't', logger);
    }
    store.setPingRole(g, 'a', 'ra', logger);

    const client = new EventEmitter();
    client.guilds = { cache: new Map([[g, guild]]) };
    client.channels = { cache: new Map([['t', text]]) };
    voiceWaiting(client, logger);
    await flush();
    mock.timers.tick(60 * 1000);
    for (let i = 0; i < 5; i++) await flush();

    assert.equal(sent.length, 2);
    assert.match(sent[0].content, /^<@&ra> /);
    assert.deepEqual(sent[0].allowedMentions, { roles: ['ra'] });
    assert.match(sent[1].content, /^@here /);
  } finally {
    mock.timers.reset();
  }
});

test('Slash-Command ist gültig und /list bleibt unter 2000 Zeichen', async () => {
  assert.ok(voiceCommand.command.toJSON());
  const client = new EventEmitter();
  require('../src/jobs/listCommand')(client, logger);
  let content;
  client.emit('interactionCreate', { isChatInputCommand: () => true, commandName: 'list', user: { tag: 'x' }, reply: async (m) => { content = m.content; } });
  await flush();
  assert.ok(content.length <= 2000, `${content.length} Zeichen`);
});
