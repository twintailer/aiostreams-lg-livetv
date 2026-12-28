    // Only trim simple, single-rendition live playlists. Delegate encryption,
    // discontinuities, alternate tracks, multi-bitrate and DVR to the player.
    function httpUrl(value, base) {
      const url = new URL(value, base);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password)
        throw new Error('unsupported HLS address');
      return url.href;
    }

    function liveWindow(lines, base, first) {
      const segments = [];
      let target, sequence, duration, version;
      for (const line of lines.slice(1)) {
        if (/^#EXT-X-TARGETDURATION:\d+$/.test(line)) target = Number(line.split(':')[1]);
        else if (/^#EXT-X-MEDIA-SEQUENCE:\d+$/.test(line)) sequence = Number(line.split(':')[1]);
        else if (/^#EXT-X-VERSION:\d+$/.test(line)) version = line;
        else if (/^#EXTINF:\d+(\.\d+)?,/.test(line) && duration === undefined)
          duration = parseFloat(line.slice(8));
        else if (!line.startsWith('#') && duration > 0) {
          segments.push({ duration, url: httpUrl(line, base) });
          duration = undefined;
        } else if (line.startsWith('#EXT') && !/^#EXT-X-(PROGRAM-DATE-TIME:|INDEPENDENT-SEGMENTS$)/.test(line))
          return null;
        else if (!line.startsWith('#')) return null;
      }
      if (lines[0] !== '#EXTM3U' || !Number.isSafeInteger(sequence + segments.length) ||
          !(target >= 1 && target <= 10) || duration !== undefined ||
          segments.length < 3 || segments.some(s => s.duration > target + 0.5) ||
          segments.reduce((sum, s) => sum + s.duration, 0) * 1000 > LONGEST_LIVE_MS)
        return null;

      // Start three target durations back, with at least twelve seconds in
      // reserve. Let the window grow on refresh so late reads still overlap.
      let from = segments.length;
      let seconds = 0;
      while (from && (seconds < Math.max(12, 3 * target) || segments.length - from < 3))
        seconds += segments[--from].duration;
      if (seconds < 12) return null;
      if (first !== undefined) from = Math.max(0, Math.min(from, first - sequence));
      const body = [
        '#EXTM3U', ...(version ? [version] : []),
        '#EXT-X-TARGETDURATION:' + target,
        '#EXT-X-MEDIA-SEQUENCE:' + (sequence + from),
        '#EXT-X-START:TIME-OFFSET=0.01',
        ...segments.slice(from).map(s => '#EXTINF:' + s.duration + ',\n' + s.url),
        '',
      ].join('\n');
      return { body, target, first: sequence + from, end: sequence + segments.length };
    }

    async function readList(url, headers, signal) {
      const reply = await fetch(url, { headers, signal });
      if (!reply.ok) throw new Error('unavailable playlist');
      const body = await reply.text();
      if (body.length > 256 * 1024) throw new Error('large playlist');
      const lines = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      return { lines, base: reply.url || url };
    }

    let rolling = null;

    function stopRolling() {
      if (!rolling) return;
      clearTimeout(rolling.timer);
      clearTimeout(rolling.watch);
      rolling.controller?.abort();
      if (rolling.url) post({ type: 'live-refresh', url: rolling.url, body: '' });
      rolling = null;
    }

    function fallback(session) {
      if (rolling !== session) return;
      if (paused) {
        clearTimeout(session.watch);
        session.watch = setTimeout(() => fallback(session), 1000);
        return;
      }
      lastLiveOrigin = null;
      slowOrigin = session.origin;
      log('live: switching to direct playback');
      reopen({ ...source, direct: true, plain: session.probe.short === false });
    }

    function schedule(session, ms) {
      session.timer = setTimeout(async () => {
        if (rolling !== session) return;
        let next;
        const controller = session.controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3000);
        try {
          const { lines, base } = await readList(session.mediaUrl, session.headers, controller.signal);
          next = liveWindow(lines, base, session.first);
        } catch {
          // A transient network failure should not interrupt buffered playback.
        } finally {
          clearTimeout(timeout);
        }
        if (rolling !== session) return;
        if (next && next.end > session.end) {
          post({ type: 'live-refresh', url: session.url, body: next.body });
          session.end = next.end;
          session.updated = performance.now();
        } else if (performance.now() - session.updated > Math.max(9000, 2200 * session.target)) {
          return fallback(session);
        }
        schedule(session, next ? session.target * 500 : 800);
      }, ms);
    }

    // Remember only the origins of the last success and fallback. Never
    // reuse signed playlists or video data, or open a channel before selection.
    let lastLiveOrigin = null;
    let slowOrigin = null;

    async function firstWindow(url, headers, controller, probe) {
      const timeout = setTimeout(() => controller.abort(), 1800);
      try {
        let list = await readList(url, headers, controller.signal);
        const variants = list.lines.filter(l => l.startsWith('#EXT-X-STREAM-INF:'));
        if (variants.length) {
          const paths = list.lines.filter(l => !l.startsWith('#'));
          if (variants.length !== 1 || paths.length !== 1 ||
              list.lines.some(l => /^#EXT-X-(MEDIA:|SESSION-|DEFINE:|CONTENT-STEERING:)/.test(l)))
            return null;
          url = httpUrl(paths[0], list.base);
          list = await readList(url, headers, controller.signal);
        }
        // Reuse the probe if this list needs the previous start method.
        const seconds = list.lines.reduce((sum, line) =>
          line.startsWith('#EXTINF:') ? sum + parseFloat(line.slice(8)) : sum, 0);
        probe.short = seconds > 0 && seconds * 1000 <= LONGEST_LIVE_MS &&
          !list.lines.includes('#EXT-X-ENDLIST');
        const window = liveWindow(list.lines, list.base);
        return window && { ...window, mediaUrl: url };
      } catch {
        return null;
      } finally {
        clearTimeout(timeout);
      }
    }

    async function prepareLive(url, headers, probe) {
      let origin;
      try {
        origin = new URL(url).origin;
      } catch {
        return null;
      }
      const controller = new AbortController();
      const session = rolling = { controller, headers, origin, probe };
      const pending = firstWindow(url, headers, controller, probe);
      let grace;
      try {
        // Give unknown sources 45 ms to rule out incompatible lists. Overlap
        // slower requests with decoder setup. After a fallback always check
        // that origin first until a compatible list plays successfully.
        let initial;
        if (!origin || origin === slowOrigin) initial = await pending;
        else if (origin !== lastLiveOrigin) {
          initial = await Promise.race([
            pending,
            new Promise(resolve => { grace = setTimeout(resolve, 45); }),
          ]);
        }
        const parallel = initial === undefined;
        if (rolling !== session || (!parallel && !initial)) return null;
        const local = await ask({ type: 'loopback', live: initial?.body ?? '', url: '' });
        if (!local.url) return null;
        if (rolling !== session) {
          post({ type: 'live-refresh', url: local.url, body: '' });
          return null;
        }
        session.url = local.url;
        session.watch = setTimeout(() => fallback(session), 4000);
        void pending.then(window => {
          if (rolling !== session) return;
          if (!window) return fallback(session);
          if (parallel) post({ type: 'live-refresh', url: session.url, body: window.body });
          Object.assign(session, window, { updated: performance.now() });
          schedule(session, window.target * 500);
        });
        return session.url;
      } finally {
        clearTimeout(grace);
        if (rolling === session && !session.url) stopRolling();
      }
    }
