// Background script (service worker). It keeps no variables between calls:
// every request loads the settings and state from storage, decides, and saves.
// (Chrome shuts this script down when idle, so variables would be lost.)

importScripts("config.js");

// State saved in chrome.storage.local under the key "state":
// {
//   sites: { "youtube.com": { allowedTime, timersUsed }, ... },
//   globalBlockUntil: timestamp until which sites are blocked (the cooldown),
//   focusUntil:       timestamp until which focus mode lasts,
//   lastResetDate:    date string, used to reset timersUsed every day
// }
// allowedTime = timestamp when the running timer of that site ends.
// All timestamps are in milliseconds (like Date.now()).

// Remove data from older versions of this extension.
chrome.storage.local.remove(["siteTimers", "lastResetDate", "globalBlockUntil"]);

async function loadState() {
  const result = await chrome.storage.local.get("state");
  const today = new Date().toDateString();
  const state = result.state || { sites: {}, globalBlockUntil: 0, focusUntil: 0, lastResetDate: today };

  // New day: everyone gets their timers back.
  if (state.lastResetDate !== today) {
    for (const domain in state.sites) {
      state.sites[domain].timersUsed = 0;
    }
    state.lastResetDate = today;
    await saveState(state);
  }
  return state;
}

function saveState(state) {
  return chrome.storage.local.set({ state });
}

// The state of one site; a site that was never used has no entry yet.
function siteState(state, domain) {
  return state.sites[domain] || { allowedTime: 0, timersUsed: 0 };
}

function hasUsedAllTimers(site, st) {
  return site.maxTimersPerDay !== null && st.timersUsed >= site.maxTimersPerDay;
}

function isPathExempt(site, path) {
  return site.exemptPaths.some((p) => path === p || path.startsWith(p + "/"));
}

function nextMidnight() {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime();
}

// Decides what should happen with a page. Returns an object with a "state":
//   "untracked"   - site is not in the list
//   "exempt"      - path is exempt, nothing happens
//   "free"        - site is open (no timer needed)
//   "needsTimer"  - the user has to choose a time
//   "running"     - a timer is running, remainingMs says how long
//   "blocked"     - blocked; reason is "focus", "always", "dailyLimit" or "cooldown",
//                   until is the timestamp when the block ends (null if never)
function getStatus(config, state, hostname, path, now) {
  const site = findSite(config.sites, hostname);
  if (!site) return { state: "untracked" };

  const base = { siteName: site.name, timerOptions: config.timerOptions };
  const st = siteState(state, site.domain);

  if (isPathExempt(site, path)) return { ...base, state: "exempt" };

  if (now < state.focusUntil) {
    return { ...base, state: "blocked", reason: "focus", until: state.focusUntil };
  }
  if (now < st.allowedTime) {
    return { ...base, state: "running", remainingMs: st.allowedTime - now };
  }
  if (site.maxTimersPerDay === 0) {
    return { ...base, state: "blocked", reason: "always", until: null };
  }
  if (hasUsedAllTimers(site, st)) {
    return { ...base, state: "blocked", reason: "dailyLimit", until: nextMidnight() };
  }
  if (now < state.globalBlockUntil) {
    return { ...base, state: "blocked", reason: "cooldown", until: state.globalBlockUntil };
  }
  return { ...base, state: site.limitOnTheGo ? "needsTimer" : "free" };
}

function blockedPageUrl(status) {
  const params = new URLSearchParams({
    site: status.siteName,
    reason: status.reason,
    until: status.until || "",
  });
  return chrome.runtime.getURL("blocked.html") + "?" + params;
}

// A page asks what to do. If it must be blocked, we send the tab to blocked.html.
async function handleCheckPage(message, sender) {
  const config = await loadConfig();
  const state = await loadState();
  const status = getStatus(config, state, message.hostname, message.path, Date.now());

  if (status.state === "blocked" && sender.tab) {
    chrome.tabs.update(sender.tab.id, { url: blockedPageUrl(status) });
  }
  return status;
}

// The user chose a time in the overlay.
async function handleSetTimer(message) {
  const config = await loadConfig();
  const state = await loadState();
  const now = Date.now();

  // Only allowed if the site is really waiting for a timer.
  const status = getStatus(config, state, message.hostname, message.path, now);
  const minutes = Number(message.duration);
  if (status.state !== "needsTimer" || !(minutes > 0)) {
    return { status: "refused" };
  }

  const startedSite = findSite(config.sites, message.hostname);
  const end = now + minutes * 60000;

  // The timer runs for the chosen site and for all sites without "limitOnTheGo",
  // unless those have used up their timers for today.
  for (const site of config.sites) {
    const st = siteState(state, site.domain);
    const isStartedSite = site.domain === startedSite.domain;
    if (isStartedSite || (!site.limitOnTheGo && !hasUsedAllTimers(site, st))) {
      st.allowedTime = end;
      st.timersUsed++;
      state.sites[site.domain] = st;
    }
  }

  // When the timer ends, every site stays blocked for the cooldown period.
  const cooldownEnd = end + config.cooldownMinutes * 60000;
  state.globalBlockUntil = Math.max(state.globalBlockUntil, cooldownEnd);

  await saveState(state);
  return { status: "timerSet" };
}

// Focus mode: everything is blocked until the end time. Cannot be cancelled.
async function handleActivateFocusMode(message) {
  const minutes = Number(message.minutes);
  if (!(minutes > 0)) return { status: "refused" };

  const state = await loadState();
  const now = Date.now();
  state.focusUntil = Math.max(state.focusUntil, now + minutes * 60000);
  for (const domain in state.sites) {
    state.sites[domain].allowedTime = 0; // stops running timers
  }
  await saveState(state);
  return { status: "focusModeActivated" };
}

// For the toolbar popup and the options page: status of every site.
async function handleGetOverview() {
  const config = await loadConfig();
  const state = await loadState();
  const now = Date.now();
  const sites = config.sites.map((site) => getStatus(config, state, site.domain, "/", now));
  return { now, focusUntil: state.focusUntil, sites };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  let work;
  if (message.type === "checkPage") work = handleCheckPage(message, sender);
  else if (message.type === "setTimer") work = handleSetTimer(message);
  else if (message.type === "activateFocusMode") work = handleActivateFocusMode(message);
  else if (message.type === "getOverview") work = handleGetOverview();
  else return false;

  work.then(sendResponse).catch((error) => {
    console.error("Site Limiter error:", error);
    sendResponse(undefined);
  });
  return true; // the answer is sent later (asynchronously)
});
