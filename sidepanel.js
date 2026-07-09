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
  solveSheetEditor: document.querySelector("#solveSheetEditor"),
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
elements.googleDocsSyncBtn.addEventListener("click", openOptions);
elements.solvedBtn.addEventListener("click", () => logOutcome("Solved"));
elements.stuckBtn.addEventListener("click", () => logOutcome("Stuck"));
elements.notebookBtn.addEventListener("click", toggleNotebookView);
elements.notebookSearch.addEventListener("input", filterNotebookNotes);
elements.patternSelect.addEventListener("change", async () => {
  const pattern = elements.patternSelect.value;
  await chrome.runtime.sendMessage({
    type: "save-selected-pattern",
    pattern
  });
});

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
  
  if (isNotebookOpen) {
    editorToolbar.style.display = "none";
    elements.solveSheetEditor.style.display = "none";
    elements.notebookView.style.display = "flex";
    elements.notebookBtn.classList.add("running");
    renderNotebook();
  } else {
    editorToolbar.style.display = "flex";
    elements.solveSheetEditor.style.display = "block";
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

  // Restore active selected pattern
  elements.patternSelect.value = state.selectedPattern || "";

  // Render Solved/Stuck active status for current problem
  elements.solvedBtn.textContent = "Solved";
  elements.solvedBtn.classList.remove("active");
  elements.stuckBtn.textContent = "Stuck";
  elements.stuckBtn.classList.remove("active");

  if (problem && problemSlug) {
    const logs = state.dsaLogs || [];
    const problemLogs = logs.filter(log => log.problemSlug === problemSlug);
    if (problemLogs.length > 0) {
      problemLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
      const latestLog = problemLogs[0];
      if (latestLog.outcome === "Solved") {
        elements.solvedBtn.textContent = "Solved ✓";
        elements.solvedBtn.classList.add("active");
      } else if (latestLog.outcome === "Stuck") {
        elements.stuckBtn.textContent = "Stuck ✗";
        elements.stuckBtn.classList.add("active");
      }
    }
  }

  // Render Google Docs Status initially
  if (settings.googleDocsSyncEnabled && state.googleDocsToken) {
    updateDocsSyncUI("synced");
  } else {
    updateDocsSyncUI("disconnected");
  }

  if (isNotebookOpen) {
    return;
  }

  // Preserve editor content if typing
  if (!preserveNoteInput || activeProblemSlug !== problemSlug) {
    renderBlockEditor(noteValue);
    activeProblemSlug = problemSlug;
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
      render();
    }, 1000);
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

function saveAllNotes() {
  if (!currentData?.state?.activeProblem?.slug) {
    return;
  }

  setNoteStatus("Saving...");
  clearTimeout(saveAllNotes.timer);
  saveAllNotes.timer = setTimeout(async () => {
    const serialized = serializeBlocks();
    
    currentData = await chrome.runtime.sendMessage({
      type: "save-problem-note",
      problemSlug: currentData.state.activeProblem.slug,
      note: serialized
    });
    setNoteStatus("Saved");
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

function parseNoteToBlocks(noteText) {
  if (!noteText) {
    return [{ type: "text", content: "" }];
  }

  const blocks = [];
  const regex = /```(\w*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(noteText)) !== null) {
    const textBefore = noteText.substring(lastIndex, match.index);
    if (textBefore.trim() || lastIndex === 0 || textBefore.length > 0) {
      blocks.push({ type: "text", content: textBefore });
    }

    blocks.push({
      type: "code",
      lang: match[1] || "js",
      content: match[2]
    });

    lastIndex = regex.lastIndex;
  }

  const textAfter = noteText.substring(lastIndex);
  if (textAfter.trim() || textAfter.length > 0 || blocks.length === 0) {
    blocks.push({ type: "text", content: textAfter });
  }

  return blocks;
}

function serializeBlocks() {
  const blockEls = Array.from(elements.solveSheetEditor.children);
  const serialized = blockEls.map(el => {
    if (el.classList.contains("block-code")) {
      const lang = el.querySelector(".code-lang-select")?.value || "js";
      const textarea = el.querySelector(".code-textarea");
      const codeText = textarea ? textarea.value : "";
      return `\n\`\`\`${lang}\n${codeText}\n\`\`\`\n`;
    } else if (el.classList.contains("block-text")) {
      const textarea = el.querySelector(".text-textarea");
      const textVal = textarea ? textarea.value : "";
      return textVal;
    }
    return "";
  }).join("");
  
  return serialized;
}

