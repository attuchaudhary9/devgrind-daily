const form = document.querySelector("#settingsForm");
const statusMessage = document.querySelector("#statusMessage");
const linkEditor = document.querySelector("#linkEditor");
const linkTemplate = document.querySelector("#linkTemplate");
const addLinkButton = document.querySelector("#addLinkButton");
const connectDocsBtn = document.querySelector("#connectDocsBtn");
const docsConnectionStatus = document.querySelector("#docsConnectionStatus");

const fields = {
  focusMinutes: document.querySelector("#focusMinutes"),
  shortBreakMinutes: document.querySelector("#shortBreakMinutes"),
  longBreakMinutes: document.querySelector("#longBreakMinutes"),
  sessionsBeforeLongBreak: document.querySelector("#sessionsBeforeLongBreak"),
  dailyTargetSessions: document.querySelector("#dailyTargetSessions"),
  autoStartOnProblemPages: document.querySelector("#autoStartOnProblemPages"),
  blockedSites: document.querySelector("#blockedSites"),
  googleClientId: document.querySelector("#googleClientId"),
  googleWebAppUrl: document.querySelector("#googleWebAppUrl"),
  theme: document.querySelector("#theme")
};

let googleSyncEnabled = false;

document.addEventListener("DOMContentLoaded", init);
form.addEventListener("submit", saveSettings);
addLinkButton.addEventListener("click", () => addLinkRow({ title: "", url: "" }));
connectDocsBtn.addEventListener("click", toggleDocsConnection);
fields.theme.addEventListener("change", () => applyTheme(fields.theme.value));

async function init() {
  const { settings, state } = await chrome.runtime.sendMessage({ type: "get-data" });

  fields.focusMinutes.value = settings.focusMinutes;
  fields.shortBreakMinutes.value = settings.shortBreakMinutes;
  fields.longBreakMinutes.value = settings.longBreakMinutes;
  fields.sessionsBeforeLongBreak.value = settings.sessionsBeforeLongBreak;
  fields.dailyTargetSessions.value = settings.dailyTargetSessions;
  fields.autoStartOnProblemPages.checked = settings.autoStartOnProblemPages !== false;
  fields.blockedSites.value = settings.blockedSites.join("\n");
  fields.googleClientId.value = settings.googleClientId || "";
  fields.googleWebAppUrl.value = settings.googleWebAppUrl || "";
  fields.theme.value = settings.theme || "system";

  applyTheme(settings.theme);

  googleSyncEnabled = settings.googleDocsSyncEnabled && !!state.googleDocsToken;
  updateDocsStatusUI();

  linkEditor.replaceChildren();
  settings.dsaLinks.forEach(addLinkRow);
}

function updateDocsStatusUI() {
  if (googleSyncEnabled) {
    docsConnectionStatus.textContent = "Connected";
    docsConnectionStatus.style.color = "var(--primary)";
    connectDocsBtn.textContent = "Disconnect Google Docs";
    connectDocsBtn.classList.add("running");
  } else {
    docsConnectionStatus.textContent = "Disconnected";
    docsConnectionStatus.style.color = "var(--muted)";
    connectDocsBtn.textContent = "Connect Google Docs";
    connectDocsBtn.classList.remove("running");
  }
}

async function toggleDocsConnection() {
  if (googleSyncEnabled) {
    // Disconnect
    const res = await chrome.runtime.sendMessage({ type: "google-docs-disconnect" });
    if (res.ok) {
      googleSyncEnabled = false;
      updateDocsStatusUI();
    }
  } else {
    // Connect
    const clientId = fields.googleClientId.value.trim();
    if (!clientId) {
      alert("Please enter a Google OAuth Client ID first.");
      fields.googleClientId.focus();
      return;
    }

    docsConnectionStatus.textContent = "Connecting...";
    docsConnectionStatus.style.color = "var(--leetcode)";

    const res = await chrome.runtime.sendMessage({
      type: "google-docs-connect",
      clientId
    });

    if (res.ok) {
      googleSyncEnabled = true;
      updateDocsStatusUI();
    } else {
      googleSyncEnabled = false;
      updateDocsStatusUI();
      alert(`Connection failed: ${res.error || "Unknown error"}`);
    }
  }
}

async function saveSettings(event) {
  event.preventDefault();
  const settings = {
    focusMinutes: fields.focusMinutes.value,
    shortBreakMinutes: fields.shortBreakMinutes.value,
    longBreakMinutes: fields.longBreakMinutes.value,
    sessionsBeforeLongBreak: fields.sessionsBeforeLongBreak.value,
    dailyTargetSessions: fields.dailyTargetSessions.value,
    autoStartOnProblemPages: fields.autoStartOnProblemPages.checked,
    blockedSites: fields.blockedSites.value.split(/\s+/),
    googleClientId: fields.googleClientId.value.trim(),
    googleWebAppUrl: fields.googleWebAppUrl.value.trim(),
    theme: fields.theme.value,
    dsaLinks: getLinks()
  };

  applyTheme(settings.theme);

  await chrome.runtime.sendMessage({ type: "save-settings", settings });
  statusMessage.textContent = "Saved";
  setTimeout(() => {
    statusMessage.textContent = "";
  }, 1800);
}

function addLinkRow(link) {
  const row = linkTemplate.content.firstElementChild.cloneNode(true);
  const titleInput = row.querySelector(".link-title");
  const urlInput = row.querySelector(".link-url");
  const removeButton = row.querySelector(".remove-btn");

  titleInput.value = link.title;
  urlInput.value = link.url;
  removeButton.addEventListener("click", () => row.remove());
  linkEditor.append(row);
}

function getLinks() {
  return [...linkEditor.querySelectorAll(".link-row")].map(row => ({
    title: row.querySelector(".link-title").value,
    url: row.querySelector(".link-url").value
  }));
}

function applyTheme(theme) {
  document.body.classList.remove("theme-light", "theme-dark");
  let activeTheme = theme;
  if (theme === "system") {
    activeTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  if (activeTheme === "light") {
    document.body.classList.add("theme-light");
  } else {
    document.body.classList.add("theme-dark");
  }
}
