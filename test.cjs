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
    calls, requests, send, flush, timers, subscribe: window.aiostreamsApp.subscribe,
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

async function afterFirstChannel() {
  let finish;
  const app = open(u => u === url ? playlist() : new Promise(resolve => { finish = resolve; }));
  await app.start();
  app.event({ loadCompleted: true });
  app.event({ playing: true });
  app.send({ type: 'player-stop' });
  return { app, resolve: body => finish(body) };
}

test('same origin opens the next player before its fresh list arrives', async () => {
  const { app, resolve } = await afterFirstChannel();
  const next = new URL('next.m3u8', url).href;
  await app.start({ url: next });
  assert.equal(app.requests.at(-1).u, next);
  assert.equal(app.loads().length, 2);
  assert.equal(app.calls.findLast(m => m.type === 'loopback').live, '');
  resolve(playlist(200));
  await app.flush();
  assert.match(app.calls.findLast(m => m.type === 'live-refresh').body, /seg207\.ts/);
  assert.equal(app.loads().length, 2);
  app.event({ loadCompleted: true });
  app.event({ playing: true });
  app.send({ type: 'player-stop' });
  assert.equal(app.timers.size, 0);
});

test('a different origin is checked first', async () => {
  const { app, resolve } = await afterFirstChannel();
  await app.start({ url: 'https://other.example.org/channel.m3u8' });
  assert.equal(app.loads().length, 1);
  app.send({ type: 'player-stop' });
  resolve(playlist(200));
  await app.flush();
  assert.equal(app.loads().length, 1);
  assert.equal(app.timers.size, 0);
});

test('closing a pending local window discards a late playlist', async () => {
  const { app, resolve } = await afterFirstChannel();
  await app.start({ url: new URL('next.m3u8', url).href });
  app.send({ type: 'player-stop' });
  resolve(playlist(200));
  await app.flush();
  assert.equal(app.calls.findLast(m => m.type === 'live-refresh').body, '');
  assert.equal(app.timers.size, 0);
});

test('unsupported next channel unloads the pending player and opens directly', async () => {
  const { app, resolve } = await afterFirstChannel();
  const next = new URL('archive.m3u8', url).href;
  await app.start({ url: next });
  resolve(playlist(200, 30));
  await app.flush();
  assert.equal(app.loads().length, 3);
  assert.equal(app.loads().at(-1).payload.uri, next);
  assert.equal(app.loads().at(-1).payload.payload.option.transmission?.playTime, undefined);
  assert.equal(app.calls.findLast(m => m.type === 'live-refresh').body, '');
  app.send({ type: 'player-stop' });
  assert.equal(app.timers.size, 0);
});

test('slow first list overlaps decoder setup and refreshes the reserved address', async () => {
  let finish;
  const app = open(() => new Promise(resolve => { finish = resolve; }));
  await app.start();
  assert.equal(app.loads().length, 0);
  await app.fire(45);
  assert.equal(app.loads().length, 1);
  const local = app.loads()[0].payload.uri;
  assert.match(local, /^http:\/\/127\.0\.0\.1:/);
  finish(playlist());
  await app.flush();
  const updated = app.calls.find(m => m.type === 'live-refresh');
  assert.equal(updated.url, local);
  assert.match(updated.body, /seg107\.ts/);
  app.send({ type: 'player-stop' });
  assert.equal(app.timers.size, 0);
});

test('anamorphic SPORT1 HD and channel changes use display dimensions', async () => {
  const app = open();
  await app.start();
  const reports = [];
  app.subscribe(m => { if (m.type === 'player-state') reports.push(m); });
  app.event({ loadCompleted: true });
  for (const [width, height, pixelAspectRatio, expected] of [
    [1280, 1080, { width: 3, height: 2 }, 1920],
    [1280, 1080, undefined, 1920],
    [1440, 1080, undefined, 1920],
    [1440, 1080, { width: 1, height: 1 }, 1440],
    [720, 576, { width: 64, height: 45 }, 1024],
    [1280, 720, undefined, 1280],
    [1920, 1080, { width: 1, height: 0 }, 1920],
  ]) {
    app.event({ videoInfo: { width, height, pixelAspectRatio, frameRate: 25 } });
    const video = app.calls.findLast(m => m.type === 'video-window').video;
    assert.equal(video.width, expected);
    assert.equal(video.height, height);
    assert.equal(reports.at(-1).videoWidth, expected);
    assert.equal(reports.at(-1).videoHeight, height);
    await app.flush();
  }
});

test('recorded videos retain the previous layout', async () => {
  const app = open();
  await app.start({ live: false });
  app.event({ videoInfo: { width: 1280, height: 1080, pixelAspectRatio: { width: 3, height: 2 } } });
  assert.equal(app.calls.findLast(m => m.type === 'video-window').video.width, 1280);
});
