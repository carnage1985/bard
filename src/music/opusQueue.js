// Puffer zwischen Browser und Discord: gleicht Netzwerkschwankungen und auseinanderlaufende Uhren aus.
// Ein Paket = 20 ms Opus. Ohne Discord- und Netzwerk-Abhängigkeit, daher einfach testbar.
const FRAME_MS = 20;
const START_FRAMES = 20; // 400 ms sammeln, bevor (wieder) abgespielt wird
const MAX_FRAMES = 75; // ab 1,5 s Rückstand auf START_FRAMES kürzen, sonst wächst die Verzögerung
const MAX_PACKET_BYTES = 1275; // Obergrenze für einen Opus-Frame

function createOpusQueue({ startFrames = START_FRAMES, maxFrames = MAX_FRAMES } = {}) {
  let packets = [];
  let playing = false;
  return {
    push(list) {
      packets.push(...list);
      if (packets.length > maxFrames) packets = packets.slice(-startFrames);
    },
    // Nächstes Paket oder null, solange (nach)gepuffert wird.
    next() {
      if (!playing && packets.length < startFrames) return null;
      playing = packets.length > 0;
      return playing ? packets.shift() : null;
    },
    clear() { packets = []; playing = false; },
    get size() { return packets.length; },
  };
}

// Format vom Browser: beliebig oft [Länge als uint16 big endian][Opus-Paket]
function parsePackets(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    if (pos + 2 > buf.length) throw new Error('Unvollständige Paketlänge');
    const len = buf.readUInt16BE(pos);
    pos += 2;
    if (len < 1 || len > MAX_PACKET_BYTES || pos + len > buf.length) throw new Error('Ungültige Paketlänge');
    out.push(buf.subarray(pos, pos + len));
    pos += len;
  }
  return out;
}

module.exports = { createOpusQueue, parsePackets, FRAME_MS };
