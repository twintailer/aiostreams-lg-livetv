// Run against the generated app/start.js with a simulated webOS bridge.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('app/start.js', 'utf8');
const url = 'https://example.org/tv/master.m3u8';
const playlist = (seq = 100, count = 10) => [
  '#EXTM3U', '#EXT-X-TARGETDURATION:5', '#EXT-X-VERSION:3',
  '#EXT-X-MEDIA-SEQUENCE:' + seq, '#EXT-X-PROGRAM-DATE-TIME:2025-01-01T10:00:00Z',
  ...Array.from({ length: count }, (_, i) => '#EXTINF:5,\nseg' + (seq + i) + '.ts'),
].join('\n');

function open(get = () => playlist()) {
  const calls = [], timers = new Map(), requests = [];
  let tick = 0, id = 0;
  const reply = data => port.onmessage({ data: JSON.stringify(data) });
  const port = { postMessage(text) {
    const m = JSON.parse(text);
    calls.push(m);
    if (m.type === 'video-window') reply({ type: m.type, id: 'window' });
    if (m.type === 'loopback') reply({ type: m.type, url: 'http://127.0.0.1:1234/live.m3u8' });
    if (m.type === 'luna-call' && !m.subscribe)
      reply({ type: 'luna-reply', id: m.id, payload: { mediaId: 'player' } });
  }};
  const window = { aiostreamsHost: port };
  window.top = window;
  vm.runInNewContext(source, {
    window, __APPINFO__: {}, __OS_INFO__: {}, URL, AbortController,
    fetch: async (u, options) => {
      requests.push({ u, options });
      const text = await get(u);
      return { ok: true, url: u, text: async () => text };
    },
    setTimeout(fn, ms, ...args) {
      timers.set(++id, { fn: () => fn(...args), ms });
      return id;
    },
    clearTimeout: key => timers.delete(key),
    setInterval() {}, clearInterval() {}, performance: { now: () => tick },
  });
  const send = window.aiostreamsApp.send;
  const flush = () => new Promise(resolve => setImmediate(resolve));
  return {
    calls, requests, send, flush, timers,
    async start(opts = {}) {
      send({ type: 'player-load', live: true, url, ...opts });
      await flush();
    },
    event(payload) {
      const sub = calls.findLast(m => m.uri?.endsWith('/subscribe'));
      reply({ type: 'luna-reply', id: sub.id, payload });
    },
    async fire(ms) {
      const [key, timer] = [...timers].find(([, v]) => v.ms === ms);
      timers.delete(key);
      tick += ms;
      await timer.fn();
      await flush();
    },
    loads: () => calls.filter(m => m.uri?.endsWith('/load')),
  };
}

test('rolling window preserves numbering, uses absolute segments and never seeks', async () => {
  let seq = 100;
  const app = open(u => u === url ? '#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=4000000\r\nhd/list.m3u8' : playlist(seq++));
  await app.start();
  const body = app.calls.find(m => m.live).live;
  assert.match(body, /MEDIA-SEQUENCE:107\n/);
  assert.match(body, /https:\/\/example.org\/tv\/hd\/seg107.ts/);
  assert.equal(body.match(/#EXTINF/g).length, 3);
  assert.doesNotMatch(body, /PROGRAM-DATE-TIME/);
  assert.match(app.loads()[0].payload.uri, /^http:\/\/127\.0\.0\.1:/);
  app.event({ loadCompleted: true });
  app.event({ playing: true });
  await app.fire(2500);
  const refresh = app.calls.find(m => m.type === 'live-refresh');
  assert.match(refresh.body, /seg110.ts/);
  assert.match(refresh.body, /MEDIA-SEQUENCE:107\n/);
  assert.equal(app.calls.some(m => m.uri?.endsWith('/seek')), false);
  app.send({ type: 'player-stop' });
  assert.equal(app.timers.size, 0);
  assert.ok(app.calls.some(m => m.type === 'live-refresh' && m.body === ''));
});

test('unsupported playlists stay on the original URL', async () => {
  for (const body of [playlist(0, 20), playlist(0, 2), 'bad',
    playlist() + '\n#EXT-X-ENDLIST', playlist() + '\n#EXT-X-KEY:METHOD=AES-128',
    playlist() + '\n#EXT-X-DISCONTINUITY', playlist().replace('seg109.ts', 'file:///local'),
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\na\n#EXT-X-STREAM-INF:BANDWIDTH=2\nb']) {
    const app = open(() => body);
    await app.start();
    assert.equal(app.loads()[0].payload.uri, url);
    assert.equal(app.calls.some(m => m.live), false);
  }
});

test('a late response from a previous channel cannot replace the new one', async () => {
  let resolve;
  const app = open(() => new Promise(done => { resolve = done; }));
  await app.start();
  await app.start({ live: false, url: 'https://example.org/movie.mp4' });
  assert.ok(app.requests[0].options.signal.aborted);
  resolve(playlist());
  await app.flush();
  assert.equal(app.requests.length, 1);
  assert.equal(app.loads().length, 1);
  assert.equal(app.calls.some(m => m.live), false);
  assert.equal(app.timers.size, 0);
});

test('pause defers fallback, resume allows one direct retry with the chosen audio', async () => {
  const app = open();
  await app.start();
  app.event({ loadCompleted: true });
  app.send({ type: 'player-set', paused: true, audio: '2' });
  await app.fire(4000);
  assert.equal(app.loads().length, 1);
  app.send({ type: 'player-set', paused: false });
  await app.fire(1000);
  assert.equal(app.loads().length, 2);
  assert.equal(app.loads()[1].payload.uri, url);
  app.event({ loadCompleted: true });
  assert.equal(app.calls.filter(m => m.uri?.endsWith('/selectTrack')).at(-1).payload.index, 1);
});

test('a stale playlist switches back to the original stream', async () => {
  const app = open();
  await app.start();
  app.event({ loadCompleted: true });
  app.event({ playing: true });
  for (let i = 0; i < 5; i++) await app.fire(2500);
  assert.equal(app.loads()[1].payload.uri, url);
});
