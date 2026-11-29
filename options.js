// Options page: edit the site list and general settings.
// (config.js is loaded before this file and provides DEFAULT_CONFIG, loadConfig, normalizeDomain.)

const rowsElement = document.getElementById("site-rows");
const statusElement = document.getElementById("status");

// Adds one table row, filled with the values of a site.
function addRow(site) {
  const row = document.createElement("tr");
  row.innerHTML = `
    <td><input class="domain" placeholder="youtube.com"></td>
    <td><input class="name"></td>
    <td style="text-align: center;"><input class="ask" type="checkbox"></td>
    <td><input class="max" type="number" min="0" style="width: 5em;"></td>
    <td><input class="exempt"></td>
    <td><button class="remove">Remove</button></td>
  `;
  row.querySelector(".domain").value = site.domain;
  row.querySelector(".name").value = site.name;
  row.querySelector(".ask").checked = site.limitOnTheGo;
  row.querySelector(".max").value = site.maxTimersPerDay === null ? "" : site.maxTimersPerDay;
  row.querySelector(".exempt").value = site.exemptPaths.join(", ");
  row.querySelector(".remove").addEventListener("click", () => row.remove());
  rowsElement.appendChild(row);
}

// Splits "a, b, c" into ["a", "b", "c"] and drops empty parts.
function splitList(text) {
  return text.split(",").map((part) => part.trim()).filter((part) => part !== "");
}

// Reads the form. Returns the new config, or null (after showing an error) if something is invalid.
function readForm() {
  const cooldownMinutes = parseInt(document.getElementById("cooldown").value);
  if (isNaN(cooldownMinutes) || cooldownMinutes < 0) {
    return showError("Cooldown must be 0 or more minutes.");
  }

  const timerOptions = splitList(document.getElementById("timer-options").value).map(Number);
  if (timerOptions.length === 0 || timerOptions.some((n) => !Number.isInteger(n) || n <= 0)) {
    return showError("Timer buttons must be whole numbers above 0, e.g. 5, 12, 45.");
  }

  const sites = [];
  for (const row of rowsElement.children) {
    const domain = normalizeDomain(row.querySelector(".domain").value);
    if (domain === "") {
      return showError("Every row needs a domain (or remove the row).");
    }
    const maxText = row.querySelector(".max").value.trim();
    sites.push({
      domain: domain,
      name: row.querySelector(".name").value.trim() || domain,
      limitOnTheGo: row.querySelector(".ask").checked,
      maxTimersPerDay: maxText === "" ? null : parseInt(maxText),
      exemptPaths: splitList(row.querySelector(".exempt").value).map((p) => (p.startsWith("/") ? p : "/" + p)),
    });
  }
  return { cooldownMinutes, timerOptions, sites };
}

function showError(text) {
  statusElement.textContent = text;
  statusElement.style.color = "red";
  return null;
}

async function save() {
  const config = readForm();
  if (!config) return;
  await chrome.storage.local.set({ config });
  statusElement.textContent = "Saved. Reload open pages to apply it to newly added sites.";
  statusElement.style.color = "green";
}

async function init() {
  const config = await loadConfig();
  document.getElementById("cooldown").value = config.cooldownMinutes;
  document.getElementById("timer-options").value = config.timerOptions.join(", ");
  config.sites.forEach(addRow);

  document.getElementById("add-site").addEventListener("click", () => {
    addRow({ domain: "", name: "", limitOnTheGo: true, maxTimersPerDay: null, exemptPaths: [] });
  });
  document.getElementById("save").addEventListener("click", save);

  // Focus mode is a commitment: lock the form while it is active.
  chrome.runtime.sendMessage({ type: "getOverview" }, (overview) => {
    if (overview && overview.focusUntil > overview.now) {
      document.getElementById("form").disabled = true; // disables every input and button inside
      document.getElementById("locked-message").hidden = false;
    }
  });
}

init();
