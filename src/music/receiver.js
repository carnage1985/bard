// Nimmt Musik vom Browser entgegen (POST .../<code>/audio) und liefert die Sendeseite aus.
// Zugang: Code im Pfad + Schlüssel im Authorization-Header. Der Schlüssel steht im Link nur
// hinter dem #, landet also weder in Nginx-Logs noch im Referer.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { parsePackets } = require('./opusQueue');

const PAGE = path.join(__dirname, '..', 'web', 'public', 'musik.html');
const MAX_BODY_BYTES = 256 * 1024;

const digest = (s) => crypto.createHash('sha256').update(s).digest();

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk); // Rest verwerfen, damit die Antwort noch ankommt
    });
    req.on('end', () => (size > MAX_BODY_BYTES ? reject(new Error('Zu groß')) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('Abgebrochen')));
  });
}

// onPackets(packets) bekommt die Opus-Pakete, info() liefert Anzeigedaten für die Seite.
function createReceiver({ key, onPackets, info }) {
  const expected = digest(`Bearer ${key}`);
  const retired = new Set(); // abgelöste Tabs dürfen nicht dazwischensenden
  let current = null;

  return async (req, res, what) => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    const json = (status, body) => res.writeHead(status, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(body));

    if (!what && req.method === 'GET') {
      fs.readFile(PAGE, (err, buf) => {
        if (err) { res.writeHead(500).end(); return; }
        res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(buf);
      });
      return;
    }
    if (what !== 'audio' || req.method !== 'POST') { req.resume(); json(404, { error: 'not_found' }); return; }
    if (!crypto.timingSafeEqual(digest(req.headers.authorization || ''), expected)) {
      req.resume();
      json(401, { error: 'unauthorized' });
      return;
    }

    let packets;
    try {
      packets = parsePackets(await readBody(req));
    } catch {
      if (!res.destroyed) json(400, { error: 'bad_request' });
      return;
    }
    const stream = String(req.headers['x-stream'] || '').slice(0, 64);
    if (retired.has(stream)) { json(409, { error: 'replaced' }); return; }
    if (packets.length) { // leere Anfrage = nur Verbindungstest der Seite
      if (current !== null && current !== stream) retired.add(current);
      current = stream;
      onPackets(packets);
    }
    json(200, info());
  };
}

module.exports = { createReceiver };
