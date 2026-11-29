// Shared by background.js (via importScripts) and options.html (via <script>).
// Holds the default settings and small helper functions for the site list.

// Used until you save your own settings on the options page.
// maxTimersPerDay: how many timers may be started per day for this site.
//                  0 = always blocked, null = unlimited.
// For sites with limitOnTheGo = false you never choose a time yourself; they are
// open while a timer started on another site is running, and every such timer
// counts towards their daily maximum.
const DEFAULT_CONFIG = {
  cooldownMinutes: 10,
  timerOptions: [5, 12, 45],
  sites: [
    { domain: "youtube.com",  name: "YouTube",   limitOnTheGo: true,  maxTimersPerDay: null, exemptPaths: [] },
    { domain: "facebook.com", name: "Facebook",  limitOnTheGo: true,  maxTimersPerDay: 2,    exemptPaths: ["/messages", "/photos"] },
    { domain: "demorgen.be",  name: "De Morgen", limitOnTheGo: false, maxTimersPerDay: 4,    exemptPaths: [] },
    { domain: "lichess.org",  name: "Lichess",   limitOnTheGo: false, maxTimersPerDay: 0,    exemptPaths: [] },
  ],
};

// Settings saved on the options page, or the defaults.
async function loadConfig() {
  const result = await chrome.storage.local.get("config");
  return result.config || DEFAULT_CONFIG;
}

// "https://www.YouTube.com/watch" -> "youtube.com"
function normalizeDomain(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "") // remove http://
    .replace(/^www\./, "")       // remove www.
    .split("/")[0];              // remove everything after the domain
}

// Finds the site config that matches a hostname, including subdomains
// ("m.youtube.com" matches "youtube.com"). Returns undefined if none matches.
function findSite(sites, hostname) {
  return sites.find((site) => hostname === site.domain || hostname.endsWith("." + site.domain));
}
