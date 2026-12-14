const LIKED_URL = 'https://music.youtube.com/playlist?list=LM';
const $ = (id) => document.getElementById(id);

const BUSY = ['running', 'reloading', 'cooldown', 'stopping'];
let tabId = null;
let lastStatus = null;  // last answer from the page
let lastSeenAt = 0;

// Ask the content script in the active tab for its status (or send a command).
// Resolves to null if the tab has no content script (not YouTube Music, or
// the tab was opened before the extension was installed).
async function send(cmd) {
  if (tabId === null) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, { cmd });
  } catch {
    return null;
  }
}

function render(status) {
  const onPage = !!(status && status.onLikedPage);
  $('wrong-page').hidden = onPage;
  $('controls').hidden = !onPage;
  // Content script missing entirely: the tab may need a reload.
  $('reload-hint').hidden = status !== null;
  if (!onPage) return;

  const running = BUSY.includes(status.phase);
  $('pass').textContent = status.pass || '–';
  $('unliked').textContent = status.unliked;
  $('failed').textContent = status.failed;
  $('message').textContent = status.message || 'Ready.';
  $('message').classList.toggle('error', status.phase === 'error');
  $('message').classList.toggle('done', status.phase === 'done');
  $('start').hidden = running;
  $('start').textContent = status.phase === 'idle' ? 'Start' : 'Run again';
  $('stop').hidden = !running;
  $('stop').disabled = status.phase === 'stopping';
  if (running) $('confirm').hidden = true;
  $('main').hidden = !$('confirm').hidden;
}

async function refresh() {
  let status = await send('status');
  if (status) {
    lastStatus = status;
    lastSeenAt = Date.now();
  } else if (lastStatus && BUSY.includes(lastStatus.phase) &&
             Date.now() - lastSeenAt < 30000) {
    // The page is reloading between passes and can't answer yet.
    status = { ...lastStatus, message: 'Reloading the page…' };
  }
  render(status);
}

$('start').addEventListener('click', () => {
  $('confirm').hidden = false;
  $('main').hidden = true;
});
$('confirm-no').addEventListener('click', () => {
  $('confirm').hidden = true;
  $('main').hidden = false;
});
$('confirm-yes').addEventListener('click', async () => {
  $('confirm').hidden = true;
  render(await send('start'));
});
$('stop').addEventListener('click', async () => {
  render(await send('stop'));
});
$('open-liked').addEventListener('click', async () => {
  const status = await send('status');
  if (status) {
    // It's a YouTube Music tab, just on another page: go to Liked music there.
    await chrome.tabs.update(tabId, { url: LIKED_URL });
  } else {
    await chrome.tabs.create({ url: LIKED_URL });
  }
  window.close();
});

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab ? tab.id : null;
  await refresh();
  setInterval(refresh, 500);
})();
