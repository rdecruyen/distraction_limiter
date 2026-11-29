// The background script sends us here with ?site=...&reason=...&until=<timestamp>
const params = new URLSearchParams(window.location.search);
const site = params.get("site") || "This site";
const reason = params.get("reason");
const until = Number(params.get("until"));

const REASONS = {
  focus: "Focus mode is active.",
  cooldown: "Cooldown: a timer is running on another site, or one just ended.",
  dailyLimit: "You have used all your timers for this site today. It opens again at midnight.",
  always: "This site is always blocked.",
};

document.getElementById("title").textContent = site + " is blocked";
document.getElementById("reason").textContent = REASONS[reason] || "";

// Shown once when the page loads; it does not count down.
if (until > 0) {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  document.getElementById("minutes").textContent =
    "Blocked for another " + minutes + (minutes === 1 ? " minute." : " minutes.");
}
