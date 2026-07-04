const modeNames = {
  focus: "Focus",
  shortBreak: "Short Break",
  longBreak: "Long Break"
};

const fallbackSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  dailyTargetSessions: 4,
  autoStartOnProblemPages: true,
  dsaLinks: []
};

const fallbackState = {
  mode: "focus",
  isRunning: false,
  endsAt: null,
  remainingSeconds: 25 * 60,
  completedFocusSessions: 0,
  dailyGoal: "Solve one DSA problem with full understanding.",
  dailyStats: {
    focusSessions: 0,
    focusMinutes: 0
  },
  activeProblem: null
};

let currentData = null;
let ticker = null;

const elements = {
  modeLabel: document.querySelector("#modeLabel"),
  timeDisplay: document.querySelector("#timeDisplay"),
  progressRing: document.querySelector("#progressRing"),
  startPauseButton: document.querySelector("#startPauseButton"),
  resetButton: document.querySelector("#resetButton"),
  skipButton: document.querySelector("#skipButton"),
  sessionCount: document.querySelector("#sessionCount"),
  todayCount: document.querySelector("#todayCount"),
  dailyGoal: document.querySelector("#dailyGoal"),
  saveGoalButton: document.querySelector("#saveGoalButton"),
  dailyProgress: document.querySelector("#dailyProgress"),
  activeProblemCard: document.querySelector("#activeProblemCard"),
  activeProblemLink: document.querySelector("#activeProblemLink"),
  activeProblemSource: document.querySelector("#activeProblemSource"),
  dsaLinks: document.querySelector("#dsaLinks"),
  settingsBtn: document.querySelector("#settingsBtn"),
  tabs: [...document.querySelectorAll(".tab")]
};

document.addEventListener("DOMContentLoaded", init);
elements.startPauseButton.addEventListener("click", toggleTimer);
elements.resetButton.addEventListener("click", resetTimer);
elements.skipButton.addEventListener("click", skipTimer);
elements.saveGoalButton.addEventListener("click", saveGoal);
elements.settingsBtn.addEventListener("click", openSettings);
elements.tabs.forEach(tab => {
  tab.addEventListener("click", () => changeMode(tab.dataset.mode));
});

async function init() {
  currentData = normalizeData(await sendMessage({ type: "get-data" }));
  render();
  startTicker();
}

function openSettings() {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open("options.html");
  }
}

async function toggleTimer() {
  const { state } = currentData;
  currentData = normalizeData(await sendMessage({ type: state.isRunning ? "pause" : "start", mode: state.mode }));
  render();
}

async function resetTimer() {
  currentData = normalizeData(await sendMessage({ type: "reset", mode: currentData.state.mode }));
  render();
}

async function skipTimer() {
  currentData = normalizeData(await sendMessage({ type: "skip" }));
  render();
}

async function saveGoal() {
  currentData = normalizeData(await sendMessage({ type: "save-goal", goal: elements.dailyGoal.value }));
  elements.saveGoalButton.textContent = "Saved";
  elements.saveGoalButton.classList.add("saved");
  setTimeout(() => {
    elements.saveGoalButton.textContent = "Save";
    elements.saveGoalButton.classList.remove("saved");
  }, 1200);
  render();
}

async function changeMode(mode) {
  if (currentData.state.isRunning) {
    return;
  }

  currentData = normalizeData(await sendMessage({ type: "reset", mode }));
  render();
}

function startTicker() {
  clearInterval(ticker);
  ticker = setInterval(() => {
    if (!currentData?.state.isRunning) {
      return;
    }

    const remainingSeconds = calculateRemainingSeconds(currentData.state);
    currentData.state.remainingSeconds = remainingSeconds;
    if (remainingSeconds <= 0) {
      init();
      return;
    }
    renderTimerOnly();
  }, 1000);
}

function render() {
  const { settings, state } = currentData;
  applyTheme(settings.theme);
  const totalSeconds = getModeSeconds(settings, state.mode);
  const remainingSeconds = calculateRemainingSeconds(state);
  const progress = 1 - remainingSeconds / totalSeconds;
  const dailyProgress = Math.min(1, state.dailyStats.focusSessions / settings.dailyTargetSessions);

  // Set mode active states
  elements.modeLabel.textContent = modeNames[state.mode];
  elements.sessionCount.textContent = `${state.completedFocusSessions} completed`;
  elements.todayCount.textContent = `${state.dailyStats.focusSessions}/${settings.dailyTargetSessions}`;
  elements.dailyGoal.value = state.dailyGoal;
  elements.dailyProgress.style.width = `${dailyProgress * 100}%`;
  
  // Set button text and styling
  elements.startPauseButton.textContent = state.isRunning ? "Pause Session" : `Start ${modeNames[state.mode]}`;
  if (state.isRunning) {
    elements.startPauseButton.classList.add("running");
  } else {
    elements.startPauseButton.classList.remove("running");
  }
  
  // Update Ring Progress Style
  elements.progressRing.style.setProperty("--progress", `${Math.max(0, Math.min(1, progress)) * 360}deg`);

  // Update body theme for modes
  document.body.className = `popup-shell theme-${state.mode}`;

  elements.tabs.forEach(tab => {
    tab.classList.toggle("active", tab.dataset.mode === state.mode);
    tab.disabled = state.isRunning;
  });

  renderTimerOnly();
  renderActiveProblem(state.activeProblem);
  renderLinks(settings.dsaLinks);
}

function renderTimerOnly() {
  const remainingSeconds = calculateRemainingSeconds(currentData.state);
  elements.timeDisplay.textContent = formatTime(remainingSeconds);
}

function renderLinks(links) {
  elements.dsaLinks.replaceChildren();
  links.forEach(link => {
    const anchor = document.createElement("a");
    anchor.href = link.url;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";
    anchor.textContent = link.title;
    anchor.className = "launch-link";
    elements.dsaLinks.append(anchor);
  });
}

function renderActiveProblem(problem) {
  elements.activeProblemCard.hidden = !problem;
  if (!problem) {
    return;
  }

  elements.activeProblemLink.href = problem.url;
  elements.activeProblemLink.textContent = problem.title;
  
  elements.activeProblemSource.textContent = problem.source;
  elements.activeProblemSource.className = "badge";
  elements.activeProblemSource.classList.add(problem.source === "LeetCode" ? "leetcode-badge" : "neetcode-badge");
}

function normalizeData(data) {
  const settings = {
    ...fallbackSettings,
    ...(data?.settings || {})
  };
  const state = {
    ...fallbackState,
    ...(data?.state || {}),
    dailyGoal: data?.state?.dailyGoal || fallbackState.dailyGoal,
    activeProblem: data?.state?.activeProblem || fallbackState.activeProblem,
    dailyStats: {
      ...fallbackState.dailyStats,
      ...(data?.state?.dailyStats || {})
    }
  };

  return { settings, state };
}

function calculateRemainingSeconds(state) {
  if (!state.endsAt) {
    return state.remainingSeconds;
  }
  return Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
}

function getModeSeconds(settings, mode) {
  if (mode === "shortBreak") {
    return settings.shortBreakMinutes * 60;
  }
  if (mode === "longBreak") {
    return settings.longBreakMinutes * 60;
  }
  return settings.focusMinutes * 60;
}

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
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
