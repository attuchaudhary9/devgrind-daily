const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLongBreak: 4,
  dailyTargetSessions: 4,
  autoStartOnProblemPages: true,
  blockedSites: [
    "youtube.com",
    "instagram.com",
    "facebook.com",
    "x.com",
    "twitter.com",
    "reddit.com",
    "netflix.com"
  ],
  dsaLinks: [
    { title: "LeetCode", url: "https://leetcode.com/problemset/" },
    { title: "NeetCode Roadmap", url: "https://neetcode.io/roadmap" },
    { title: "GeeksforGeeks DSA", url: "https://www.geeksforgeeks.org/data-structures/" }
  ],
  googleClientId: "",
  googleDocsSyncEnabled: false,
  googleWebAppUrl: "",
  theme: "system"
};

const DEFAULT_STATE = {
  mode: "focus",
  isRunning: false,
  endsAt: null,
  remainingSeconds: DEFAULT_SETTINGS.focusMinutes * 60,
  completedFocusSessions: 0,
  dailyGoal: "Solve one DSA problem with full understanding.",
  recentProblems: [],
  problemNotes: {},
  dailyStats: {
    date: getTodayKey(),
    focusSessions: 0,
    focusMinutes: 0
  },
  activeProblem: null,
  lastCompletedAt: null,
  googleDocsToken: "",
  googleDocsNotes: {},
  dsaLogs: [],
  selectedPattern: ""
};

const TIMER_ALARM = "focus-mode-timer";
const TICK_ALARM = "focus-mode-tick";

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(["settings", "state"]);
  if (!stored.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  if (!stored.state) {
    await chrome.storage.local.set({ state: DEFAULT_STATE });
  }
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  await refreshBlockingRules(false);
  await updateBadge(DEFAULT_STATE.remainingSeconds, false);
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  const { state } = await getData();
  await refreshBlockingRules(state.isRunning && state.mode === "focus");
  await syncTimerState();
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === TIMER_ALARM) {
    await completeCurrentMode();
    return;
  }

  if (alarm.name === TICK_ALARM) {
    await syncTimerState();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true;
});

async function handleMessage(message, sender) {
  if (message.type === "get-data") {
    return getData();
  }

  if (message.type === "start") {
    return startTimer(message.mode);
  }

  if (message.type === "pause") {
    return pauseTimer();
  }

  if (message.type === "reset") {
    return resetTimer(message.mode);
  }

  if (message.type === "skip") {
    return skipCurrentMode();
  }

  if (message.type === "save-settings") {
    return saveSettings(message.settings);
  }

  if (message.type === "save-goal") {
    return saveGoal(message.goal);
  }

  if (message.type === "save-problem-note") {
    return saveProblemNote(message.problemSlug, message.note);
  }

  if (message.type === "neetcode-problem-detected" || message.type === "dsa-problem-detected") {
    return saveDetectedProblem(message.problem, sender?.tab?.id);
  }

  if (message.type === "open-sidepanel") {
    return openSidePanel(sender?.tab?.id);
  }

  if (message.type === "google-docs-connect") {
    return connectGoogleDocsFlow(message.clientId);
  }

  if (message.type === "google-docs-disconnect") {
    return disconnectGoogleDocsFlow();
  }

  if (message.type === "log-dsa-outcome") {
    return logDsaOutcome(message.slug, message.title, message.pattern, message.outcome, message.timeTaken);
  }

  if (message.type === "set-active-problem") {
    return setActiveProblem(message.problem);
  }

  if (message.type === "save-selected-pattern") {
    return saveSelectedPattern(message.pattern);
  }

  if (message.type === "auto-log-solved") {
    return handleAutoLogSolved(message.slug, message.title);
  }

  return { ok: false, error: "Unknown message type" };
}

async function getData() {
  const stored = await chrome.storage.local.get(["settings", "state"]);
  const settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...stored.settings });
  const state = normalizeState({ ...DEFAULT_STATE, ...stored.state });
  return { settings, state };
}

