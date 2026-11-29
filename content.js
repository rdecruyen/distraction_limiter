// Runs on every web page. Every second it asks the background script what to do:
//  - needs a timer -> show the overlay where you choose minutes
//  - timer running -> show the remaining time in the top right corner
//  - blocked       -> the background script redirects this tab (nothing to do here)
// Because every tab asks separately, all tabs of a site show the same countdown.

const hostname = window.location.hostname;
let overlay = null;      // created the first time it is needed
let overlayMessage = null;
let badge = null;        // the remaining-time box
let pollId = null;

function refreshPage() {
  // After the extension is reloaded, old pages lose their connection: stop quietly.
  if (!chrome.runtime || !chrome.runtime.id) {
    clearInterval(pollId);
    return;
  }

  chrome.runtime.sendMessage(
    { type: "checkPage", hostname: hostname, path: window.location.pathname },
    (status) => {
      if (chrome.runtime.lastError || !status) return; // try again next second

      if (status.state === "untracked") {
        clearInterval(pollId); // not a limited site, no need to ask again
        return;
      }

      if (status.state === "needsTimer") {
        showOverlay(status);
      } else {
        hideOverlay();
      }

      if (status.state === "running") {
        showBadge(status.remainingMs);
      } else {
        hideBadge();
      }
    }
  );
}

function formatTime(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes + ":" + String(seconds).padStart(2, "0");
}

// ---------- remaining-time box ----------

function showBadge(remainingMs) {
  if (!badge) {
    badge = document.createElement("div");
    badge.style.cssText =
      "position: fixed; top: 10px; right: 10px; z-index: 2147483647;" +
      "background: rgba(0,0,0,0.7); color: white; padding: 5px 10px;" +
      "border-radius: 5px; font-family: Arial, sans-serif;";
    document.body.appendChild(badge);
  }
  badge.textContent = formatTime(remainingMs);
  badge.style.display = "block";
}

function hideBadge() {
  if (badge) badge.style.display = "none";
}

// ---------- overlay to choose a time ----------

function createOverlay(status) {
  overlay = document.createElement("div");
  overlay.style.cssText =
    "position: fixed; top: 0; left: 0; width: 100%; height: 100%;" +
    "background: rgba(255,255,255,0.97); z-index: 2147483647; display: flex;" +
    "flex-direction: column; justify-content: center; align-items: center;" +
    "font-family: Arial, sans-serif; color: black;";

  const title = document.createElement("h2");
  title.textContent = "How long do you want to use " + status.siteName + "?";
  overlay.appendChild(title);

  const buttons = document.createElement("div");
  buttons.style.cssText = "display: flex; flex-wrap: wrap; justify-content: center;";
  for (const minutes of status.timerOptions) {
    // The wrapper is the clickable area: its padding extends the hitbox
    // beyond the drawn button. Its margin is a dead zone between hitboxes.
    const hitbox = document.createElement("div");
    hitbox.style.cssText = "padding: 18px; margin: 8px 16px; cursor: pointer;";
    const button = document.createElement("button");
    button.textContent = minutes + " min";
    button.style.cssText =
      "padding: 10px 20px; font-size: 13px; cursor: pointer; pointer-events: none;";
    hitbox.appendChild(button);
    hitbox.addEventListener("click", () => setTimer(minutes));
    buttons.appendChild(hitbox);
  }
  overlay.appendChild(buttons);

  const custom = document.createElement("div");
  custom.style.margin = "20px";
  const input = document.createElement("input");
  input.type = "number";
  input.min = "1";
  input.placeholder = "Custom minutes";
  const customButton = document.createElement("button");
  customButton.textContent = "Set custom timer";

  function useCustomTime() {
    const minutes = parseInt(input.value);
    if (minutes > 0) {
      setTimer(minutes);
    } else {
      overlayMessage.textContent = "Please enter a valid number of minutes.";
    }
  }
  customButton.addEventListener("click", useCustomTime);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") useCustomTime();
  });
  custom.appendChild(input);
  custom.appendChild(customButton);
  overlay.appendChild(custom);

  overlayMessage = document.createElement("p");
  overlay.appendChild(overlayMessage);

  document.body.appendChild(overlay);
}

function showOverlay(status) {
  if (!overlay) createOverlay(status);
  overlay.style.display = "flex";
}

function hideOverlay() {
  if (overlay) overlay.style.display = "none";
}

function setTimer(minutes) {
  chrome.runtime.sendMessage(
    { type: "setTimer", hostname: hostname, path: window.location.pathname, duration: minutes },
    (response) => {
      if (response && response.status === "timerSet") {
        refreshPage();
      } else {
        overlayMessage.textContent = "Could not set the timer. Reload the page and try again.";
      }
    }
  );
}

refreshPage();
pollId = setInterval(refreshPage, 1000);
// Browsers slow down timers in background tabs; update right when the tab is shown.
document.addEventListener("visibilitychange", refreshPage);
