let currentData = null;
let timer = null;
let activeProblemSlug = "";
let isNotebookOpen = false;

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
  googleDocsSyncText: document.querySelector("#googleDocsSyncText"),
  patternSelect: document.querySelector("#patternSelect"),
  solvedBtn: document.querySelector("#solvedBtn"),
  stuckBtn: document.querySelector("#stuckBtn"),
  weekAttempted: document.querySelector("#weekAttempted"),
  weakPattern: document.querySelector("#weakPattern"),
  notebookBtn: document.querySelector("#notebookBtn"),
  notebookView: document.querySelector("#notebookView"),
  notebookSearch: document.querySelector("#notebookSearch"),
  notesList: document.querySelector("#notesList")
};

document.addEventListener("DOMContentLoaded", init);
elements.toggleButton.addEventListener("click", toggleTimer);
elements.resetButton.addEventListener("click", resetTimer);
elements.settingsBtn.addEventListener("click", openOptions);
elements.solveSheet.addEventListener("input", scheduleSaveNote);
elements.googleDocsSyncBtn.addEventListener("click", openOptions);
elements.solvedBtn.addEventListener("click", () => logOutcome("Solved"));
elements.stuckBtn.addEventListener("click", () => logOutcome("Stuck"));
elements.notebookBtn.addEventListener("click", toggleNotebookView);
elements.notebookSearch.addEventListener("input", filterNotebookNotes);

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

function toggleNotebookView() {
  isNotebookOpen = !isNotebookOpen;
  
  const editorToolbar = document.querySelector(".editor-toolbar");
  const solveSheet = document.querySelector("#solveSheet");
  
  if (isNotebookOpen) {
    editorToolbar.style.display = "none";
    solveSheet.style.display = "none";
    elements.notebookView.style.display = "flex";
    elements.notebookBtn.classList.add("running");
    renderNotebook();
  } else {
    editorToolbar.style.display = "flex";
    solveSheet.style.display = "flex";
    elements.notebookView.style.display = "none";
    elements.notebookBtn.classList.remove("running");
  }
}

function render(preserveNoteInput = false) {
  if (!currentData) {
    return;
  }

  const { state, settings } = currentData;
  applyTheme(settings.theme);

  // Render weekly stats footer
  renderWeeklyStats(state.dsaLogs || []);

  renderTimer(state);

  if (isNotebookOpen) {
    return;
  }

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
}

function renderWeeklyStats(logs) {
  const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const weeklyLogs = logs.filter(log => new Date(log.date).getTime() >= oneWeekAgo);

  // Count unique attempted slugs
  const uniqueSlugs = new Set(weeklyLogs.map(log => log.problemSlug));
  elements.weekAttempted.textContent = uniqueSlugs.size;

  // Find worst pattern (most Stuck outcomes)
  const stuckLogs = weeklyLogs.filter(log => log.outcome === "Stuck");
  const patternCounts = {};
  stuckLogs.forEach(log => {
    patternCounts[log.pattern] = (patternCounts[log.pattern] || 0) + 1;
  });

  let worstPattern = "None";
  let maxStuck = 0;
  for (const [pattern, count] of Object.entries(patternCounts)) {
    if (count > maxStuck) {
      maxStuck = count;
      worstPattern = pattern;
    }
  }

  if (worstPattern !== "None") {
    elements.weakPattern.textContent = `${worstPattern} (${maxStuck} stuck)`;
    elements.weakPattern.style.color = "var(--leetcode)";
  } else {
    elements.weakPattern.textContent = "None";
    elements.weakPattern.style.color = "var(--muted)";
  }
}

async function logOutcome(outcome) {
  if (!currentData) return;
  const activeProblem = currentData.state.activeProblem;
  if (!activeProblem || !activeProblem.slug) {
    alert("Please open a DSA problem first before logging an outcome!");
    return;
  }

  const pattern = elements.patternSelect.value;
  if (!pattern) {
    alert("Please select a pattern / topic first!");
    elements.patternSelect.focus();
    return;
  }

  // Calculate elapsed time in seconds
  const mode = currentData.state.mode;
  const settings = currentData.settings;
  let totalSeconds = settings.focusMinutes * 60;
  if (mode === "shortBreak") totalSeconds = settings.shortBreakMinutes * 60;
  if (mode === "longBreak") totalSeconds = settings.longBreakMinutes * 60;

  const remaining = calculateRemainingSeconds(currentData.state);
  const elapsed = Math.max(0, totalSeconds - remaining);

  const btn = outcome === "Solved" ? elements.solvedBtn : elements.stuckBtn;
  const originalText = outcome;

  try {
    btn.textContent = "Saving...";
    currentData = await chrome.runtime.sendMessage({
      type: "log-dsa-outcome",
      slug: activeProblem.slug,
      title: activeProblem.title,
      pattern,
      outcome,
      timeTaken: elapsed
    });
    
    btn.textContent = "Saved ✓";
    setTimeout(() => {
      btn.textContent = originalText;
    }, 1200);

    render();
  } catch (err) {
    console.error("Failed to log outcome:", err);
    btn.textContent = "Err ✗";
    setTimeout(() => {
      btn.textContent = originalText;
    }, 1200);
  }
}