async function startTimer(requestedMode, options = {}) {
  const { settings, state } = await getData();
  const mode = requestedMode || state.mode || "focus";
  const remainingSeconds = options.fresh ? getModeSeconds(settings, mode) : state.mode === mode ? state.remainingSeconds : getModeSeconds(settings, mode);
  const nextState = {
    ...state,
    mode,
    isRunning: true,
    endsAt: Date.now() + remainingSeconds * 1000,
    remainingSeconds
  };

  await chrome.storage.local.set({ state: nextState });
  await scheduleAlarms(remainingSeconds);
  await refreshBlockingRules(mode === "focus");
  await updateBadge(remainingSeconds, true);
  return getData();
}

async function pauseTimer() {
  const { state } = await getData();
  const remainingSeconds = calculateRemainingSeconds(state);
  const nextState = {
    ...state,
    isRunning: false,
    endsAt: null,
    remainingSeconds
  };

  await chrome.storage.local.set({ state: nextState });
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.alarms.clear(TICK_ALARM);
  await refreshBlockingRules(false);
  await updateBadge(remainingSeconds, false);
  return getData();
}

async function resetTimer(requestedMode) {
  const { settings, state } = await getData();
  const mode = requestedMode || state.mode || "focus";
  const remainingSeconds = getModeSeconds(settings, mode);
  const nextState = {
    ...state,
    mode,
    isRunning: false,
    endsAt: null,
    remainingSeconds
  };

  await chrome.storage.local.set({ state: nextState });
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.alarms.clear(TICK_ALARM);
  await refreshBlockingRules(false);
  await updateBadge(remainingSeconds, false);
  return getData();
}

async function completeCurrentMode() {
  const { settings, state } = await getData();
  const finishedMode = state.mode;
  let completedFocusSessions = state.completedFocusSessions;
  let dailyStats = ensureTodaysStats(state.dailyStats);
  let nextMode = "focus";

  if (finishedMode === "focus") {
    completedFocusSessions += 1;
    dailyStats = {
      ...dailyStats,
      focusSessions: dailyStats.focusSessions + 1,
      focusMinutes: dailyStats.focusMinutes + settings.focusMinutes
    };
    nextMode = completedFocusSessions % settings.sessionsBeforeLongBreak === 0 ? "longBreak" : "shortBreak";
  }

  const remainingSeconds = getModeSeconds(settings, nextMode);
  const nextState = {
    ...state,
    mode: nextMode,
    isRunning: false,
    endsAt: null,
    remainingSeconds,
    completedFocusSessions,
    dailyStats,
    lastCompletedAt: finishedMode === "focus" ? Date.now() : state.lastCompletedAt
  };

  await chrome.storage.local.set({ state: nextState });
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.alarms.clear(TICK_ALARM);
  await refreshBlockingRules(false);
  await updateBadge(remainingSeconds, false);
  await notifyModeComplete(finishedMode, nextMode);
  return getData();
}

async function skipCurrentMode() {
  const { settings, state } = await getData();
  const nextMode = state.mode === "focus" ? "shortBreak" : "focus";
  const remainingSeconds = getModeSeconds(settings, nextMode);
  const nextState = {
    ...state,
    mode: nextMode,
    isRunning: false,
    endsAt: null,
    remainingSeconds,
    dailyStats: ensureTodaysStats(state.dailyStats)
  };

  await chrome.storage.local.set({ state: nextState });
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.alarms.clear(TICK_ALARM);
  await refreshBlockingRules(false);
  await updateBadge(remainingSeconds, false);
  return getData();
}

