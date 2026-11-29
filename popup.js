// Toolbar popup: shows the status of every site and the focus mode form.

function formatTime(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes + ":" + String(seconds).padStart(2, "0");
}

function describe(status, now) {
  if (status.state === "running") return "timer running, " + formatTime(status.remainingMs) + " left";
  if (status.state === "needsTimer") return "no timer running";
  if (status.state === "free" || status.state === "exempt") return "open";
  if (status.state === "blocked") {
    if (status.reason === "always") return "always blocked";
    const minutes = Math.ceil((status.until - now) / 60000);
    if (status.reason === "dailyLimit") return "no timers left today";
    if (status.reason === "focus") return "blocked by focus mode, " + minutes + " min";
    return "blocked, " + minutes + " min";
  }
  return "";
}

function showOverview() {
  chrome.runtime.sendMessage({ type: "getOverview" }, (overview) => {
    if (chrome.runtime.lastError || !overview) return;

    const siteList = document.getElementById("site-list");
    siteList.textContent = "";
    for (const status of overview.sites) {
      const line = document.createElement("p");
      line.textContent = status.siteName + ": " + describe(status, overview.now);
      siteList.appendChild(line);
    }

    // While focus mode is active, replace the form by a message.
    const focusActive = overview.focusUntil > overview.now;
    document.getElementById("focus-form").hidden = focusActive;
    const focusMessage = document.getElementById("focus-active");
    focusMessage.hidden = !focusActive;
    if (focusActive) {
      const end = new Date(overview.focusUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      focusMessage.textContent = "Focus mode is active until " + end + ".";
    }
  });
}

function activateFocusMode() {
  const minutes = parseInt(document.getElementById("focus-minutes").value);
  if (isNaN(minutes) || minutes <= 0) {
    alert("Please enter a valid number of minutes.");
    return;
  }
  chrome.runtime.sendMessage({ type: "activateFocusMode", minutes: minutes }, (response) => {
    if (response && response.status === "focusModeActivated") {
      window.close();
    } else {
      alert("Failed to activate focus mode. Please try again.");
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  showOverview();
  setInterval(showOverview, 1000); // keeps the countdowns live

  document.getElementById("activate-focus").addEventListener("click", activateFocusMode);
  document.getElementById("focus-minutes").addEventListener("keypress", (event) => {
    if (event.key === "Enter") activateFocusMode();
  });
  document.getElementById("open-options").addEventListener("click", (event) => {
    event.preventDefault();
    chrome.runtime.openOptionsPage();
  });
});
