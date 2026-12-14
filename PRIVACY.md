# Privacy Policy: YouTube Music Liked Songs Cleaner

_Last updated: December 14, 2026_

This extension removes the like from songs in your YouTube Music "Liked music"
list, because YouTube Music has no built-in way to clear that list.

## What data it collects

**None.** The extension does not collect, store, send, sell or share any data.

- It makes **no network requests** of its own. The only traffic is what YouTube
  Music itself sends when the extension presses the thumbs-up button on a song,
  exactly as if you had clicked it.
- It has **no servers, analytics, tracking or advertising**.
- It **saves almost nothing**. While a job is running it keeps one small note
  (which pass it is on and how many liked songs the last pass found) in the
  tab's session storage on music.youtube.com, so it can carry on after it
  reloads the page between passes. The note holds no song names or account
  details, never leaves your browser, is deleted when the job ends or you press
  Stop, and is cleared by the browser when you close the tab. No cookies,
  history or other storage are used.
- It never reads your account details, passwords or anything outside the
  Liked music list.

## Permissions

The extension asks for as little access as possible:

| Access | Why |
| --- | --- |
| Runs on `https://music.youtube.com/*` only | To find the songs on your Liked music page and press their thumbs-up button. It does nothing until you press **Start** in the popup. |
| Reloads the Liked music tab | Between passes, to see which unlikes YouTube actually saved. Only while a job you started is running. |

It requests no other permissions: not your browsing history, other websites,
tabs, downloads or storage.

## Changes

If this policy changes, the new version will be published in this repository
with an updated date.

## Contact

Questions can be raised as an issue on this project's GitHub repository.