async function saveSettings(rawSettings) {
  const { settings, state } = await getData();
  const nextSettings = {
    ...settings,
    ...rawSettings,
    focusMinutes: clampNumber(rawSettings.focusMinutes, 1, 180, settings.focusMinutes),
    shortBreakMinutes: clampNumber(rawSettings.shortBreakMinutes, 1, 60, settings.shortBreakMinutes),
    longBreakMinutes: clampNumber(rawSettings.longBreakMinutes, 1, 120, settings.longBreakMinutes),
    sessionsBeforeLongBreak: clampNumber(rawSettings.sessionsBeforeLongBreak, 2, 12, settings.sessionsBeforeLongBreak),
    dailyTargetSessions: clampNumber(rawSettings.dailyTargetSessions, 1, 16, settings.dailyTargetSessions),
    autoStartOnProblemPages: rawSettings.autoStartOnProblemPages !== false,
    blockedSites: normalizeSites(rawSettings.blockedSites),
    dsaLinks: normalizeLinks(rawSettings.dsaLinks)
  };
  const nextState = state.isRunning ? state : {
    ...state,
    remainingSeconds: getModeSeconds(nextSettings, state.mode)
  };

  await chrome.storage.local.set({ settings: nextSettings, state: nextState });
  await refreshBlockingRules(nextState.isRunning && nextState.mode === "focus");
  await updateBadge(nextState.remainingSeconds, nextState.isRunning);
  return getData();
}

async function saveGoal(goal) {
  const { state } = await getData();
  const dailyGoal = String(goal || "").trim() || DEFAULT_STATE.dailyGoal;
  await chrome.storage.local.set({
    state: {
      ...state,
      dailyGoal,
      dailyStats: ensureTodaysStats(state.dailyStats)
    }
  });
  return getData();
}

async function saveProblemNote(problemSlug, note) {
  const { state } = await getData();
  const slug = String(problemSlug || "").trim();
  if (!slug) {
    return getData();
  }

  const problemNotes = {
    ...(state.problemNotes || {}),
    [slug]: normalizeProblemNote(note)
  };

  const nextState = {
    ...state,
    problemNotes
  };

  await chrome.storage.local.set({
    state: nextState
  });

  // Trigger Google Docs Sync if token exists and enabled
  triggerGoogleDocsSync(slug, note).catch(err => console.error("Docs sync queue failed:", err));

  return getData();
}

async function saveDetectedProblem(rawProblem, tabId) {
  const { settings, state } = await getData();
  const activeProblem = normalizeProblem(rawProblem);
  if (!activeProblem) {
    return getData();
  }
  const shouldAutoStart = settings.autoStartOnProblemPages;
  const recentProblems = updateRecentProblems(state.recentProblems, activeProblem);
  const nextState = {
    ...state,
    activeProblem
  };

  // Reset selected pattern if switching to a new problem
  if (!state.activeProblem || state.activeProblem.slug !== activeProblem.slug) {
    nextState.selectedPattern = "";
  }

  if (shouldAutoStart) {
    nextState.mode = "focus";
    nextState.isRunning = false;
    nextState.endsAt = null;
    nextState.remainingSeconds = getModeSeconds(settings, "focus");
  }

  nextState.recentProblems = recentProblems;

  // Auto-log solved state if solved on page and not yet in logs
  const hasSolvedLog = (state.dsaLogs || []).some(log => log.problemSlug === activeProblem.slug && log.outcome === "Solved");
  if (rawProblem.isSolvedOnPage && !hasSolvedLog) {
    nextState.dsaLogs = [
      ...(state.dsaLogs || []),
      {
        problemSlug: activeProblem.slug,
        problemTitle: activeProblem.title,
        pattern: "General",
        outcome: "Solved",
        timeTaken: 0,
        date: new Date().toISOString()
      }
    ];
  }

  await chrome.storage.local.set({
    state: nextState
  });

  if (tabId) {
    await chrome.sidePanel.setOptions({
      tabId,
      path: "sidepanel.html",
      enabled: true
    }).catch(() => {});
  }

  if (shouldAutoStart) {
    const data = await startTimer("focus", { fresh: true });
    return {
      ...data,
      neetcodeDetection: {
        autoStarted: true,
        focusModeOn: true
      }
    };
  }

  const data = await getData();
  return {
    ...data,
    neetcodeDetection: {
      autoStarted: false,
      focusModeOn: data.state.isRunning && data.state.mode === "focus"
    }
  };
}

async function openSidePanel(tabId) {
  if (!tabId) {
    return { ok: false };
  }

  await chrome.sidePanel.open({ tabId }).catch(() => {});
  return { ok: true };
}