function renderBlockEditor(noteText) {
  elements.solveSheetEditor.replaceChildren();
  
  const blocks = parseNoteToBlocks(noteText);
  blocks.forEach((block, index) => {
    let blockEl;
    if (block.type === "code") {
      blockEl = renderCodeBlock(block, index);
    } else {
      blockEl = renderTextBlock(block, index);
    }
    elements.solveSheetEditor.append(blockEl);
  });
}

function renderTextBlock(block, index) {
  const blockDiv = document.createElement("div");
  blockDiv.className = "block-text";
  blockDiv.dataset.index = index;

  const textarea = document.createElement("textarea");
  textarea.className = "text-textarea";
  textarea.value = block.content;
  textarea.placeholder = "Type your notes here...";
  textarea.rows = 1;

  const preview = document.createElement("div");
  preview.className = "text-preview";
  
  if (block.content.trim()) {
    preview.innerHTML = formatInlineCode(block.content);
    textarea.style.display = "none";
    preview.style.display = "block";
  } else {
    textarea.style.display = "block";
    preview.style.display = "none";
  }

  textarea.addEventListener("input", () => {
    autoResizeTextarea(textarea);
    checkCodeBlockTrigger(textarea, blockDiv);
    saveAllNotes();
  });

  textarea.addEventListener("blur", () => {
    setTimeout(() => {
      if (document.activeElement !== textarea && textarea.value.trim()) {
        preview.innerHTML = formatInlineCode(textarea.value);
        textarea.style.display = "none";
        preview.style.display = "block";
      }
    }, 100);
  });

  preview.addEventListener("click", () => {
    textarea.style.display = "block";
    preview.style.display = "none";
    textarea.focus();
    autoResizeTextarea(textarea);
  });

  blockDiv.append(textarea, preview);
  
  setTimeout(() => autoResizeTextarea(textarea), 0);
  return blockDiv;
}

function renderCodeBlock(block, index) {
  const blockDiv = document.createElement("div");
  blockDiv.className = "block-code";
  blockDiv.dataset.index = index;

  const header = document.createElement("div");
  header.className = "code-header";

  const select = document.createElement("select");
  select.className = "code-lang-select";
  const languages = [
    { value: "js", label: "JavaScript" },
    { value: "ts", label: "TypeScript" },
    { value: "python", label: "Python" },
    { value: "cpp", label: "C++" },
    { value: "java", label: "Java" },
    { value: "go", label: "Go" },
    { value: "rust", label: "Rust" },
    { value: "sql", label: "SQL" }
  ];
  languages.forEach(lang => {
    const opt = document.createElement("option");
    opt.value = lang.value;
    opt.textContent = lang.label;
    if (block.lang === lang.value) opt.selected = true;
    select.append(opt);
  });
  
  select.addEventListener("change", () => {
    saveAllNotes();
    updatePreview();
  });

  const btnDelete = document.createElement("button");
  btnDelete.className = "btn-delete-block";
  btnDelete.title = "Delete code block";
  btnDelete.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
  
  btnDelete.addEventListener("click", () => {
    const parent = blockDiv.parentElement;
    blockDiv.remove();
    if (parent && parent.children.length === 0) {
      parent.append(renderTextBlock({ type: "text", content: "" }, 0));
    }
    saveAllNotes();
  });

  header.append(select, btnDelete);

  const wrapper = document.createElement("div");
  wrapper.className = "code-editor-wrapper";

  const textarea = document.createElement("textarea");
  textarea.className = "code-textarea";
  textarea.value = block.content;
  textarea.placeholder = "// Paste or type your code here...";
  textarea.rows = 1;
  textarea.wrap = "off"; // Disable wrapping to enable horizontal scrolling

  const preview = document.createElement("pre");
  preview.className = "code-preview";
  const codeNode = document.createElement("code");
  preview.append(codeNode);

  function updatePreview() {
    let val = textarea.value;
    // Append a space if empty or ends with newline to make sure height is calculated correctly
    if (val.endsWith("\n") || val === "") {
      val += " ";
    }
    codeNode.innerHTML = highlightSyntax(val);
  }

  // Update immediately
  updatePreview();

  textarea.addEventListener("input", () => {
    updatePreview();
    autoResizeTextarea(textarea);
    saveAllNotes();
  });

  // Sync horizontal scrolling between transparent textarea and highlighted pre block
  textarea.addEventListener("scroll", () => {
    preview.scrollLeft = textarea.scrollLeft;
  });

  wrapper.append(textarea, preview);
  blockDiv.append(header, wrapper);

  setTimeout(() => autoResizeTextarea(textarea), 0);
  return blockDiv;
}

