const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { ChannelType } = require('discord.js');

process.env.WEB_BASE_URL = 'https://example.test/sh';
const { createOpusQueue, parsePackets } = require('../src/music/opusQueue');
const board = require('../src/web/boardServer');
const musik = require('../src/jobs/musik');

const logger = { info() {}, warn() {}, error(...args) { throw new Error(args.join(' ')); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pack = (packets) => Buffer.concat(packets.flatMap((p) => [Buffer.from([p.length >> 8, p.length & 255]), p]));
const frames = (n, value = 1) => Array.from({ length: n }, () => Buffer.from([value]));

test('Puffer: sammelt vor dem Start, puffert nach Aussetzern neu, kürzt Rückstand', () => {
  const q = createOpusQueue({ startFrames: 3, maxFrames: 5 });
  q.push(['a', 'b']);
  assert.equal(q.next(), null);
  q.push(['c']);
  assert.deepEqual([q.next(), q.next(), q.next(), q.next()], ['a', 'b', 'c', null]);
  q.push(['d']);
  assert.equal(q.next(), null);
  q.push(['e', 'f', 'g', 'h', 'i']);
  assert.deepEqual([q.size, q.next()], [3, 'g']);
});

test('Paketformat: Rundreise und kaputte Daten', () => {
  const list = [Buffer.from([1, 2, 3]), Buffer.alloc(300, 7)];
  assert.deepEqual(parsePackets(pack(list)), list);
  for (const bad of [[0], [0, 0], [0, 5, 1], [0xff, 0xff, 1]]) assert.throws(() => parsePackets(Buffer.from(bad)));
});

let server;
let base;
before(async () => {
  server = board.start({ port: 0, logger });
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

function setup({ existing = null } = {}) {
  const client = new EventEmitter();
  client.user = { id: 'bard' };
  const connection = new EventEmitter();
  Object.assign(connection, {
    state: { status: 'ready' }, played: [],
    playOpusPacket(p) { this.played.push(p); }, setSpeaking() {},
    destroy() { this.state = { status: 'destroyed' }; this.emit('destroyed'); },
  });
  let joins = 0;
  const voice = {
    VoiceConnectionStatus: { Destroyed: 'destroyed', Disconnected: 'disconnected', Ready: 'ready', Signalling: 's', Connecting: 'c' },
    joinVoiceChannel: () => { joins++; return connection; },
    getVoiceConnection: () => existing,
    entersState: async () => connection,
  };
  const channel = {
    id: 'v1', name: 'Taverne', type: ChannelType.GuildVoice,
    members: [{ user: { bot: false } }], permissionsFor: () => ({ has: () => true }),
  };
  client.channels = { cache: new Map([['v1', channel]]) };
  musik(client, logger, voice);
  const run = async (sub, userId = 'dj') => {
    let answer;
    const set = async (m) => { answer = m.content ?? m; };
    client.emit('interactionCreate', {
      isChatInputCommand: () => true, commandName: 'musik', guildId: 'g', user: { id: userId, tag: userId },
      guild: { members: { me: {} } }, member: { voice: { channel } }, options: { getSubcommand: () => sub },
      reply: set, editReply: set, deferReply: async () => {},
    });
    await wait(5);
    return answer;
  };
  return { client, connection, run, joins: () => joins };
}

const linkOf = (text) => /sh\/([a-f0-9]{12})\/#([a-f0-9]{32})/.exec(text).slice(1);
const post = (code, key, body, stream = 'a') => fetch(`${base}/${code}/audio`, {
  method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Stream': stream }, body,
});

test('/musik: Ton kommt nur mit Schlüssel an und wird in Reihenfolge abgespielt', async () => {
  const { connection, run, joins } = setup();
  const text = await run('start');
  const [code, key] = linkOf(text);
  assert.equal(await run('start'), text); // gleicher Link statt zweiter Sitzung
  assert.match(await run('start', 'andere'), /überträgt bereits/);
  assert.equal(joins(), 1);

  assert.equal((await fetch(`${base}/${code}/`)).status, 200);
  assert.equal((await post(code, 'falsch', pack(frames(30)))).status, 401);
  assert.equal((await post(code, key, Buffer.from([9]))).status, 400);
  assert.equal((await post(code, key, Buffer.alloc(300 * 1024))).status, 400);
  await wait(60);
  assert.equal(connection.played.length, 0);

  const sent = Array.from({ length: 25 }, (_, i) => Buffer.from([i + 1]));
  const res = await post(code, key, pack(sent));
  assert.deepEqual(await res.json(), { channel: 'Taverne' });
  await wait(800);
  assert.deepEqual(connection.played.slice(0, 25).map((p) => p[0]), sent.map((p) => p[0]));
  assert.equal(connection.played.length, 30); // danach genau 5 stille Frames

  // Neuer Tab übernimmt, der alte wird abgewiesen
  assert.equal((await post(code, key, pack(frames(1)), 'b')).status, 200);
  assert.equal((await post(code, key, pack(frames(1)), 'a')).status, 409);

  assert.match(await run('stop'), /beendet/);
  assert.equal(connection.state.status, 'destroyed');
  assert.equal((await post(code, key, pack(frames(1)))).status, 404);
});

test('/musik: tritt nicht bei, wenn Bard schon anderweitig verbunden ist', async () => {
  const { run, joins } = setup({ existing: {} });
  assert.match(await run('start'), /etwas anderes/);
  assert.equal(joins(), 0);
});

test('/musik: endet, wenn Bard aus dem Kanal geworfen wird', async () => {
  const { client, connection, run } = setup();
  await run('start');
  client.emit('voiceStateUpdate', { channelId: 'v1' }, { id: 'bard', guild: { id: 'g' }, channelId: null });
  assert.equal(connection.state.status, 'destroyed');
  assert.match(await run('stop'), /keine Übertragung/);
});