async function scheduleAlarms(remainingSeconds) {
  await chrome.alarms.clear(TIMER_ALARM);
  await chrome.alarms.clear(TICK_ALARM);
  chrome.alarms.create(TIMER_ALARM, { when: Date.now() + remainingSeconds * 1000 });
  chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
}

async function syncTimerState() {
  const { state } = await getData();
  if (!state.isRunning) {
    await updateBadge(state.remainingSeconds, false);
    return;
  }

  const remainingSeconds = calculateRemainingSeconds(state);
  if (remainingSeconds <= 0) {
    await completeCurrentMode();
    return;
  }

  await chrome.storage.local.set({ state: { ...state, remainingSeconds } });
  await updateBadge(remainingSeconds, true);
}

async function refreshBlockingRules(shouldBlock) {
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingRules.map(rule => rule.id);
  const addRules = shouldBlock ? await buildBlockingRules() : [];

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

async function buildBlockingRules() {
  const { settings } = await getData();

  return settings.blockedSites.map((site, index) => ({
    id: index + 1,
    priority: 1,
    action: {
      type: "redirect",
      redirect: { extensionPath: "/blocked.html" }
    },
    condition: {
      urlFilter: `||${site}`,
      resourceTypes: ["main_frame"]
    }
  }));
}

async function updateBadge(remainingSeconds, isRunning) {
  const minutes = Math.ceil(remainingSeconds / 60);
  await chrome.action.setBadgeText({ text: minutes > 0 ? String(minutes) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: isRunning ? "#0f766e" : "#64748b" });
}

async function notifyModeComplete(finishedMode, nextMode) {
  const title = finishedMode === "focus" ? "Focus session complete" : "Break complete";
  const message = nextMode === "focus" ? "Time to get back to DSA." : "Nice work. Take a real break.";

  await chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon-128.svg",
    title,
    message
  });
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

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(number)));
}

function normalizeState(state) {
  return {
    ...state,
    dailyGoal: String(state.dailyGoal || DEFAULT_STATE.dailyGoal),
    recentProblems: Array.isArray(state.recentProblems) ? state.recentProblems.map(normalizeProblem).filter(Boolean) : [],
    problemNotes: normalizeProblemNotes(state.problemNotes),
    dailyStats: ensureTodaysStats(state.dailyStats),
    activeProblem: normalizeProblem(state.activeProblem),
    googleDocsToken: String(state.googleDocsToken || ""),
    googleDocsNotes: state.googleDocsNotes || {},
    dsaLogs: Array.isArray(state.dsaLogs) ? state.dsaLogs.map(normalizeDsaLog).filter(Boolean) : [],
    selectedPattern: String(state.selectedPattern || "")
  };
}

function normalizeDsaLog(log) {
  if (!log || typeof log !== "object") return null;
  return {
    problemSlug: String(log.problemSlug || ""),
    problemTitle: String(log.problemTitle || ""),
    pattern: String(log.pattern || "General"),
    outcome: String(log.outcome || "Solved"),
    timeTaken: Number(log.timeTaken) || 0,
    date: String(log.date || new Date().toISOString())
  };
}

function normalizeSettings(settings) {
  return {
    ...settings,
    focusMinutes: clampNumber(settings.focusMinutes, 1, 180, DEFAULT_SETTINGS.focusMinutes),
    shortBreakMinutes: clampNumber(settings.shortBreakMinutes, 1, 60, DEFAULT_SETTINGS.shortBreakMinutes),
    longBreakMinutes: clampNumber(settings.longBreakMinutes, 1, 120, DEFAULT_SETTINGS.longBreakMinutes),
    sessionsBeforeLongBreak: clampNumber(settings.sessionsBeforeLongBreak, 2, 12, DEFAULT_SETTINGS.sessionsBeforeLongBreak),
    dailyTargetSessions: clampNumber(settings.dailyTargetSessions, 1, 16, DEFAULT_SETTINGS.dailyTargetSessions),
    autoStartOnProblemPages: settings.autoStartOnProblemPages !== false,
    blockedSites: normalizeSites(settings.blockedSites),
    dsaLinks: normalizeLinks(settings.dsaLinks),
    googleClientId: String(settings.googleClientId || ""),
    googleDocsSyncEnabled: settings.googleDocsSyncEnabled === true,
    googleWebAppUrl: String(settings.googleWebAppUrl || ""),
    theme: String(settings.theme || "system")
  };
}

