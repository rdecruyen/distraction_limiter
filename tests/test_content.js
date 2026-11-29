// Run with: node tests/test_content.js
const fs = require("fs");
const vm = require("vm");
const dir = process.argv[2] || require("path").join(__dirname, "..");

function makeEl(tag) {
  return { tag, style: {}, children: [], listeners: {}, textContent: "", value: "",
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(e, f) { this.listeners[e] = f; } };
}
function run(status) {
  const body = makeEl("body");
  const intervals = [];
  let sent = [];
  const ctx = {
    console,
    window: { location: { hostname: "www.youtube.com", pathname: "/watch" } },
    document: { body, createElement: makeEl, addEventListener() {} },
    setInterval: (f) => { intervals.push(f); return intervals.length; },
    clearInterval: () => { ctx.cleared = true; },
    parseInt,
    chrome: { runtime: { id: "x", lastError: null,
      sendMessage: (m, cb) => { sent.push(m.type); cb && cb(status); } } },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(dir + "/content.js", "utf8"), ctx);
  return { body, ctx, sent };
}
let fails = 0;
const expect = (l, a, e) => { const ok = JSON.stringify(a) === JSON.stringify(e); if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + l + (ok ? "" : ` got ${JSON.stringify(a)} want ${JSON.stringify(e)}`)); };

// THE TODO CASE: timer already running, overlay never created
let r = run({ state: "running", remainingMs: 125000, siteName: "YouTube", timerOptions: [5] });
expect("running: no crash, badge created", r.body.children.length, 1);
expect("running: badge text 2:05", r.body.children[0].textContent, "2:05");
expect("running: badge visible", r.body.children[0].style.display, "block");

r = run({ state: "needsTimer", siteName: "YouTube", timerOptions: [5, 12, 45] });
expect("needsTimer: overlay created, shown", [r.body.children.length, r.body.children[0].style.display], [1, "flex"]);
expect("needsTimer: 3 buttons", r.body.children[0].children[1].children.length, 3);

r = run({ state: "untracked" });
expect("untracked: stops polling", r.ctx.cleared, true);
expect("untracked: nothing added to page", r.body.children.length, 0);

r = run({ state: "blocked", reason: "focus", until: 1, siteName: "YouTube", timerOptions: [5] });
expect("blocked: nothing drawn (background redirects)", r.body.children.length, 0);

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