function renderNotebook() {
  const { state } = currentData;
  const problemNotes = state.problemNotes || {};
  const recentProblems = state.recentProblems || [];
  const dsaLogs = state.dsaLogs || [];
  
  // 1. Resolve note metadata
  const metaMap = {};
  recentProblems.forEach(p => {
    metaMap[p.slug] = {
      title: p.title,
      source: p.source,
      url: p.url,
      date: p.detectedAt ? new Date(p.detectedAt) : new Date(0)
    };
  });
  
  dsaLogs.forEach(log => {
    const logDate = new Date(log.date);
    if (!metaMap[log.problemSlug] || logDate > metaMap[log.problemSlug].date) {
      metaMap[log.problemSlug] = {
        title: log.problemTitle,
        source: log.pattern,
        url: `https://leetcode.com/problems/${log.problemSlug}/`, // fallback
        date: logDate
      };
    }
  });
  
  const notesList = [];
  for (const [slug, noteText] of Object.entries(problemNotes)) {
    if (!noteText || !noteText.trim()) continue;
    
    const meta = metaMap[slug] || {
      title: slug,
      source: "DSA",
      url: `https://leetcode.com/problems/${slug}/`,
      date: new Date(0)
    };
    
    notesList.push({
      slug,
      noteText,
      title: meta.title,
      source: meta.source,
      url: meta.url,
      date: meta.date
    });
  }
  
  // Sort newest to oldest
  notesList.sort((a, b) => b.date - a.date);
  
  // Cache for filtering
  renderNotebook.cachedNotes = notesList;
  
  displayFilteredNotes(notesList);
}

function displayFilteredNotes(notes) {
  elements.notesList.replaceChildren();
  
  if (notes.length === 0) {
    const emptyDiv = document.createElement("div");
    emptyDiv.style.textAlign = "center";
    emptyDiv.style.padding = "40px 20px";
    emptyDiv.style.color = "var(--muted)";
    emptyDiv.style.fontSize = "12px";
    emptyDiv.textContent = "No notes found.";
    elements.notesList.append(emptyDiv);
    return;
  }
  
  notes.forEach(note => {
    const card = document.createElement("div");
    card.className = "note-card";
    
    // Format Date
    let dateStr = "Last saved: Long ago";
    if (note.date.getTime() > 0) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const day = note.date.getDate();
      const month = months[note.date.getMonth()];
      const year = note.date.getFullYear();
      dateStr = `Saved on ${month} ${day}, ${year}`;
    }
    
    // Note Preview Snippet (Strip comments and limit length)
    const cleanSnippet = note.noteText
      .replace(/\/\/.*/g, "") // remove single-line comments
      .replace(/\/\*[\s\S]*?\*\//g, "") // remove multi-line comments
      .replace(/\s+/g, " ") // collapse whitespaces
      .trim()
      .substring(0, 95);
    
    const snippetText = cleanSnippet ? `${cleanSnippet}...` : "View note contents...";
    
    const headerRow = document.createElement("div");
    headerRow.className = "note-card-header";
    
    const titleSpan = document.createElement("span");
    titleSpan.className = "note-card-title";
    titleSpan.textContent = note.title;
    
    const badgeSpan = document.createElement("span");
    badgeSpan.className = "note-card-badge";
    badgeSpan.textContent = note.source;
    if (note.source === "LeetCode") {
      badgeSpan.classList.add("leetcode-badge");
    } else if (note.source === "NeetCode") {
      badgeSpan.classList.add("neetcode-badge");
    } else {
      badgeSpan.classList.add("general-badge");
    }
    
    headerRow.append(titleSpan, badgeSpan);
    
    const dateDiv = document.createElement("div");
    dateDiv.className = "note-card-date";
    dateDiv.textContent = dateStr;
    
    const snippetDiv = document.createElement("div");
    snippetDiv.className = "note-card-snippet";
    snippetDiv.textContent = snippetText;
    
    card.append(headerRow, dateDiv, snippetDiv);
    
    // Click listener to load note and switch view
    card.addEventListener("click", async () => {
      const problem = {
        slug: note.slug,
        title: note.title,
        source: note.source === "LeetCode" || note.source === "NeetCode" ? note.source : "LeetCode",
        url: note.url
      };
      
      currentData = await chrome.runtime.sendMessage({
        type: "set-active-problem",
        problem
      });
      
      // Turn off notebook view
      toggleNotebookView();
    });
    
    elements.notesList.append(card);
  });
}

function filterNotebookNotes() {
  const query = elements.notebookSearch.value.trim().toLowerCase();
  const cached = renderNotebook.cachedNotes || [];
  
  if (!query) {
    displayFilteredNotes(cached);
    return;
  }
  
  const filtered = cached.filter(note => {
    return (
      note.title.toLowerCase().includes(query) ||
      note.slug.toLowerCase().includes(query) ||
      note.source.toLowerCase().includes(query) ||
      note.noteText.toLowerCase().includes(query)
    );
  });
  
  displayFilteredNotes(filtered);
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
  const remaining = calculateRemainingSeconds(state);
  elements.timeDisplay.textContent = formatTime(remaining);

  // Timer low text alert classes
  elements.timeDisplay.classList.remove("time-low", "time-critical");
  if (remaining < 60) {
    elements.timeDisplay.classList.add("time-critical");
  } else if (remaining < 300) {
    elements.timeDisplay.classList.add("time-low");
  }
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

// Auto close side panel when navigating away from DSA websites
chrome.tabs.onActivated.addListener(activeInfo => {
  checkAutoClose(activeInfo.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  checkAutoClose(tabId);
});

async function checkAutoClose(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || !tab.active) return;
    
    const url = tab.url || "";
    const isLeetCode = /^https:\/\/(www\.)?leetcode\.com\/problems\//.test(url);
    const isNeetCode = /^https:\/\/(www\.)?neetcode\.io\/problems\//.test(url);
    const isExtension = url.startsWith(chrome.runtime.getURL(""));
    
    if (!isLeetCode && !isNeetCode && !isExtension) {
      window.close();
    }
  } catch (error) {
    console.error("Auto close check failed:", error);
  }
}
