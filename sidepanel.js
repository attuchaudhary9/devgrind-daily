let currentData = null;
let timer = null;
let activeProblemSlug = "";

const elements = {
  problemTitle: document.querySelector("#problemTitle"),
  timeDisplay: document.querySelector("#timeDisplay"),
  problemLink: document.querySelector("#problemLink"),
  toggleButton: document.querySelector("#toggleButton"),
  resetButton: document.querySelector("#resetButton"),
  settingsBtn: document.querySelector("#settingsBtn"),
  solveSheet: document.querySelector("#solveSheet"),
  noteStatus: document.querySelector("#noteStatus"),
  platformBadge: document.querySelector("#platformBadge"),
  googleDocsSyncBtn: document.querySelector("#googleDocsSyncBtn"),
  googleDocsSyncText: document.querySelector("#googleDocsSyncText")
};

document.addEventListener("DOMContentLoaded", init);
elements.toggleButton.addEventListener("click", toggleTimer);
elements.resetButton.addEventListener("click", resetTimer);
elements.settingsBtn.addEventListener("click", openOptions);
elements.solveSheet.addEventListener("input", scheduleSaveNote);
elements.googleDocsSyncBtn.addEventListener("click", openOptions);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "google-docs-sync-status") {
    updateDocsSyncUI(message.status);
  }
});

async function init() {
  currentData = await chrome.runtime.sendMessage({ type: "get-data" });
  render();
  startTicker();
}

function openOptions() {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open("options.html");
  }
}

async function toggleTimer() {
  if (!currentData) {
    return;
  }

  currentData = await chrome.runtime.sendMessage({
    type: currentData.state.isRunning ? "pause" : "start",
    mode: currentData.state.mode
  });
  render();
}

async function resetTimer() {
  if (!currentData) {
    return;
  }

  currentData = await chrome.runtime.sendMessage({
    type: "reset",
    mode: currentData.state.mode
  });
  render();
}

function startTicker() {
  clearInterval(timer);
  timer = setInterval(async () => {
    currentData = await chrome.runtime.sendMessage({ type: "get-data" });
    render(true);
  }, 1000);
}

function render(preserveNoteInput = false) {
  if (!currentData) {
    return;
  }

  const { state, settings } = currentData;
  applyTheme(settings.theme);
  const problem = state.activeProblem;
  const problemSlug = problem?.slug || "";
  const noteValue = getNoteValue(state.problemNotes?.[problemSlug], problem);

  // Render problem info
  elements.problemTitle.textContent = problem ? problem.title : "Ready to Focus";
  elements.problemLink.href = problem ? problem.url : "https://leetcode.com/problemset/";
  elements.problemLink.textContent = problem ? "Open problem link" : "Open LeetCode";
  elements.toggleButton.textContent = state.isRunning ? "Pause" : "Start";

  // Update platform badge style & content
  if (problem) {
    elements.platformBadge.textContent = problem.source || "DSA";
    elements.platformBadge.className = "badge"; // Reset classes
    elements.platformBadge.classList.add(problem.source === "LeetCode" ? "leetcode-badge" : "neetcode-badge");
  } else {
    elements.platformBadge.textContent = "General";
    elements.platformBadge.className = "badge general-badge";
  }

  // Render Google Docs Status initially
  if (settings.googleDocsSyncEnabled && state.googleDocsToken) {
    updateDocsSyncUI("synced");
  } else {
    updateDocsSyncUI("disconnected");
  }

  // Preserve editor content if typing
  if (!preserveNoteInput || activeProblemSlug !== problemSlug) {
    elements.solveSheet.value = noteValue;
    activeProblemSlug = problemSlug;
  } else if (document.activeElement !== elements.solveSheet && elements.solveSheet.value !== noteValue) {
    elements.solveSheet.value = noteValue;
  }

  renderTimer(state);
}

function updateDocsSyncUI(status) {
  const btn = elements.googleDocsSyncBtn;
  const txt = elements.googleDocsSyncText;
  if (!btn || !txt) return;

  btn.classList.remove("pulse-animation");
  
  if (status === "syncing") {
    txt.textContent = "Syncing...";
    btn.style.color = "var(--leetcode)";
    btn.style.borderColor = "rgba(245, 158, 11, 0.3)";
    btn.style.background = "var(--leetcode-glow)";
    btn.classList.add("pulse-animation");
  } else if (status === "synced") {
    txt.textContent = "Sync On";
    btn.style.color = "var(--primary)";
    btn.style.borderColor = "rgba(16, 185, 129, 0.3)";
    btn.style.background = "var(--primary-glow)";
  } else if (status === "error") {
    txt.textContent = "Sync Err";
    btn.style.color = "#ef4444";
    btn.style.borderColor = "rgba(239, 68, 68, 0.3)";
    btn.style.background = "rgba(239, 68, 68, 0.1)";
  } else {
    txt.textContent = "Sync Off";
    btn.style.color = "var(--muted)";
    btn.style.borderColor = "var(--line)";
    btn.style.background = "rgba(255, 255, 255, 0.01)";
  }
}

function renderTimer(state) {
  elements.timeDisplay.textContent = formatTime(calculateRemainingSeconds(state));
}

async function saveNote() {
  if (!currentData) {
    return;
  }

  const activeProblem = currentData.state.activeProblem;
  if (!activeProblem?.slug) {
    setNoteStatus("Open a problem first");
    return;
  }

  currentData = await chrome.runtime.sendMessage({
    type: "save-problem-note",
    problemSlug: activeProblem.slug,
    note: elements.solveSheet.value
  });
  setNoteStatus("Saved");
}

function scheduleSaveNote() {
  if (!currentData?.state?.activeProblem?.slug) {
    return;
  }

  setNoteStatus("Saving...");
  clearTimeout(scheduleSaveNote.timer);
  scheduleSaveNote.timer = setTimeout(() => {
    saveNote();
  }, 500);
}

function setNoteStatus(message) {
  elements.noteStatus.textContent = message;
  elements.noteStatus.className = "";
  
  if (message.toLowerCase().includes("saving")) {
    elements.noteStatus.className = "status-saving";
  } else if (message.toLowerCase().includes("saved")) {
    elements.noteStatus.className = "status-saved";
  } else {
    elements.noteStatus.className = "status-ready";
  }

  clearTimeout(setNoteStatus.timer);
  setNoteStatus.timer = setTimeout(() => {
    elements.noteStatus.textContent = "Autosaved";
    elements.noteStatus.className = "status-saved";
  }, 1500);
}

function getNoteValue(savedNote, problem) {
  if (typeof savedNote === "string" && savedNote.trim()) {
    return savedNote;
  }

  return buildTemplate(problem);
}

function buildTemplate(problem) {
  const title = problem?.title || "Active Problem";
  const source = problem?.source || "DSA";
  return [
    `// Problem: ${title} (${source})`,
    `// Link: ${problem?.url || ""}`,
    "",
    "// 1. Core Logic & Approach",
    "// ",
    "",
    "// 2. Complexity Analysis",
    "// - Time Complexity: O()",
    "// - Space Complexity: O()",
    "",
    "// 3. Dry Run & Notes",
    "// ",
    "",
  ].join("\n");
}

function calculateRemainingSeconds(state) {
  if (!state.endsAt) {
    return state.remainingSeconds;
  }
  return Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
}

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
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
