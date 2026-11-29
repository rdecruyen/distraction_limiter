# Codebase notes (internal, for Claude)

> **UPDATE (v3.0): sections 1-5 below describe the OLD code (v2.5) and are partly obsolete.**
> Owner decisions: `visitMax` = number of timers that may be started per day for a site (0 = always blocked);
> cooldown is global; focus mode is an uncancellable commitment; "visit counting" (5 min active-tab heuristic) was removed;
> no visit counts shown in the UI.
> Done in v3.0: TODO crash fixed (content.js rewritten, every tab shows the countdown); background rewritten without
> in-memory state/setInterval (state loaded from storage per request; also fixes the Infinity-in-storage, stale-config,
> subdomain and service-worker problems); blocked page shows reason + minutes left (static); options page + `config.js`;
> content script on all http(s) pages (needed for user-editable site list), exits early on untracked sites.
> Config field renamed `visitMax` -> `maxTimersPerDay` (`null` = unlimited).
> Still open: nothing was run in a browser yet (no node available for syntax checks); toolbar badge, "+" ideas in section 5C.
> Interpretation to confirm: a timer started on another site counts towards the daily max of every no-limitOnTheGo site (e.g. De Morgen).

Chrome MV3 extension "Site Limiter" (manifest v2.5). Vanilla JS, no build step, no tests, no dependencies.
Owner knows Python, not JS -> keep code simple, commented, avoid clever patterns. UX matters, visual polish does not (plain HTML is fine).

## 1. File map

| File | Role | Lines |
|---|---|---|
| `manifest.json` | Permissions, content-script matches, popup, service worker. Site list is duplicated here (host_permissions + matches). | 35 |
| `background.js` | Service worker. Owns ALL state (`siteTimers`, `globalBlockUntil`, `lastResetDate`), the site config (`BLOCKED_SITES`), tab polling and redirecting. | 199 |
| `content.js` | Injected in every page of listed sites. Polls background each second, shows timer-choice overlay and a remaining-time badge, redirects to blocked page. | 139 |
| `popup.js` / `popup.html` | Toolbar popup: per-site remaining time + visit count, "blocked for N min" line, focus mode form. | 77 / 16 |
| `blocked.html` | Static "Site Access Blocked" page. Ignores the `?site=` query param it receives. No JS. | 30 |
| `readme.md` | User-facing docs. | |

## 2. Data model

`BLOCKED_SITES[]` (static config in background.js): `domain` (exact hostname, e.g. `www.youtube.com`), `name`, `limitOnTheGo`, `visitMax`, `exemptPaths[]`.

`siteTimers[domain]` (persisted in `chrome.storage.local`): `allowedTime` (ms timestamp when the current session ends), `limitOnTheGo`, `visitCount`, `lastVisitTime`, `visitMax`.

Globals: `globalBlockUntil` (ms timestamp), `lastResetDate` (date string for the daily reset).

## 3. How it behaves today (the "rules")

Two kinds of sites:
- **limitOnTheGo = true** (YouTube, Facebook): on each visit while no session is running, an overlay asks "how many minutes?" (5 / 12 / 45 / custom).
- **limitOnTheGo = false** (De Morgen, Lichess): never asks for a time; freely accessible unless blocked by cooldown/focus or by the daily visit limit.

Session + cooldown (global, shared by ALL sites):
1. Picking N minutes on a limitOnTheGo site sets `allowedTime = now+N` for that site AND for every non-limitOnTheGo site.
2. `globalBlockUntil = max(globalBlockUntil, allowedTime + 10 min)`.
3. A site is blocked when `now > allowedTime && now < globalBlockUntil` (i.e. the cooldown window after the session). Before any session ever, `globalBlockUntil = 0`, so nothing is blocked.
4. After cooldown ends, nothing is blocked and limitOnTheGo sites ask for a time again.

Focus mode (popup): `globalBlockUntil = max(.., focusEnd)` and every `allowedTime = now`, so everything is blocked until focus ends. It cannot be cancelled or shortened.

Visit counting (background `checkTabs`, runs every 1 s + on tab/window events): for each site, take the first ACTIVE tab on it. If the path is not exempt and >5 min passed since the last active tick on that site, `visitCount++`. If `visitCount > visitMax` -> tab is redirected to `blocked.html`. `lastVisitTime` is refreshed every tick.

Exempt paths (Facebook `/messages`, `/photos`): skip all blocking AND the popup AND visit counting (matched with `startsWith`).

Daily reset: when the date string changes, `visitCount`, `lastVisitTime` and `visitMax` reset. Checked on service worker start and hourly via `setInterval`.

Redirects happen in two places: `content.js` (when `checkTime` says `block`) and `background.js` (`checkTabs`, which also handles the visit limit). They use different `?site=` values (hostname vs. name), and neither is displayed.