function normalizeProblem(problem) {
  if (!problem || typeof problem !== "object") {
    return null;
  }

  const url = String(problem.url || "").trim();
  const isLeetCode = /^https:\/\/(www\.)?leetcode\.com\/problems\//.test(url);
  const isNeetCode = /^https:\/\/(www\.)?neetcode\.io\/problems\//.test(url);
  if (!isLeetCode && !isNeetCode) {
    return null;
  }

  const source = isLeetCode ? "LeetCode" : "NeetCode";
  const slug = String(problem.slug || "").trim();
  const title = String(problem.title || slug || `${source} Problem`).trim();

  return {
    source,
    slug,
    title,
    url,
    detectedAt: Number(problem.detectedAt) || Date.now()
  };
}

function normalizeProblemNotes(notes) {
  if (!notes || typeof notes !== "object" || Array.isArray(notes)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(notes).map(([slug, note]) => [String(slug), normalizeProblemNote(note)])
  );
}

function normalizeProblemNote(note) {
  if (typeof note === "string") {
    return note.trim();
  }

  if (!note || typeof note !== "object" || Array.isArray(note)) {
    return "";
  }

  const sections = [
    String(note.restate || "").trim(),
    String(note.pattern || "").trim(),
    String(note.edgeCases || "").trim(),
    String(note.approach || "").trim()
  ].filter(Boolean);

  return sections.join("\n\n");
}

function updateRecentProblems(existingProblems, activeProblem) {
  const filtered = (Array.isArray(existingProblems) ? existingProblems : [])
    .map(normalizeProblem)
    .filter(problem => problem && problem.slug !== activeProblem.slug);

  return [activeProblem, ...filtered].slice(0, 5);
}

function ensureTodaysStats(stats) {
  const today = getTodayKey();
  if (!stats || stats.date !== today) {
    return {
      date: today,
      focusSessions: 0,
      focusMinutes: 0
    };
  }

  return {
    date: today,
    focusSessions: Number(stats.focusSessions) || 0,
    focusMinutes: Number(stats.focusMinutes) || 0
  };
}

function getTodayKey() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeSites(sites) {
  const values = Array.isArray(sites) ? sites : String(sites || "").split(/\s+/);
  const normalized = values
    .map(site => site.trim().toLowerCase())
    .map(site => site.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0])
    .filter(Boolean);

  return [...new Set(normalized)];
}

