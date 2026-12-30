// Sendeseite für /musik: Audiogerät aufnehmen, als Opus kodieren, in kleinen Paketen an Bard schicken.
(() => {
  const $ = (id) => document.getElementById(id);
  const key = location.hash.slice(1);
  const BATCH = 10; // 200 ms pro Anfrage
  const MAX_BACKLOG = 50; // bei Aussetzern höchstens 1 s nachliefern
  const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  let run = null; // laufende Übertragung

  const say = (text) => { $('message').textContent = text; };
  const status = (text) => { $('status').textContent = text; };

  const ERRORS = {
    NotAllowedError: 'Der Zugriff aufs Mikrofon ist blockiert. Erlaube ihn links neben der Adresszeile und lade die Seite neu.',
    NotFoundError: 'Der Browser findet kein Aufnahmegerät.',
    OverconstrainedError: 'Dieses Gerät ist nicht mehr da. Lade die Seite neu und wähle es noch einmal.',
    NotReadableError: 'Das Gerät lässt sich nicht öffnen. Vielleicht verwendet es gerade ein anderes Programm exklusiv.',
  };
  const explain = (err) => ERRORS[err.name] || `Fehler: ${err.message}`;

  async function listDevices() {
    // Erst nach einer Freigabe verrät der Browser die Gerätenamen.
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach((t) => t.stop());
    const saved = localStorage.getItem('musikDevice');
    const inputs = (await navigator.mediaDevices.enumerateDevices())
      .filter((d) => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId));
    $('device').replaceChildren(...inputs.map((d) => new Option(d.label || 'Unbenanntes Gerät', d.deviceId, false, d.deviceId === saved)));
    $('pick').hidden = false;
    $('go').textContent = 'Senden';
    say('Wähle den Eingang mit der Musik und klick auf „Senden“.');
  }

  function pack(packets) {
    const out = new Uint8Array(packets.reduce((n, p) => n + 2 + p.length, 0));
    const view = new DataView(out.buffer);
    let pos = 0;
    for (const p of packets) {
      view.setUint16(pos, p.length);
      out.set(p, pos + 2);
      pos += 2 + p.length;
    }
    return out;
  }

  // Immer nur eine Anfrage gleichzeitig, so bleibt die Reihenfolge erhalten.
  async function flush(r) {
    if (r.sending || r !== run || r.queue.length < BATCH) return;
    r.sending = true;
    try {
      const res = await fetch('audio', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'X-Stream': r.id, 'Content-Type': 'application/octet-stream' },
        body: pack(r.queue.splice(0)),
        signal: AbortSignal.timeout(5000),
      });
      if (r !== run) return;
      if (res.ok) {
        const { channel } = await res.json();
        if (r === run) { status(`sendet an ${channel}`); say('Läuft. Lass diesen Tab offen, solange die Musik spielen soll.'); }
      } else if (res.status === 409) {
        stop('Ein anderer Tab hat die Übertragung übernommen.');
      } else if ([401, 404].includes(res.status)) {
        stop('Diese Übertragung ist beendet. Starte sie in Discord mit /musik start neu und öffne den neuen Link.');
      } else {
        status('Verbindung gestört, versuche es weiter…');
      }
    } catch {
      if (r === run) status('Verbindung gestört, versuche es weiter…');
    } finally {
      r.sending = false;
    }
  }

  function onBlock(r, samples) {
    if (r !== run) return;
    let peak = 0;
    for (const s of samples) peak = Math.max(peak, Math.abs(s));
    r.peak = Math.max(peak, r.peak * 0.9);
    $('level').value = r.peak;
    const data = new AudioData({
      format: 'f32-planar', sampleRate: 48000, numberOfChannels: 2, numberOfFrames: 960,
      timestamp: r.frames++ * 20000, data: samples,
    });
    r.encoder.encode(data);
    data.close();
  }

  async function start() {
    const deviceId = $('device').value;
    const r = { id: crypto.randomUUID(), queue: [], frames: 0, peak: 0, sending: false };
    run = r;
    try {
      r.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...RAW, deviceId: { exact: deviceId }, channelCount: { ideal: 2 } } });
      r.stream.getAudioTracks()[0].onended = () => { if (r === run) stop('Das Audiogerät wurde getrennt.'); };
      r.encoder = new AudioEncoder({
        output: (chunk) => {
          const packet = new Uint8Array(chunk.byteLength);
          chunk.copyTo(packet);
          r.queue.push(packet);
          if (r.queue.length > MAX_BACKLOG) r.queue.splice(0, r.queue.length - MAX_BACKLOG);
          flush(r);
        },
        error: (err) => { if (r === run) stop(explain(err)); },
      });
      r.encoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000, opus: { frameDuration: 20000 } });
      r.context = new AudioContext({ sampleRate: 48000 });
      await r.context.audioWorklet.addModule('musik-worklet.js');
      const node = new AudioWorkletNode(r.context, 'capture', { channelCount: 2, channelCountMode: 'explicit' });
      node.port.onmessage = ({ data }) => onBlock(r, data);
      r.context.createMediaStreamSource(r.stream).connect(node);
      node.connect(r.context.destination); // gibt nur Stille aus, hält aber die Verarbeitung am Laufen
      await r.context.resume();
      localStorage.setItem('musikDevice', deviceId);
      $('device').disabled = true;
      $('go').textContent = 'Stoppen';
      $('go').className = 'stop';
      status('verbinde…');
    } catch (err) {
      stop(explain(err));
    }
  }

  function stop(text = 'Gestoppt.') {
    const r = run;
    run = null;
    if (r) {
      r.stream?.getTracks().forEach((t) => t.stop());
      if (r.encoder && r.encoder.state !== 'closed') r.encoder.close();
      r.context?.close();
    }
    $('level').value = 0;
    $('device').disabled = false;
    $('go').textContent = 'Senden';
    $('go').className = '';
    status('gestoppt');
    say(text);
  }

  $('go').addEventListener('click', async () => {
    if (run) { stop(); return; }
    $('go').disabled = true;
    try {
      await ($('pick').hidden ? listDevices() : start());
    } catch (err) {
      say(explain(err));
    } finally {
      $('go').disabled = false;
    }
  });

  if (!key || !window.isSecureContext || !window.AudioEncoder || !navigator.mediaDevices) {
    $('go').disabled = true;
    say(key ? 'Dein Browser kann das nicht. Öffne den Link in einem aktuellen Chrome oder Edge am PC.'
      : 'Der Link ist unvollständig. Öffne ihn direkt aus der Antwort auf /musik start.');
  }
})();
