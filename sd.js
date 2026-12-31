        // Some webOS 6 players only report the SD pixel ratio to the compositor.
        // Keep the normal layout until the optional local helper has a valid width.
        if (source?.live && width === 720 && height === 576 && displayWidth === width) {
          const session = media, generation = loads;
          let cancelled = false, timer, request;
          cancelSD = () => {
            cancelled = true;
            clearTimeout(timer);
            request?.abort();
            cancelSD = () => {};
          };
          const valid = () => !cancelled && media === session && loads === generation && source?.live;
          async function fitSD(attempt) {
            if (!valid()) return;
            request = new AbortController();
            const timeout = setTimeout(() => request.abort(), 2200);
            let pixels = 0;
            try {
              const response = await fetch('http://127.0.0.1:18765/sd', {
                signal: request.signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
              });
              if (!response.ok) return;
              pixels = Number(await response.text());
            } catch (_) {
              return;
            } finally {
              clearTimeout(timeout);
            }
            if (!valid()) return;
            // A zero means the helper is present but the plane isn't ready yet.
            if (pixels === 0 && attempt < 3) {
              timer = setTimeout(() => fitSD(attempt + 1), 650);
              return;
            }
            if (!Number.isInteger(pixels) || pixels < 576 || pixels > 1440 || pixels === state.width) return;
            state.width = pixels;
            void ask({ type: 'video-window', video: { ...info, width: pixels } });
            report();
          }
          timer = setTimeout(() => fitSD(0), 850);
        }
