# you_tube_unlike_like

Unlike every song in your YouTube Music **Liked music** list in one go.
YouTube Music has no "remove all" option for liked songs, so this presses the
thumbs-up on each song for you, one at a time.

It comes in two forms:

- **Chrome extension** (recommended), in the [`extension/`](extension) folder
- **Console script**, [`YT_UL-L`](YT_UL-L): the original version you paste into
  the browser console (F12). It doesn't have the fixes the extension has.

## Install the extension (developer mode)

1. Download or clone this repository.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `extension` folder.
5. Pin the extension from the puzzle-piece menu if you like.

## Use it

1. Open your Liked music list: <https://music.youtube.com/playlist?list=LM>.
   If that tab was already open before you installed the extension, reload it once.
2. Click the extension icon, then **Start**, then **Unlike all** to confirm.
3. Leave the tab open. You can close the popup; it keeps going. Press **Stop**
   at any time.
4. It works in passes. After each pass it reloads the page to see what YouTube
   actually saved, then goes again, until it says **All done: your Liked music
   list is empty**. You don't need to refresh or restart it yourself.

## How it works and how it stays safe

- It only runs on `music.youtube.com` and only when you press Start on the
  Liked music page. If you navigate away it stops.
- It presses each song's button **once** per pass, then waits for the page to
  show the song is no longer liked. It never clicks the same song twice in a
  pass, so a slow page can't cause songs to be liked again.
- YouTube updates the page right away but saves to its servers separately, and
  sometimes quietly drops some unlikes. That's why one run used to miss songs.
  So after each pass it waits a few seconds, reloads, and goes again. It stops
  when no liked songs are left, after two passes in a row that make no
  progress, or after 10 passes.
- It paces itself: a short pause between songs, a 5-second break every 25
  songs, and it slows down if YouTube stops responding.
- It aims specifically at the **thumbs-up** button. If YouTube ever changes its
  layout and the extension presses thumbs-down by mistake, it undoes that one
  and stops immediately.
- If YouTube stops confirming unlikes (usually rate limiting), it waits 90
  seconds, reloads and carries on. After 3 of those it stops and asks you to
  try again later.
- It scrolls to load more songs and waits up to 10 seconds for them, three
  times, before deciding the list is finished.

## Privacy

No data is collected, stored or sent anywhere. See [PRIVACY.md](PRIVACY.md).
