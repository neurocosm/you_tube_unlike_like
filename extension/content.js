// Runs inside music.youtube.com pages. It does nothing until you press Start
// in the extension popup while your "Liked music" playlist is open.
//
// What it does: goes through the songs on the Liked music page and presses
// the thumbs-up on each one, which removes the like. YouTube Music has no
// "remove all" option for this list, so this does it one song at a time,
// the same way you would by hand.
//
// YouTube updates the button on the page right away but saves the change to
// its servers separately, and sometimes quietly drops some of those saves.
// So after each pass the extension reloads the page (which shows what YouTube
// actually saved) and goes again, until no liked songs are left.

(() => {
  if (window.__ytmUnlikeAllLoaded) return; // never install twice in one page
  window.__ytmUnlikeAllLoaded = true;

  // ---- Settings -----------------------------------------------------------
  const BASE_DELAY_MS = 600;          // normal pause between songs
  const MAX_DELAY_MS = 4000;          // slowest it backs off to
  const BREAK_EVERY = 25;             // take a short break after this many songs
  const BREAK_MS = 5000;
  const CONFIRM_TIMEOUT_MS = 4000;    // wait for the page to show the unlike
  const LOAD_MORE_TIMEOUT_MS = 10000; // wait for more songs after scrolling
  const LOAD_MORE_ATTEMPTS = 3;       // empty scrolls before the list is done
  const MAX_FAILS_IN_A_ROW = 5;       // YouTube ignoring clicks = rate limiting
  const SAVE_WAIT_MS = 5000;          // let YouTube finish saving before reload
  const COOLDOWN_MS = 90000;          // pause when rate limited
  const MAX_COOLDOWNS = 3;
  const MAX_PASSES = 10;
  const MAX_STUCK_PASSES = 2;         // passes in a row that make no progress
  const PAGE_LOAD_TIMEOUT_MS = 20000; // wait for songs to appear after reload
  const JOB_STALE_MS = 5 * 60 * 1000; // ignore a saved job older than this

  const ROW_SELECTOR = 'ytmusic-responsive-list-item-renderer';
  const LIKE_RENDERER_SELECTOR = 'ytmusic-like-button-renderer';

  // The only thing saved anywhere: a small "job in progress" note in this
  // tab's sessionStorage, so the next pass can carry on after a reload.
  // It is deleted when the job ends, and the browser drops it with the tab.
  const JOB_KEY = 'ytmUnlikeAll.job';

  const delay = (ms) => new Promise((res) => setTimeout(res, ms));
  const plural = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;
  const log = (...args) => console.log('[YTM Unlike All]', ...args);

  // ---- State shown in the popup ------------------------------------------
  const state = {
    // idle | running | reloading | cooldown | stopping | stopped | done | error
    phase: 'idle',
    pass: 0,
    found: 0,   // liked songs found this pass
    unliked: 0, // unlikes the page confirmed this pass
    failed: 0,  // unlikes the page did not confirm this pass
    message: '',
  };
  let stopRequested = false;

  function setMessage(msg) {
    state.message = msg;
    log(msg);
  }

  // ---- Saved job ----------------------------------------------------------
  function loadJob() {
    try {
      const job = JSON.parse(sessionStorage.getItem(JOB_KEY));
      if (job && Date.now() - job.updatedAt < JOB_STALE_MS) return job;
    } catch { /* ignore */ }
    clearJob();
    return null;
  }
  function saveJob(job) {
    job.updatedAt = Date.now();
    sessionStorage.setItem(JOB_KEY, JSON.stringify(job));
  }
  function clearJob() {
    sessionStorage.removeItem(JOB_KEY);
  }

  // ---- Page helpers -------------------------------------------------------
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

  async function waitForStatusChange(renderer) {
    const start = Date.now();
    while (Date.now() - start < CONFIRM_TIMEOUT_MS) {
      const status = likeStatus(renderer);
      if (status !== 'LIKE') return status;
      await delay(100);
    }
    return likeStatus(renderer);
  }

  // Sleep, but wake early if Stop is pressed or you leave the Liked page.
  // onTick(secondsLeft) lets callers show a countdown.
  async function wait(ms, onTick) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (stopRequested || !isLikedMusicPage()) return false;
      if (onTick) onTick(Math.ceil((end - Date.now()) / 1000));
      await delay(Math.min(250, end - Date.now()));
    }
    return !stopRequested && isLikedMusicPage();
  }

  // After a reload, wait for the song list to appear.
  async function waitForRows() {
    const start = Date.now();
    while (Date.now() - start < PAGE_LOAD_TIMEOUT_MS) {
      if (stopRequested) return;
      if (document.querySelector(`${ROW_SELECTOR} ${LIKE_RENDERER_SELECTOR}`)) {
        await delay(1500); // let the rest of the first batch render
        return;
      }
      await delay(250);
    }
  }

  // Scroll to the end of the list and wait for YouTube to load more songs.
  async function loadMoreRows(handled) {
    const rows = document.querySelectorAll(ROW_SELECTOR);
    const last = rows[rows.length - 1];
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

  // ---- One pass through the list ------------------------------------------
  // Returns: 'done' | 'stopped' | 'left' | 'wrongButton' | 'throttled'
  async function unlikePass() {
    // Every row is visited at most once per pass, so a slow page can never
    // make it click a song twice (which would like it again).
    const handled = new WeakSet();
    let failsInARow = 0;
    let emptyScrolls = 0;
    let clickDelay = BASE_DELAY_MS;
    let sinceBreak = 0;

    while (true) {
      if (stopRequested) return 'stopped';
      if (!isLikedMusicPage()) return 'left';

      const pending = Array.from(document.querySelectorAll(ROW_SELECTOR))
        .filter((row) => !handled.has(row));

      for (const row of pending) {
        if (stopRequested) return 'stopped';
        handled.add(row);

        const renderer = row.querySelector(LIKE_RENDERER_SELECTOR);
        if (!renderer || likeStatus(renderer) !== 'LIKE') continue;
        state.found++;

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
          return 'wrongButton';
        }

        if (after === 'LIKE') {
          state.failed++;
          failsInARow++;
          clickDelay = Math.min(clickDelay * 2, MAX_DELAY_MS); // back off
          log('The page did not confirm an unlike; not retrying it this pass.', row);
          if (failsInARow >= MAX_FAILS_IN_A_ROW) return 'throttled';
        } else {
          state.unliked++;
          failsInARow = 0;
          clickDelay = Math.max(BASE_DELAY_MS, Math.round(clickDelay * 0.8));
          setMessage(`Pass ${state.pass}: unliked ${plural(state.unliked, 'song')}…`);
        }

        if (++sinceBreak >= BREAK_EVERY) {
          sinceBreak = 0;
          setMessage(`Pass ${state.pass}: short break so YouTube can keep up…`);
          if (!(await wait(BREAK_MS))) return stopRequested ? 'stopped' : 'left';
        } else {
          await delay(clickDelay);
        }
      }

      if (stopRequested) return 'stopped';

      // Everything loaded so far has been handled: ask YouTube for more.
      setMessage(`Pass ${state.pass}: unliked ${state.unliked} so far. Loading more songs…`);
      if (await loadMoreRows(handled)) {
        emptyScrolls = 0;
      } else if (++emptyScrolls >= LOAD_MORE_ATTEMPTS) {
        return 'done';
      }
    }
  }

  // ---- A whole job: passes with reloads in between --------------------------
  function finish(phase, msg) {
    clearJob();
    state.phase = phase;
    setMessage(msg);
  }

  async function reloadForNextPass(job, waitMs, label) {
    saveJob(job);
    const ok = await wait(waitMs, (s) => {
      state.message = `${label} Reloading in ${s}s…`;
    });
    if (!ok) {
      if (stopRequested) finish('stopped', 'Stopped.');
      else finish('error', 'You left the Liked music page, so it stopped.');
      return;
    }
    saveJob(job); // refresh the timestamp right before reloading
    state.message = 'Reloading the page…';
    location.reload();
  }

  async function runPass() {
    const job = loadJob();
    if (!job) return;

    stopRequested = false;
    state.phase = 'running';
    state.pass = job.pass;
    state.found = 0;
    state.unliked = 0;
    state.failed = 0;
    setMessage(`Pass ${job.pass}: waiting for the song list…`);

    await waitForRows();
    const result = await unlikePass();

    if (result === 'stopped') {
      return finish('stopped', `Stopped during pass ${job.pass}.`);
    }
    if (result === 'left') {
      return finish('error', 'You left the Liked music page, so it stopped.');
    }
    if (result === 'wrongButton') {
      return finish('error',
        'Stopped: YouTube Music changed its buttons and the extension ' +
        'pressed thumbs-down by mistake. It undid that one. ' +
        'The extension needs an update before running again.');
    }
    if (result === 'throttled') {
      if (job.cooldowns >= MAX_COOLDOWNS) {
        return finish('error',
          'Stopped: YouTube keeps ignoring unlikes (rate limiting). ' +
          'Try again in an hour or so; it will pick up what is left.');
      }
      job.cooldowns++;
      job.pass++;
      state.phase = 'cooldown';
      return reloadForNextPass(job, COOLDOWN_MS,
        'YouTube is rate limiting. Waiting before trying again.');
    }

    // result === 'done': reached the end of the list.
    if (state.found === 0) {
      return finish('done', job.pass === 1
        ? 'There are no liked songs on this page. Nothing to do.'
        : `All done: your Liked music list is empty ` +
          `(took ${plural(job.pass - 1, 'pass', 'passes')}).`);
    }
    // YouTube can drop a whole pass's worth of unlikes now and then, so only
    // give up after several passes in a row that don't shrink the list.
    if (job.lastFound !== null && state.found >= job.lastFound) {
      job.stuck++;
      if (job.stuck >= MAX_STUCK_PASSES) {
        return finish('error',
          `Stopped: the last ${MAX_STUCK_PASSES} passes each found ` +
          `${plural(state.found, 'liked song')}, so YouTube is not saving ` +
          'the unlikes right now. Try again later.');
      }
    } else {
      job.stuck = 0;
    }
    if (job.pass >= MAX_PASSES) {
      return finish('error',
        `Stopped after ${MAX_PASSES} passes with ${plural(state.found, 'song')} ` +
        'still being found. Press Start to keep going.');
    }

    job.lastFound = state.found;
    job.pass++;
    state.phase = 'reloading';
    return reloadForNextPass(job, SAVE_WAIT_MS,
      `Pass ${state.pass} done. Checking what YouTube saved.`);
  }

  function startJob() {
    saveJob({ pass: 1, lastFound: null, stuck: 0, cooldowns: 0 });
    runPass().catch(onCrash);
  }

  function onCrash(err) {
    finish('error', 'Stopped because of an unexpected error: ' + err.message);
    console.error(err);
  }

  // ---- Carry on after a reload ---------------------------------------------
  if (loadJob()) {
    if (isLikedMusicPage()) runPass().catch(onCrash);
    else clearJob();
  }

  // ---- Messages from the popup -------------------------------------------
  const BUSY = ['running', 'reloading', 'cooldown', 'stopping'];

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.cmd !== 'string') return;

    if (msg.cmd === 'start') {
      if (!BUSY.includes(state.phase) && isLikedMusicPage()) startJob();
    } else if (msg.cmd === 'stop') {
      if (BUSY.includes(state.phase) && state.phase !== 'stopping') {
        stopRequested = true;
        clearJob(); // make sure a pending reload can't carry on
        state.phase = 'stopping';
        setMessage('Stopping…');
      }
    }

    sendResponse({ ...state, onLikedPage: isLikedMusicPage() });
  });
})();
