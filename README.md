# YouTube Deslop

Browser extension that hides AI-generated videos and Shorts on YouTube and tells you why each one was hidden.
One code base, two builds: Chromium and Firefox. The Firefox build is also set up for Android, but has not been tried on a phone yet.

![The same search with and without the extension](screenshots/before-after.png)

*Default settings, signed out. Ads were left out of both pictures; the extension does not block ads.*

| Why each video was hidden | On an AI video you opened |
|---|---|
| <img src="screenshots/popup.png" width="300" alt="Popup listing recently hidden videos with a reason and an Allow button"> | <img src="screenshots/watch-page.png" width="480" alt="Bar under the player saying YouTube labels the video Made with AI, with Block channel and Always show channel buttons"> |

## How a video gets hidden

Checked in this order; the first match wins.

1. **Always shown channels** (yours): never hidden.
2. **Blocked channels** (yours): the "Block, AI" button on every thumbnail.
3. **AiSList blocklist**: about 90,000 channels, by handle and by permanent channel ID. Refreshed daily.
   The smaller, less certain warnlist is off by default.
4. **Title words**: a few AI hashtags by default. Edit them in settings.
5. **YouTube's own "Made with AI" label**: looked up per video, then remembered (180 days if AI, 3 days if not).

Shorts can be removed entirely (default), filtered like other videos, or left alone.
With "Remove all", opening a Shorts link plays it in the normal player.

Filtered: Home, Search, the sidebar, end-of-video suggestions: anywhere YouTube picks the videos.
Not filtered: Subscriptions, channel pages, playlists and history. Nothing is hidden there, Shorts included,
though a Short you open still plays in the normal player.

It cannot catch AI videos that nobody has listed and YouTube has not labelled.
It cannot change the YouTube phone or TV apps.

## Build

    python3 build.py             # dist/chromium, dist/firefox and a zip of each (needs Pillow)
    node --test tests/

## Install

**Chromium**: open `chrome://extensions`, turn on Developer mode, choose "Load unpacked", pick `dist/chromium`.
Leave Developer mode on, or Chromium turns the extension off. After a rebuild, press the reload arrow there and reload any open YouTube tabs.

**Firefox, to try it**: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on",
pick `dist/firefox/manifest.json`. Firefox removes it when it closes.

**Firefox, to keep it**: normal Firefox only keeps add-ons signed by Mozilla. Signing is free and can stay unlisted (not in the store):

1. Sign in at <https://addons.mozilla.org/developers/>, choose Submit a New Add-on, then "On your own".
2. Upload `dist/youtube-deslop-firefox-<version>.zip`.
3. Download the signed `.xpi` and open it in Firefox.

Each new version needs a higher `version` in `src/manifest.json` and signing again.

**Moving rules between browsers**: Settings, Export rules, then Import rules in the other one.

## Privacy

Rules, history and settings stay in the browser. The only requests are to GitHub (the list) and to YouTube.
Label lookups are sent signed out, so they do not touch your account or watch history.
YouTube still sees your IP address and which videos are checked.

To avoid repeat lookups, the browser remembers videos that appeared in your feed (3 days, or 180 if AI) and the last 300 hidden.
Settings, "Clear all saved videos" removes both.

The extension asks for no site access beyond running on youtube.com, its own pages can connect only to GitHub,
and its buttons on YouTube ignore clicks made by scripts.

## When something breaks

- **Popup says label checks are paused**: YouTube refused requests (403/429). They resume by themselves after 1 to 30 minutes;
  list and rule matching keep working. Speed limits are `PARALLEL` and `GAP_MS` in `src/content.js`.
- **AI videos show up everywhere again**: YouTube probably renamed its page elements. Update `CARDS` in `src/content.js`.
- **Only label matches stopped**: check `FIELDS` in `src/content.js` and `isAiLabel` in `src/core.js`.
  "Auto-dubbed" sits in the same label box and must not count as AI.

## Credits

Channel lists: [AiSList](https://aisloplist.com), CC BY-NC 4.0 (no commercial use). Downloaded at run time, not included here.

## Licence

[MIT](LICENSE) for the code. The channel lists have their own licence (above), and the videos shown in the screenshots belong to their creators.
Not affiliated with YouTube or Google.