function normalizeLinks(links) {
  const values = Array.isArray(links) ? links : [];
  return values
    .map(link => ({
      title: String(link.title || "").trim(),
      url: String(link.url || "").trim()
    }))
    .filter(link => link.title && /^https?:\/\//.test(link.url));
}

/* --- GOOGLE DOCS SYNC LOGIC --- */
let googleSyncQueue = {};

async function connectGoogleDocsFlow(clientId) {
  try {
    const redirectUri = chrome.identity.getRedirectURL();
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth` +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&response_type=token` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=${encodeURIComponent("https://www.googleapis.com/auth/documents")}`;

    const redirectUrl = await new Promise((resolve, reject) => {
      chrome.identity.launchWebAuthFlow({
        url: authUrl,
        interactive: true
      }, function(url) {
        if (chrome.runtime.lastError || !url) {
          reject(new Error(chrome.runtime.lastError?.message || "OAuth window closed or failed"));
          return;
        }
        resolve(url);
      });
    });

    const parsedUrl = new URL(redirectUrl);
    const hash = parsedUrl.hash.substring(1);
    const params = new URLSearchParams(hash);
    const token = params.get("access_token");

    if (!token) {
      return { ok: false, error: "Access token missing from authentication callback" };
    }

    const { settings, state } = await getData();
    const nextSettings = {
      ...settings,
      googleClientId: clientId,
      googleDocsSyncEnabled: true
    };
    const nextState = {
      ...state,
      googleDocsToken: token
    };

    await chrome.storage.local.set({ settings: nextSettings, state: nextState });
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function disconnectGoogleDocsFlow() {
  const { settings, state } = await getData();
  const nextSettings = {
    ...settings,
    googleDocsSyncEnabled: false
  };
  const nextState = {
    ...state,
    googleDocsToken: ""
  };
  await chrome.storage.local.set({ settings: nextSettings, state: nextState });
  return { ok: true };
}

async function getStateOnly() {
  const stored = await chrome.storage.local.get("state");
  return normalizeState({ ...DEFAULT_STATE, ...stored.state });
}

function notifyDocsSyncStatus(status) {
  chrome.runtime.sendMessage({
    type: "google-docs-sync-status",
    status
  }).catch(() => {});
}

async function triggerGoogleDocsSync(slug, note) {
  const { settings, state } = await getData();
  
  const useOAuth = settings.googleDocsSyncEnabled && state.googleDocsToken && settings.googleClientId;
  const useWebApp = !!settings.googleWebAppUrl;

  if (!useOAuth && !useWebApp) {
    return;
  }

  if (googleSyncQueue[slug]) {
    clearTimeout(googleSyncQueue[slug]);
  }

  googleSyncQueue[slug] = setTimeout(async () => {
    delete googleSyncQueue[slug];
    notifyDocsSyncStatus("syncing");

    const activeProblem = state.activeProblem && state.activeProblem.slug === slug ? state.activeProblem : null;
    const title = activeProblem ? activeProblem.title : slug;

    if (useWebApp) {
      try {
        const res = await fetch(settings.googleWebAppUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ slug, title, note })
        });
        if (res.ok) {
          notifyDocsSyncStatus("synced");
        } else {
          notifyDocsSyncStatus("error");
        }
      } catch (error) {
        console.error("Google Web App sync background error:", error);
        notifyDocsSyncStatus("error");
      }
      return;
    }

    try {
      let docId = state.googleDocsNotes?.[slug];
      const token = state.googleDocsToken;
      
      if (!docId) {
        docId = await createGoogleDoc(token, title);
        const updatedState = await getStateOnly();
        updatedState.googleDocsNotes = {
          ...(updatedState.googleDocsNotes || {}),
          [slug]: docId
        };
        await chrome.storage.local.set({ state: updatedState });
      }

      await syncToGoogleDoc(token, docId, note);
      notifyDocsSyncStatus("synced");
    } catch (error) {
      console.error("Google Docs sync background error:", error);
      if (error.status === 401 || error.message.includes("401")) {
        const updatedState = await getStateOnly();
        updatedState.googleDocsToken = "";
        await chrome.storage.local.set({ state: updatedState });
        notifyDocsSyncStatus("disconnected");
      } else {
        notifyDocsSyncStatus("error");
      }
    }
  }, 3000); // 3 second debounce to allow notes to stabilize
}

async function createGoogleDoc(token, title) {
  const res = await fetch("https://docs.googleapis.com/v1/documents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      title: `[DSA Focus] ${title}`
    })
  });

  if (!res.ok) {
    throw new Error(`Failed to create Google Doc: ${res.statusText}`);
  }

  const doc = await res.json();
  return doc.documentId;
}

async function syncToGoogleDoc(token, docId, content) {
  const getRes = await fetch(`https://docs.googleapis.com/v1/documents/${docId}`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (!getRes.ok) {
    if (getRes.status === 401) {
      throw { status: 401, message: "Expired OAuth token" };
    }
    throw new Error(`Failed to fetch Google Doc: ${getRes.statusText}`);
  }

  const doc = await getRes.json();
  const endIndex = doc.body.content[doc.body.content.length - 1].endIndex;

  const requests = [];
  if (endIndex > 2) {
    requests.push({
      deleteContentRange: {
        range: {
          startIndex: 1,
          endIndex: endIndex - 1
        }
      }
    });
  }

  requests.push({
    insertText: {
      location: {
        index: 1
      },
      text: content || " " // Insert single space if blank to prevent Docs validation failure
    }
  });

  const updateRes = await fetch("https://docs.googleapis.com/v1/documents/" + docId + ":batchUpdate", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ requests })
  });

  if (!updateRes.ok) {
    throw new Error(`Failed to write to Google Doc: ${updateRes.statusText}`);
  }
}