## 4. Issues found (verified by reading the code)

### Bugs (real, user-visible)
1. **Remaining-time badge / popup TODO cause.** `content.js:109`: when a timer is already running and the overlay was never injected (e.g. you reopen YouTube during a session), `document.getElementById('site-limiter-popup')` is `null` -> `TypeError`, which aborts the callback *before* the remaining-time element is created. This is the "TODO: remaining time element is not shown when yt is closed, then opened again" in background.js:39. Same crash can happen on the `pathAllowed` branch order. Fix: null-check.
2. **`Infinity` does not survive `chrome.storage`.** YouTube has `visitMax: Infinity`; JSON storage turns it into `null`. After the service worker restarts and reloads from storage, `visitCount > null` behaves like `> 0`, so YouTube gets blocked after the first counted visit. (Should be confirmed in the browser; fix is trivial: store `null`/`-1` for "unlimited" or never store config in `siteTimers`.)
3. **Off-by-one on visit limit.** Count is incremented on the tick *after* the `>` check, so the (max+1)th visit is shown for ~1 s before being blocked, and the popup shows `visits: max+1`. Decide semantics: "max visits allowed per day" and block the visit that would exceed it, immediately.
4. **Stored config overrides code config.** On load `siteTimers = stored || fresh`. Newly added sites are missing from stored data (then `setTimer` throws, `checkTime` returns nothing -> site silently unblocked) and a changed `limitOnTheGo` is ignored forever. Only `visitMax` is re-applied on daily reset.
5. **Subdomains slip through.** Manifest matches `*.youtube.com` (so `m.youtube.com`, `music.youtube.com`), but state is keyed by exact `www.youtube.com`; `checkTime` for any other hostname returns no response -> not limited. Visiting `youtube.com` (no www) also bypasses in content.js. Background `checkTabs` partly covers it (query pattern matches subdomains) but then looks up by `site.domain`, so behaviour is inconsistent.
6. **Service worker lifetime.** MV3 workers are killed after ~30 s idle; `setInterval` (1 s tab check, hourly reset) dies with them. It only works today because open content scripts ping every second and keep it awake. In-memory state is reloaded asynchronously, so a message arriving right at wake-up sees empty/default state (race). The date-change reset can be missed for hours.
7. **Messaging.** `onMessage` always `return true` and `checkTime` for an unknown site `return true`s without ever responding. `setTimer` "blocked" response is ignored by content.js (user clicks and nothing happens).
8. **Overlay is easy to dodge / annoying:** video keeps playing behind it (audio!), background tabs never get paused, popup `innerHTML` for the site name uses unescaped hostname (harmless today).
9. `checkTabs` only handles `tabs[0]` per site, so a second window with an active YouTube tab is skipped.
10. Date reset is only at the next date-string check; the cooldown/focus values are not reset (probably intended).

### Code quality / smells
- Config duplicated in 3 places (`BLOCKED_SITES`, `host_permissions`, `content_scripts.matches`) and manually kept in sync.
- `content.js` `checkTimeAndUpdateUsage`: dead code (`duration`, a `storage.get` that does nothing, `startTime`), name does not match what it does, `console.log` every second on every page.
- Remaining time element is created for sites with no timer too (shows `0:00`), styled via 8 lines of JS instead of one `cssText`.
- Inline-styled HTML string in `content.js`; fine for now but ids/inline style repeated.
- Inner loop variable `site` shadows the outer `site` in the `setTimer` handler. Unreachable "should never be reached" else-branch.
- `getFullDomain` only used for log messages. `extractSiteName` in popup.js re-derives a name via regex although `name` exists in config.
- Mixed responsibilities in `background.js`: config, state, reset, messaging, tab policing.
- `activeTab` permission unused; `tabs` permission only needed for `tab.url`/`tabs.update` (host permissions already grant URL access on listed sites, so `tabs` could probably be dropped).
- Exempt-path match uses `startsWith("/messages")` (also matches `/messagesfoo`).
- No error UI anywhere; `alert()` for validation.
- Version in manifest bumped manually.

## 5. Proposed changes

### A. Small refactors / fixes (low risk, do first)
1. Null-check the overlay in `content.js` (fixes the TODO). Rename `checkTimeAndUpdateUsage` -> `refreshPage`, delete dead code and noisy logs.
2. Make "unlimited visits" a value that survives storage (`null` = unlimited) and write one helper `isOverVisitLimit(site)`.
3. Fix the off-by-one (decide semantics together with owner, see questions).
4. On startup, **merge** stored state with `BLOCKED_SITES`: config fields always come from code, only runtime fields (`allowedTime`, `visitCount`, `lastVisitTime`) come from storage. Fixes new-sites and changed-config problems.
5. Use `site.name` everywhere (popup, blocked page) instead of regex extraction.
6. Always call `sendResponse` (return `{}` for unknown sites); only `return true` where the response is async.
7. Pull magic numbers into named constants at the top (cooldown, visit interval, overlay buttons).
8. Remove `activeTab` (and probably `tabs`) permission; bump version.
9. Match exempt paths on a segment boundary.
10. Use `textContent` instead of `innerHTML` in popup.