function checkCodeBlockTrigger(textarea, blockDiv) {
  const value = textarea.value;
  const triggerRegex = /```(\w*)\r?\n$/;
  const match = value.match(triggerRegex);
  
  if (match) {
    const lang = match[1] || "js";
    const beforeText = value.substring(0, match.index);
    
    textarea.value = beforeText;
    autoResizeTextarea(textarea);
    
    const codeBlock = { type: "code", lang: lang, content: "" };
    const afterBlock = { type: "text", content: "" };
    
    const codeBlockEl = renderCodeBlock(codeBlock, -1);
    const afterBlockEl = renderTextBlock(afterBlock, -1);
    
    blockDiv.after(codeBlockEl, afterBlockEl);
    
    const codeTextarea = codeBlockEl.querySelector(".code-textarea");
    if (codeTextarea) {
      codeTextarea.focus();
    }
    
    saveAllNotes();
  }
}

function autoResizeTextarea(textarea) {
  textarea.style.height = "auto";
  textarea.style.height = textarea.scrollHeight + "px";
  
  const container = elements.solveSheetEditor;
  const rect = textarea.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  
  if (rect.bottom > containerRect.bottom - 40) {
    container.scrollTop += (rect.bottom - containerRect.bottom + 40);
  } else if (rect.top < containerRect.top + 40) {
    container.scrollTop -= (containerRect.top - rect.top + 40);
  }
}

function formatInlineCode(text) {
  if (!text) return "";
  let html = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  html = html.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  return html;
}

function highlightSyntax(code) {
  const placeholders = [];
  
  function addPlaceholder(htmlContent) {
    placeholders.push(htmlContent);
    return `___TOKEN_${placeholders.length - 1}___`;
  }

  // 1. Block comments (Dracula Comment #6272a4)
  let text = code.replace(/\/\*[\s\S]*?\*\//g, match => {
    return addPlaceholder(`<span style="color: #6272a4;">${match}</span>`);
  });
  
  // 2. Line comments (Dracula Comment #6272a4)
  text = text.replace(/\/\/.*/g, match => {
    return addPlaceholder(`<span style="color: #6272a4;">${match}</span>`);
  });

  // 3. Strings (Dracula Yellow #f1fa8c)
  text = text.replace(/&quot;[\s\S]*?&quot;|&#039;[\s\S]*?&#039;|`[\s\S]*?`/g, match => {
    return addPlaceholder(`<span style="color: #f1fa8c;">${match}</span>`);
  });

  // 4. Temporarily replace HTML entities to prevent number/keyword highlighting inside them (e.g. &#039;)
  text = text.replace(/&[a-zA-Z0-9#]+;/g, match => {
    return addPlaceholder(match);
  });

  // 5. Highlight keywords (Dracula Pink #ff79c6)
  const keywords = /\b(const|let|var|function|return|class|new|if|else|for|while|do|break|continue|import|export|from|async|await|typeof|instanceof|def|elif|in|is|not|and|or|try|except|finally)\b/g;
  text = text.replace(keywords, '<span style="color: #ff79c6;">$1</span>');

  // 6. Highlight built-ins, types, and booleans (Dracula Cyan #8be9fd)
  const builtins = /\b(number|string|boolean|any|void|null|undefined|true|false|this|console|log|int|float|str|list|dict|set|tuple|self)\b/g;
  text = text.replace(builtins, '<span style="color: #8be9fd;">$1</span>');

  // 7. Highlight numbers (Dracula Purple #bd93f9)
  text = text.replace(/\b(\d+)\b/g, '<span style="color: #bd93f9;">$1</span>');

  // 8. Restore all placeholders in reverse/correct order
  for (let i = 0; i < placeholders.length; i++) {
    text = text.replace(`___TOKEN_${i}___`, placeholders[i]);
  }

  return text;
}
