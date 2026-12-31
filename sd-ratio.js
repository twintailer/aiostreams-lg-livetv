'use strict';
// Optional webOS 6 helper. Expose only the active AIOStreams SD display width.
const http = require('http');
const { execFileSync } = require('child_process');

function displayWidth(status) {
  if (!status || !status.returnValue || !Array.isArray(status.video)) return 0;
  const plane = status.video.find(v => v.connected && !v.muted && v.sink === 'MAIN' &&
    v.appId === 'io.github.viren070.aiostreams' && v.width === 720 && v.height === 576);
  const par = plane && plane.videoInfo && plane.videoInfo.pixelAspectRatio;
  if (!par || !(par.width > 0 && par.height > 0)) return 0;
  const pixels = Math.round(720 * par.width / par.height);
  return pixels >= 576 && pixels <= 1440 ? pixels : 0;
}

module.exports = displayWidth;
if (require.main === module) {
  let last = 0;
  http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' || req.url !== '/sd' || req.headers.host !== '127.0.0.1:18765' ||
        Date.now() - last < 250) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    last = Date.now();
    let width = 0;
    try {
      const out = execFileSync('/usr/bin/luna-send', [
        '-n', '1', 'luna://com.webos.service.videooutput/getStatus', '{}',
      ], { timeout: 1800, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'ignore'] });
      width = displayWidth(JSON.parse(out));
    } catch (_) {
      // The plane may not yet be connected.
    }
    res.end(String(width));
  }).listen(18765, '127.0.0.1');
}
