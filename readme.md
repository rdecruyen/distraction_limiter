# Site Limiter Chrome Extension

## Overview

Site Limiter helps you limit the time you spend on distracting websites. You choose how long you want to stay; when that time is up, all listed sites are blocked for a cooldown. Sites can also have a maximum number of timers per day. Focus mode blocks everything for a set time and cannot be cancelled.

## How it works

Every listed site has these settings (edit them on the options page):

| Setting | Meaning |
|---|---|
| Ask for a time (`limitOnTheGo`) | Yes: when you open the site without a running timer, an overlay asks how many minutes you want. No: you never choose a time; the site is open while a timer from another site runs (and also outside cooldown, until its daily maximum is used). |
| Max timers per day | How many timers may be started per day for this site. Empty = unlimited, `0` = always blocked. Sites without "ask for a time" use up one timer every time a timer is started on another site. |
| Exempt paths | Parts of the site that are never blocked (e.g. Facebook `/messages`). |

### Time limit and cooldown

1. Open a site that asks for a time and choose minutes (default buttons: 5, 12, 45, or a custom number).
2. The remaining time is shown in the top-right corner of **every tab** of that site.
3. When the time is up, **all** listed sites are blocked for the cooldown (default 10 minutes).
4. After the cooldown you are asked for a time again.

While a timer runs on one site, other sites that also ask for a time stay blocked.

### Focus mode

Enter minutes in the toolbar popup and confirm. All listed sites are blocked until the time has passed. It cannot be cancelled, ends running timers, and the settings page is locked while it is active.

### Blocked page

A blocked site is replaced by a page that tells you why it is blocked (focus mode, cooldown, no timers left today, always blocked) and for how many more minutes. The number is calculated when the page loads and does not count down.

## Installation

1. Clone this repository or download the source code.
2. Open Google Chrome and navigate to `chrome://extensions`.
3. Enable "Developer mode" in the top right corner.
4. Click "Load unpacked" and select the directory containing the extension files.

## Usage

- **Toolbar icon**: shows the status of every site (live countdown for running timers, blocked time, ...), the focus mode form, and a link to the settings.
- **Settings page** (toolbar popup -> Settings, or right-click the icon -> Options): cooldown length, timer buttons, and the site list (add, remove, change rules). Click Save to apply.

Domains are matched including subdomains: `youtube.com` also covers `www.youtube.com` and `m.youtube.com`. Pages that were open before adding a site need a reload.

Note: the extension can run on every web page (it needs that to support sites you add later), but it only acts on the sites in your list.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension definition |
| `config.js` | Default settings and helpers shared by background and options page |
| `background.js` | Decides what happens with a page; stores timers, cooldown, focus mode |
| `content.js` | Runs on pages: overlay to choose a time, remaining-time box |
| `popup.html/js` | Toolbar popup |
| `options.html/js` | Settings page |
| `blocked.html/js` | Page shown instead of a blocked site |
| `tests/` | Logic tests, run with `node tests/test_background.js` and `node tests/test_content.js` (needs Node.js) |
| `CODEBASE_NOTES.md` | Internal notes: design and open ideas |

## License

[MIT License](LICENSE)

## Support

If you encounter any issues or have questions, please file an issue on the GitHub repository.
