// Run with: node tests/test_background.js
// Loads the real config.js + background.js with a fake chrome API and fake clock.
const fs = require("fs");
const vm = require("vm");
const dir = process.argv[2] || require("path").join(__dirname, "..");

let now = new Date("2026-11-29T10:00:00").getTime();
const store = {};
const updatedTabs = [];
let listener;

const chrome = {
  storage: { local: {
    get: async (key) => (typeof key === "string" ? { [key]: store[key] } : {}),
    set: async (obj) => { Object.assign(store, JSON.parse(JSON.stringify(obj))); }, // JSON round trip like real storage
    remove: async () => {},
  } },
  runtime: {
    onMessage: { addListener: (fn) => { listener = fn; } },
    getURL: (p) => "chrome-extension://id/" + p,
  },
  tabs: { update: (id, o) => updatedTabs.push(o.url) },
};
class FakeDate extends Date {
  constructor(...a) { super(...(a.length ? a : [now])); }
  static now() { return now; }
}
const ctx = { chrome, console, Date: FakeDate, URLSearchParams, importScripts: (f) => vm.runInContext(fs.readFileSync(dir + "/" + f, "utf8"), ctx) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(dir + "/background.js", "utf8"), ctx);

function send(msg, tab = true) {
  return new Promise((res) => {
    const r = listener(msg, tab ? { tab: { id: 1 } } : {}, res);
    if (r === false) res("no-listener");
  });
}
const check = (host, path = "/") => send({ type: "checkPage", hostname: host, path });
const min = (n) => { now += n * 60000; };

let fails = 0;
function expect(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log((ok ? "PASS " : "FAIL ") + label + (ok ? "" : `\n   got ${JSON.stringify(actual)}\n   want ${JSON.stringify(expected)}`));
}

(async () => {
  expect("unknown site untracked", (await check("example.com")).state, "untracked");
  expect("youtube needs timer", (await check("www.youtube.com")).state, "needsTimer");
  expect("subdomain m.youtube.com matched", (await check("m.youtube.com")).state, "needsTimer");
  expect("notyoutube.com NOT matched", (await check("notyoutube.com")).state, "untracked");
  expect("demorgen free", (await check("www.demorgen.be")).state, "free");
  const li = await check("lichess.org");
  expect("lichess always blocked", [li.state, li.reason], ["blocked", "always"]);
  expect("blocked tab redirected", updatedTabs.at(-1).includes("blocked.html?site=Lichess&reason=always"), true);
  expect("facebook /messages exempt", (await check("www.facebook.com", "/messages/t/1")).state, "exempt");
  expect("facebook /messagesfoo not exempt", (await check("www.facebook.com", "/messagesfoo")).state, "needsTimer");

  expect("set timer 10 min on youtube", (await send({ type: "setTimer", hostname: "www.youtube.com", path: "/", duration: 10 })).status, "timerSet");
  const run = await check("www.youtube.com");
  expect("youtube running 10 min", [run.state, run.remainingMs], ["running", 600000]);
  expect("same state seen by second tab", (await check("www.youtube.com")).state, "running");
  expect("demorgen running during session", (await check("www.demorgen.be")).state, "running");
  expect("lichess still blocked during session", (await check("lichess.org")).reason, "always");
  const fb = await check("www.facebook.com");
  expect("facebook blocked (cooldown) during youtube session", [fb.state, fb.reason], ["blocked", "cooldown"]);
  expect("setTimer refused while running", (await send({ type: "setTimer", hostname: "www.youtube.com", path: "/", duration: 5 })).status, "refused");

  min(10);
  const cd = await check("www.youtube.com");
  expect("youtube cooldown after session", [cd.state, cd.reason, cd.until - now], ["blocked", "cooldown", 600000]);
  expect("demorgen also in cooldown", (await check("www.demorgen.be")).reason, "cooldown");
  expect("setTimer refused in cooldown", (await send({ type: "setTimer", hostname: "www.youtube.com", path: "/", duration: 5 })).status, "refused");
  min(10);
  expect("youtube asks again after cooldown", (await check("www.youtube.com")).state, "needsTimer");
  expect("demorgen free again", (await check("www.demorgen.be")).state, "free");

  // youtube is unlimited (null survives storage)
  for (let i = 0; i < 6; i++) { await send({ type: "setTimer", hostname: "www.youtube.com", path: "/", duration: 1 }); min(12); }
  expect("youtube unlimited after 7 timers", (await check("www.youtube.com")).state, "needsTimer");
  // 1 + 6 = 7 timers; demorgen max 4 -> used up
  const dm = await check("www.demorgen.be");
  expect("demorgen daily limit reached after 4 timers", [dm.state, dm.reason], ["blocked", "dailyLimit"]);

  // facebook max 2
  await send({ type: "setTimer", hostname: "www.facebook.com", path: "/", duration: 1 }); min(12);
  await send({ type: "setTimer", hostname: "www.facebook.com", path: "/", duration: 1 }); min(12);
  const f3 = await check("www.facebook.com");
  expect("facebook blocked after 2 timers", [f3.state, f3.reason], ["blocked", "dailyLimit"]);
  expect("blocked url has minutes-until param", /until=\d+/.test(updatedTabs.at(-1)), true);

  // next day reset
  now = new Date("2026-11-30T09:00:00").getTime();
  expect("facebook usable next day", (await check("www.facebook.com")).state, "needsTimer");
  expect("demorgen free next day", (await check("www.demorgen.be")).state, "free");

  // focus
  expect("focus rejects bad minutes", (await send({ type: "activateFocusMode", minutes: 0 })).status, "refused");
  await send({ type: "setTimer", hostname: "www.youtube.com", path: "/", duration: 30 });
  expect("focus activates", (await send({ type: "activateFocusMode", minutes: 60 })).status, "focusModeActivated");
  const fo = await check("www.youtube.com");
  expect("focus blocks running timer", [fo.state, fo.reason], ["blocked", "focus"]);
  expect("focus blocks lichess with focus reason", (await check("lichess.org")).reason, "focus");
  expect("exempt path still open in focus (old behaviour)", (await check("www.facebook.com", "/messages")).state, "exempt");
  const ov = await send({ type: "getOverview" });
  expect("overview lists 4 sites + focusUntil", [ov.sites.length, ov.focusUntil > ov.now], [4, true]);
  min(61);
  expect("focus ends", (await check("www.youtube.com")).state === "blocked" && (await check("www.youtube.com")).reason === "focus", false);

  expect("unknown message type ignored", await send({ type: "nope" }), "no-listener");
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