async function logDsaOutcome(slug, title, pattern, outcome, timeTaken) {
  const { state } = await getData();
  const newLog = {
    problemSlug: String(slug || "").trim(),
    problemTitle: String(title || "Unknown Problem").trim(),
    pattern: String(pattern || "General").trim() || "General",
    outcome: String(outcome || "Solved").trim(),
    timeTaken: Number(timeTaken) || 0,
    date: new Date().toISOString()
  };

  const dsaLogs = [
    ...(state.dsaLogs || []),
    newLog
  ];

  const nextState = {
    ...state,
    dsaLogs
  };

  await chrome.storage.local.set({ state: nextState });
  return getData();
}

async function setActiveProblem(problem) {
  const { state } = await getData();
  const activeProblem = normalizeProblem(problem);
  
  let recentProblems = state.recentProblems || [];
  if (activeProblem) {
    recentProblems = updateRecentProblems(recentProblems, activeProblem);
  }
  
  const nextState = {
    ...state,
    activeProblem,
    recentProblems
  };

  if (!state.activeProblem || (activeProblem && state.activeProblem.slug !== activeProblem.slug)) {
    nextState.selectedPattern = "";
  }
  
  await chrome.storage.local.set({ state: nextState });
  return getData();
}

async function saveSelectedPattern(pattern) {
  const { state } = await getData();
  const nextState = {
    ...state,
    selectedPattern: String(pattern || "").trim()
  };
  await chrome.storage.local.set({ state: nextState });
  return getData();
}

async function handleAutoLogSolved(slug, title) {
  const { state } = await getData();
  const pattern = state.selectedPattern || "General";
  const elapsed = await getElapsedFocusTime();
  
  // Log the outcome as Solved
  return logDsaOutcome(slug, title, pattern, "Solved", elapsed);
}

async function getElapsedFocusTime() {
  const { settings, state } = await getData();
  if (state.mode !== "focus") return 0;
  
  const totalSeconds = settings.focusMinutes * 60;
  const remaining = calculateRemainingSeconds(state);
  return Math.max(0, totalSeconds - remaining);
}

// Auto-sync active problem when user switches active tabs
chrome.tabs.onActivated.addListener(activeInfo => {
  handleTabChange(activeInfo.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    handleTabChange(tabId);
  }
});

async function handleTabChange(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || !tab.url) return;

    const problem = getProblemFromUrl(tab.url);
    if (problem) {
      await saveDetectedProblem(problem, tabId);
    }
  } catch (error) {
    // Fail silently in background
  }
}

function getProblemFromUrl(urlString) {
  try {
    const url = new URL(urlString);
    
    // 1. LeetCode
    if (url.hostname.includes("leetcode.com")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const problemsIndex = parts.indexOf("problems");
      if (problemsIndex !== -1 && parts[problemsIndex + 1]) {
        const slug = parts[problemsIndex + 1];
        if (!["all", "community", "editorial", "submissions", "solutions", "discuss"].includes(slug)) {
          return {
            source: "LeetCode",
            slug: slug,
            title: formatSlugToTitle(slug),
            url: `https://leetcode.com/problems/${slug}/`,
            detectedAt: Date.now()
          };
        }
      }
    }
    
    // 2. NeetCode
    if (url.hostname.includes("neetcode.io")) {
      const parts = url.pathname.split("/").filter(Boolean);
      const problemIndex = parts.indexOf("problems");
      const slug = parts[problemIndex + 1];
      if (problemIndex !== -1 && slug && parts.includes("question")) {
        return {
          source: "NeetCode",
          slug: slug,
          title: formatSlugToTitle(slug),
          url: urlString,
          detectedAt: Date.now()
        };
      }
    }
  } catch (e) {
    // invalid URL
  }
  return null;
}

function formatSlugToTitle(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
