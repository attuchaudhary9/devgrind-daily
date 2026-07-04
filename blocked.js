const blockedGoal = document.querySelector("#blockedGoal");
const blockedTimer = document.querySelector("#blockedTimer");
const primaryDsaLink = document.querySelector("#primaryDsaLink");
const blockedLinks = document.querySelector("#blockedLinks");

const fallbackData = {
  settings: {
    dsaLinks: [
      { title: "LeetCode", url: "https://leetcode.com/problemset/" }
    ]
  },
  state: {
    endsAt: null,
    remainingSeconds: 25 * 60,
    dailyGoal: "Solve one DSA problem with full understanding.",
    activeProblem: null
  }
};

let blockedData = null;
let ticker = null;

document.addEventListener("DOMContentLoaded", init);

async function init() {
  blockedData = normalizeData(await chrome.runtime.sendMessage({ type: "get-data" }));
  applyTheme(blockedData.settings.theme);
  renderBlockedPage();
  clearInterval(ticker);
  ticker = setInterval(renderTimer, 1000);
}

function normalizeData(data) {
  return {
    settings: {
      ...fallbackData.settings,
      ...(data?.settings || {}),
      dsaLinks: data?.settings?.dsaLinks || fallbackData.settings.dsaLinks
    },
    state: {
      ...fallbackData.state,
      ...(data?.state || {}),
      dailyGoal: data?.state?.dailyGoal || fallbackData.state.dailyGoal,
      activeProblem: data?.state?.activeProblem || fallbackData.state.activeProblem
    }
  };
}

function renderBlockedPage() {
  const { settings, state } = blockedData;
  blockedGoal.textContent = state.dailyGoal;

  if (state.activeProblem) {
    primaryDsaLink.href = state.activeProblem.url;
    primaryDsaLink.textContent = state.activeProblem.title;
  } else if (settings.dsaLinks.length > 0) {
    primaryDsaLink.href = settings.dsaLinks[0].url;
    primaryDsaLink.textContent = settings.dsaLinks[0].title;
  }

  blockedLinks.replaceChildren();
  settings.dsaLinks.slice(1, 4).forEach(link => {
    const anchor = document.createElement("a");
    anchor.href = link.url;
    anchor.textContent = link.title;
    blockedLinks.append(anchor);
  });

  renderTimer();
}

function renderTimer() {
  const remainingSeconds = calculateRemainingSeconds(blockedData.state);
  blockedTimer.textContent = formatTime(remainingSeconds);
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
