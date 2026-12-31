# patch.py <start.js> <out>: starts live HLS channels at once
import sys
from pathlib import Path
s=open(sys.argv[1],encoding='utf8').read()
def r(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
r("""  // The TV gave the pipeline to another app.
""","""  // Fallback for channels without a rolling window.
  // The pipeline decodes a live playlist from its beginning to where it starts, about 15 s of work
  // at the usual three segments from the end. Told to start at the beginning it plays at once, once
  // a seek there has put its clock right. A seek further on makes it catch up with the picture frozen,
  // so a channel plays from the playlist's beginning, unless that is this far back.
  const LONGEST_LIVE_MS = 90_000;
  // At times it is stuck from the load on: it buffers, and never says it has loaded. It is opened
  // again then, the plain way after a few tries.
  const QUICK_OPEN_MS = 6000;
  const QUICK_LOAD_MS = 1200;
  const QUICK_SEEK_MS = 2500;
  const QUICK_TRIES = 3;
  // The picture can stand still this far into playing, until it is in step with the sound.
  const QUICK_SETTLE_MS = 1200;
  // After this many channels the quick way did not open, it is left alone.
  const QUICK_FAILS = 2;
  // The TV gave the pipeline to another app.
""")
r("""    let reloading = false;

    const send""","""    let reloading = false;
    // A quick start under way: whether the playlist is short, and the seek done. Null when done.
    let quick = null;
    let quickTimer = 0;
    let quickFails = 0;
    let openedAt = 0;
    let cancelSD = () => {};

    const send""")
r("""    async function load(message) {
      close();
      source = message;
""", Path(__file__).with_name("live.js").read_text(encoding="utf8") + """    // Whether a live playlist is short enough to play from its beginning.
    async function isShort(url, headers = {}) {
      let reply = await fetch(url, { headers });
      let lines = (await reply.text()).split(/\\r?\\n/);
      const variant = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF'));
      if (variant >= 0) {
        const next = lines.slice(variant + 1).find((l) => l && l[0] !== '#');
        reply = await fetch(new URL(next, reply.url || url).href, { headers });
        lines = (await reply.text()).split(/\\r?\\n/);
      }
      let seconds = 0;
      for (const line of lines)
        if (line.startsWith('#EXTINF:')) seconds += parseFloat(line.slice(8));
      return seconds > 0 && seconds * 1000 <= LONGEST_LIVE_MS;
    }

    function quickLimit(ms, why) {
      clearTimeout(quickTimer);
      quickTimer = setTimeout(quickFailed, ms, why);
    }

    async function quickSeek() {
      quickLimit(QUICK_SEEK_MS, 'no playlist');
      const load = loads;
      const short = await quick.short;
      if (load !== loads || !quick) return;
      if (!short) return quickFailed('not one to play from its beginning', true);
      quickLimit(QUICK_SEEK_MS, 'no picture');
      void send('seek', { position: 0 });
    }

    // Until the seek is done the times are of where it opened.
    function quickStep(time) {
      if (!quick.arrived || time > LONGEST_LIVE_MS) return;
      if (quick.last === undefined || time <= quick.last) {
        quick.last = time;
        return;
      }
      if (time < QUICK_SETTLE_MS) {
        quick.last = time;
        quickLimit(QUICK_SEEK_MS, 'stalled');
        return;
      }
      quick = null;
      clearTimeout(quickTimer);
      quickFails = 0;
      state.buffering = false;
      state.positionMs = time;
      state.positionAt = performance.now();
      log(`live: playing after ${Math.round(performance.now() - openedAt)} ms`);
      if (!paused) restarted();
      report();
    }

    function quickFailed(why, plain) {
      if (!quick) return;
      clearTimeout(quickTimer);
      if (paused) {
        quickTimer = setTimeout(quickFailed, QUICK_SEEK_MS, why, plain);
        return;
      }
      const tries = plain ? QUICK_TRIES : (source.tries ?? 0) + 1;
      if (tries === QUICK_TRIES && !plain) quickFails++;
      log(`live: ${why}, opening it again`);
      reopen({ ...source, tries });
    }

    function reopen(again) {
      const picks = picked;
      const wasLoaded = loaded || reloading;
      const since = openedAt;
      void load(again);
      picked = picks;
      reloading = wasLoaded;
      openedAt = since;
    }

    async function load(message) {
      close();
      source = message;
      openedAt = performance.now();
""")
r("""      if (header) option.transmission = { httpHeader: header };
""","""      if (header) option.transmission = { httpHeader: header };
      if (
        !local && !message.plain && probe.short !== false && message.live &&
        (message.tries ?? 0) < QUICK_TRIES &&
        !paused &&
        isHls(url) &&
        quickFails < QUICK_FAILS
      ) {
        quick = {
          short: probe.short ?? isShort(url, message.headers).catch(() => false),
        };
        quickLimit(QUICK_OPEN_MS, 'nothing came');
        option.transmission = { ...option.transmission, playTime: { start: 1 } };
      }
""")
r("""        const time = event.currentTime;
        state.positionMs = typeof time === 'object' ? time.currentTime : time;
""","""        const time = event.currentTime;
        const at = typeof time === 'object' ? time.currentTime : time;
        if (quick) return quickStep(at);
        state.positionMs = at;
""")
r("""        reloading = false;
        if (startMs > 0) seek(startMs);
""","""        reloading = false;
        if (quick) {
          state.buffering = true;
          restarting = true;
          void quickSeek();
        } else if (startMs > 0) seek(startMs);
""")
r("""      } else if (event.bufferingStart) {
""","""      } else if (quick && event.bufferRange && !loaded) {
        if (!quick.buffers) quickLimit(QUICK_LOAD_MS, 'stuck loading');
        quick.buffers = true;
      } else if (
        quick &&
        (event.bufferingStart || event.bufferingEnd || event.playing)
      ) {
        return;
      } else if (event.bufferingStart) {
""")
r("""      } else if (event.seekDone) {
        seekNext();
""","""      } else if (event.seekDone) {
        if (quick) quick.arrived = true;
        else seekNext();
""")
r("""        if (errorCode === TAKEN) return release();
""","""        if (errorCode === TAKEN) return release();
        if (rolling) return fallback(rolling);
        if (quick) return quickFailed('player error ' + errorCode);
""")
r("""      anchor();
      state.positionAt = 0;
      seeking = false;
""","""      stopRolling();
      quick = null;
      clearTimeout(quickTimer);
      anchor();
      state.positionAt = 0;
      seeking = false;
""")
r("""      reloading = false;
      clearInterval(reporter);
      if (media)""","""      reloading = false;
      stopRolling();
      quick = null;
      clearTimeout(quickTimer);
      clearInterval(reporter);
      if (media)""")
r("""        if (restarting) restarted();
      } else if""","""        if (rolling) {
          lastLiveOrigin = rolling.origin;
          if (slowOrigin === rolling.origin) slowOrigin = null;
          clearTimeout(rolling.watch);
        }
        if (restarting) {
          if (source.live)
            log(`live: playing after ${Math.round(performance.now() - openedAt)} ms`);
          restarted();
        }
      } else if""")
r("""      if (!media) return;
      if (!loaded) {""","""      // One made during a quick start would freeze the picture.
      if (!media || quick) return;
      if (!loaded) {""")
r("""    function ended(reason, error) {
      opening = false;
""","""    function ended(reason, error) {
      opening = false;
      stopRolling();
      quick = null;
      clearTimeout(quickTimer);
""")
r("""      const video = await ask({ type: 'video-window' });
""","""      if (load !== loads) return;
      const eligible = message.live && !message.direct && !message.tries && !paused &&
        !startMs && isHls(url) && /^https?:/i.test(message.url) &&
        Object.keys(message.headers ?? {}).every(k => /^(user-agent|referer)$/i.test(k));
      const probe = {};
      const [video, local] = await Promise.all([
        ask({ type: 'video-window' }),
        eligible ? prepareLive(url, message.headers, probe) : null,
      ]);
""")
r("""        uri: url,
""","""        uri: local || url,
""")
r("""      if (!reply.mediaId)
""","""      if (!reply.mediaId && rolling) return fallback(rolling);
      if (!reply.mediaId)
""")
r("    function close() {", "    function close() {\n      cancelSD();")
r("    function release() {", "    function release() {\n      cancelSD();")
r("""        const { width, height, frameRate } = event.videoInfo;
        Object.assign(state, { width, height, frameRate });
        void ask({ type: 'video-window', video: event.videoInfo });
""","""        cancelSD();
        const info = event.videoInfo;
        const { width, height, frameRate } = info;
        // The UI aperture and the native plane both fit their own rectangle.
        // Give both the display width, otherwise anamorphic HD gets fitted twice.
        let displayWidth = width;
        if (source && source.live && width > 0 && height > 0) {
          const par = info.pixelAspectRatio;
          if (par && par.width > 0 && par.height > 0) {
            const scaled = Math.round(width * par.width / par.height);
            if (Number.isFinite(scaled) && scaled > 0 && scaled <= 16384) displayWidth = scaled;
          } else if (height === 1080 && (width === 1280 || width === 1440)) {
            // Some LG pipelines only expose the PAR to the system compositor.
            displayWidth = 1920;
          }
        }
        Object.assign(state, { width: displayWidth, height, frameRate });
        const video = displayWidth === width ? info : { ...info, width: displayWidth };
        void ask({ type: 'video-window', video });
""" + Path(__file__).with_name("sd.js").read_text(encoding="utf8"))
open(sys.argv[2],'w',encoding='utf8',newline='\n').write(s)
