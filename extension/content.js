// Runs inside music.youtube.com pages. It does nothing until you press Start
// in the extension popup while your "Liked music" playlist is open.
//
// What it does: goes through the songs on the Liked music page and presses
// the thumbs-up on each one, which removes the like. YouTube Music has no
// "remove all" option for this list, so this does it one song at a time,
// the same way you would by hand.

(() => {
  if (window.__ytmUnlikeAllLoaded) return; // never install twice in one page
  window.__ytmUnlikeAllLoaded = true;

  // ---- Settings -----------------------------------------------------------
  const CLICK_DELAY_MS = 350;       // pause between songs, to stay under rate limits
  const CONFIRM_TIMEOUT_MS = 4000;  // how long to wait for YouTube to confirm an unlike
  const LOAD_MORE_TIMEOUT_MS = 10000; // how long to wait for more songs after scrolling
  const LOAD_MORE_ATTEMPTS = 3;     // scroll attempts with no new songs before finishing
  const MAX_FAILS_IN_A_ROW = 5;     // stop if YouTube keeps ignoring clicks (throttling)

  const ROW_SELECTOR = 'ytmusic-responsive-list-item-renderer';
  const LIKE_RENDERER_SELECTOR = 'ytmusic-like-button-renderer';

  const delay = (ms) => new Promise((res) => setTimeout(res, ms));

  // ---- State shown in the popup ------------------------------------------
  const state = {
    phase: 'idle', // idle | running | stopping | stopped | done | error
    unliked: 0,
    failed: 0,
    message: '',
  };
  let stopRequested = false;

  const log = (...args) => console.log('[YTM Unlike All]', ...args);

  function setMessage(msg) {
    state.message = msg;
    log(msg);
  }

  // ---- Page checks --------------------------------------------------------
  function isLikedMusicPage() {
    return (
      location.hostname === 'music.youtube.com' &&
      location.pathname === '/playlist' &&
      new URLSearchParams(location.search).get('list') === 'LM'
    );
  }

  // YouTube Music stores the like state as LIKE, DISLIKE or INDIFFERENT.
  function likeStatus(renderer) {
    return renderer.getAttribute('like-status') || renderer.likeStatus || null;
  }

  // Find the thumbs-UP button specifically. Clicking thumbs-down would mark
  // the song as disliked, which is not what we want.
  function findThumbsUp(renderer) {
    const specific = renderer.querySelector(
      '#button-shape-like button, ' +
      'button.like, .like button, tp-yt-paper-icon-button.like, ' +
      '#like-button button'
    );
    if (specific) return specific;

    // Fallback: YouTube Music lays these out as [thumbs down][thumbs up].
    // Only trust that when there are exactly two buttons. If this guess is
    // ever wrong, the check after the click catches it and undoes it.
    const buttons = renderer.querySelectorAll('button');
    if (buttons.length === 2) return buttons[1];
    return null;
  }

  // Wait until YouTube updates the song's like state away from LIKE.
  async function waitForStatusChange(renderer) {
    const start = Date.now();
    while (Date.now() - start < CONFIRM_TIMEOUT_MS) {
      const status = likeStatus(renderer);
      if (status !== 'LIKE') return status;
      await delay(100);
    }
    return likeStatus(renderer);
  }

  // Scroll to the end of the list and wait for YouTube to load more songs.
  // Returns true if new songs appeared.
  async function loadMoreRows(handled) {
    const rows = document.querySelectorAll(ROW_SELECTOR);
    const last = rows[rows.length - 1];
    // scrollIntoView works whichever element is the scrolling container.
    if (last) last.scrollIntoView({ block: 'end' });
    window.scrollTo(0, document.documentElement.scrollHeight);

    const start = Date.now();
    while (Date.now() - start < LOAD_MORE_TIMEOUT_MS) {
      if (stopRequested) return false;
      const anyNew = Array.from(document.querySelectorAll(ROW_SELECTOR))
        .some((row) => !handled.has(row));
      if (anyNew) return true;
      await delay(250);
    }
    return false;
  }

  // ---- Main loop ----------------------------------------------------------
  async function run() {
    state.phase = 'running';
    state.unliked = 0;
    state.failed = 0;
    stopRequested = false;
    setMessage('Starting…');

    // Every row is visited at most once per run. This is what stops the
    // script from clicking a song a second time (which would like it again)
    // while YouTube is still updating the page.
    const handled = new WeakSet();
    let failsInARow = 0;
    let emptyScrolls = 0;

    while (!stopRequested) {
      if (!isLikedMusicPage()) {
        state.phase = 'error';
        setMessage('You left the Liked music page, so it stopped.');
        return;
      }

      const pending = Array.from(document.querySelectorAll(ROW_SELECTOR))
        .filter((row) => !handled.has(row));

      for (const row of pending) {
        if (stopRequested) break;
        handled.add(row);

        const renderer = row.querySelector(LIKE_RENDERER_SELECTOR);
        if (!renderer || likeStatus(renderer) !== 'LIKE') continue;

        const button = findThumbsUp(renderer);
        if (!button) {
          state.failed++;
          log('Could not find the thumbs-up button for a song; skipped it.', row);
          continue;
        }

        row.scrollIntoView({ block: 'nearest' });
        button.click();
        const after = await waitForStatusChange(renderer);

        if (after === 'DISLIKE') {
          // Wrong button: undo it right away (pressing thumbs-down again
          // clears the dislike) and stop, so no more songs are affected.
          button.click();
          await waitForStatusChange(renderer);
          state.phase = 'error';
          setMessage(
            'Stopped: YouTube Music changed its buttons and the extension ' +
            'pressed thumbs-down by mistake. It undid that one. ' +
            'The extension needs an update before running again.'
          );
          return;
        }

        if (after === 'LIKE') {
          state.failed++;
          failsInARow++;
          log('YouTube did not confirm an unlike; not retrying this song.', row);
          if (failsInARow >= MAX_FAILS_IN_A_ROW) {
            state.phase = 'error';
            setMessage(
              `Stopped: YouTube ignored ${MAX_FAILS_IN_A_ROW} unlikes in a row, ` +
              'which usually means it is rate limiting. Wait a few minutes, ' +
              'reload the page, and press Start again.'
            );
            return;
          }
        } else {
          state.unliked++;
          failsInARow = 0;
          setMessage(`Unliked ${state.unliked} song${state.unliked === 1 ? '' : 's'}…`);
        }

        await delay(CLICK_DELAY_MS);
      }

      if (stopRequested) break;

      // Everything loaded so far has been handled: ask YouTube for more.
      setMessage(`Unliked ${state.unliked} so far. Loading more songs…`);
      const gotMore = await loadMoreRows(handled);
      if (gotMore) {
        emptyScrolls = 0;
      } else if (++emptyScrolls >= LOAD_MORE_ATTEMPTS) {
        break;
      }
    }

    if (stopRequested) {
      state.phase = 'stopped';
      setMessage(`Stopped. Unliked ${state.unliked} song${state.unliked === 1 ? '' : 's'}.`);
    } else {
      state.phase = 'done';
      setMessage(
        `Finished: unliked ${state.unliked} song${state.unliked === 1 ? '' : 's'}. ` +
        'Reload the page to check; if any songs are left, press Start again.'
      );
    }
  }

  // ---- Messages from the popup -------------------------------------------
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.cmd !== 'string') return;

    if (msg.cmd === 'start') {
      if (state.phase === 'running' || state.phase === 'stopping') {
        // already going
      } else if (!isLikedMusicPage()) {
        state.phase = 'idle';
        state.message = '';
      } else {
        run().catch((err) => {
          state.phase = 'error';
          setMessage('Stopped because of an unexpected error: ' + err.message);
          console.error(err);
        });
      }
    } else if (msg.cmd === 'stop') {
      if (state.phase === 'running') {
        stopRequested = true;
        state.phase = 'stopping';
        setMessage('Stopping after the current song…');
      }
    }

    sendResponse({ ...state, onLikedPage: isLikedMusicPage() });
  });
})();