### B. Structural changes (medium)
1. **Replace `setInterval` with `chrome.alarms` + event-driven checks** and load state with an `await`ed `ready` promise before handling any message. Run the daily-reset check at the top of every message/alarm handler. (Alarms minimum is 30 s, so keep the per-second logic in content scripts and use alarms only for reset/expiry badge updates.)
2. **Move policing logic to one pure function** `getSiteStatus(site, path, now)` returning `{state: "free" | "needsTimer" | "running" | "cooldown" | "focus" | "visitLimit", remainingMs, unblockAt}`. Both content script and background call it; redirect logic exists once. This is the biggest readability win for someone coming from Python.
3. **Make the model explicit**: store one global `phase` (`free | session | cooldown | focus`, plus `phaseEnd`) instead of deriving it from `allowedTime` + `globalBlockUntil` per site. The "set allowedTime on non-limitOnTheGo sites too" trick disappears.
4. **Subdomain handling**: match by registrable domain (`hostname === d || hostname.endsWith("." + d)`), store config as `youtube.com`, drop the `www.` convention.
5. **Content script stops polling**: ask once on load, then listen to `chrome.storage.onChanged` and tick the display locally with one `setInterval` that does no messaging. Less load, no worker-keepalive dependence.
6. **Single source for the site list**: put it in `sites.js` (loaded via `importScripts` in the worker) and generate/keep the manifest in sync with a tiny comment checklist (manifest cannot import JS). Better: see C1.
7. Pause `<video>`/`<audio>` elements while the overlay or blocked state is up, and make the overlay full-screen so the page behind is not usable.

### C. UX upgrades (the part the owner cares about)
1. **Blocked page that explains itself:** which site, *why* (cooldown / focus mode / daily visit limit used up), a live countdown to when access returns, and the original URL stored so a "back to the page" link works once free. Use `location.replace` so Back does not loop.
2. **Toolbar badge** (`chrome.action.setBadgeText`) showing remaining minutes of the current session/cooldown/focus; colour by phase. Cheap and very useful.
3. **Warning before the session ends** (banner at 1 min left, optional `chrome.notifications`), plus a "+5 min" is *not* offered by design (cooldown is the point) — but ask owner.
4. **Popup improvements:** live ticking countdown, show `visits 2/4` (not just 2), "Focus mode active until HH:MM" state, quick-pick buttons (25/45/90) next to the custom field, hide the start form while focus is running. Replace `alert()` with an inline message.
5. **Overlay improvements:** show the site's visits used/left today, remember last chosen duration, Esc/"leave site" button (navigates to `about:blank`/previous page) so choosing is not forced.
6. **Options page** for the site list (add/remove site, limitOnTheGo, visitMax, exempt paths, default timer buttons, cooldown length). This removes the need to edit JS and the 3-way duplication. Needs `optional_host_permissions` + `chrome.scripting.registerContentScripts` (or content script on `<all_urls>` that exits early, simpler but broader permission). Recommended: dynamic registration.
8. **Focus mode:** allow ending early only after a deliberate friction step (e.g. type a sentence / wait 60 s), or leave unstoppable (owner decides). Optionally a whitelist exempt in focus (e.g. Facebook messages).
9. Per-day usage stats (minutes per site, visits) in the popup, stored by date for the last ~14 days. Needs actual time tracking (currently none: the code only knows session length, not time really spent).

### D. Hardening (optional)
- Change protection: right now the owner can just edit storage / disable the extension. Cheap friction: options page requires typing a phrase to change limits during an active cooldown.
- Handle incognito (`"incognito": "split"` vs. not allowed) deliberately.
- Add a minimal test: extract the pure `getSiteStatus` into a file that can be run with `node` for a handful of table-driven cases (the owner can read these like pytest parametrize).

## 6. Suggested order of work
1. A1-A9 (one commit, no behaviour change except the bug fixes).
2. B2 + B3 (status function + explicit phases) together with B1 (alarms/ready promise) - this is the core refactor.
3. C1, C2, C4 (blocked page, badge, popup).
4. B4/B5, then C6 (options page) if the owner wants to stop editing code.

## 7. Questions for the owner (before the larger changes)
- Visit limit semantics: is `visitMax: 2` "you may visit twice per day" (3rd is blocked immediately)? Is `visitMax: 0` "never"?
- Should the 10-minute cooldown after a session stay global (all sites blocked, including De Morgen), as now?
- Should focus mode be cancellable?
- Is a "visit" really "5+ minutes since last active tick", or something else (e.g. new tab / page load)?
