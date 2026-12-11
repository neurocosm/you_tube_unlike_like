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
3. Watch the count go up. You can close the popup; it keeps going as long as
   the tab stays open. Press **Stop** at any time.
4. When it says it's finished, reload the page. If any songs are left, run it again.

## How it works and how it stays safe

- It only runs on `music.youtube.com` and only when you press Start on the
  Liked music page. If you navigate away it stops.
- It presses each song's button **once** per run, then waits for YouTube to
  confirm the song is no longer liked. It never clicks the same song twice, so
  a slow page can't cause songs to be liked again.
- It aims specifically at the **thumbs-up** button. If YouTube ever changes its
  layout and the extension presses thumbs-down by mistake, it undoes that one
  and stops immediately.
- If YouTube stops confirming unlikes (usually rate limiting), it stops after 5
  in a row and tells you to wait a few minutes.
- It scrolls to load more songs and waits up to 10 seconds for them, three
  times, before deciding the list is finished.

## Privacy

No data is collected, stored or sent anywhere. See [PRIVACY.md](PRIVACY.md).
