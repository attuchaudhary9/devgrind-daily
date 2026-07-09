let lastDetectedUrl = "";
let submitClickedTime = 0;
let submitProblemSlug = "";

detectProblem();
watchRouteChanges();
watchSubmitClicks();

function watchRouteChanges() {
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  history.pushState = function pushState(...args) {
    originalPushState.apply(this, args);
    scheduleDetection();
  };

  history.replaceState = function replaceState(...args) {
    originalReplaceState.apply(this, args);
    scheduleDetection();
  };

  window.addEventListener("popstate", scheduleDetection);
  
  // Observe DOM changes to catch dynamic rendering of problem titles
  new MutationObserver(scheduleDetection).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
}

function scheduleDetection() {
  window.clearTimeout(scheduleDetection.timer);
  scheduleDetection.timer = window.setTimeout(() => {
    detectProblem();
    checkSubmissionStatus();
  }, 500);
}

function detectProblem() {
  const problem = getProblemFromPage();
  if (!problem || problem.url === lastDetectedUrl) {
    return;
  }

  lastDetectedUrl = problem.url;
  chrome.runtime.sendMessage({
    type: "neetcode-problem-detected",
    problem
  }, response => {
    if (chrome.runtime.lastError) {
      return;
    }

    if (response?.neetcodeDetection?.focusModeOn) {
      showFocusToast(problem.title, problem.source);
    }
  });
}

function showFocusToast(problemTitle, source) {
  const existingToast = document.querySelector("#dsa-focus-toast");
  if (existingToast) {
    existingToast.remove();
  }

  const toast = document.createElement("div");
  toast.id = "dsa-focus-toast";
  toast.setAttribute("role", "status");
  
  const themeColor = source === "LeetCode" ? "#f59e0b" : "#10b981";
  
  toast.innerHTML = `
    <div class="dsa-focus-toast-mark" aria-hidden="true" style="background: linear-gradient(180deg, ${themeColor}, ${darkenColor(themeColor)})">✓</div>
    <div class="dsa-focus-toast-copy">
      <strong>Focus Mode Active</strong>
      <span>${escapeHtml(problemTitle)} (${source})</span>
    </div>
  `;

  const style = document.createElement("style");
  style.id = "dsa-focus-toast-style";
  style.textContent = `
    #dsa-focus-toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 12px;
      width: min(320px, calc(100vw - 28px));
      padding: 13px 15px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-left: 5px solid ${themeColor};
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.95);
      backdrop-filter: blur(8px);
      color: #f8fafc;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      transform: translateY(12px);
      opacity: 0;
      transition: opacity 200ms ease, transform 200ms ease;
    }

    #dsa-focus-toast.dsa-focus-toast-visible {
      transform: translateY(0);
      opacity: 1;
    }

    #dsa-focus-toast .dsa-focus-toast-mark {
      width: 32px;
      height: 32px;
      border-radius: 999px;
      color: white;
      display: grid;
      place-items: center;
      font-size: 14px;
      font-weight: bold;
      flex: 0 0 auto;
    }

    #dsa-focus-toast .dsa-focus-toast-copy {
      display: grid;
      gap: 2px;
      min-width: 0;
    }

    #dsa-focus-toast strong {
      color: #f8fafc;
      font-size: 13px;
      font-weight: 700;
      line-height: 1.2;
    }

    #dsa-focus-toast span {
      color: rgba(226, 232, 240, 0.8);
      font-size: 11px;
      line-height: 1.3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;

  document.documentElement.append(style);
  document.body.append(toast);

  requestAnimationFrame(() => {
    toast.classList.add("dsa-focus-toast-visible");
  });

  window.setTimeout(() => {
    toast.classList.remove("dsa-focus-toast-visible");
    window.setTimeout(() => toast.remove(), 200);
  }, 3000);
}

function darkenColor(color) {
  return color === "#f59e0b" ? "#d97706" : "#0f766e";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getProblemFromPage() {
  const url = new URL(window.location.href);
  let problem = null;

  // 1. Detect LeetCode problem pages
  if (url.hostname.includes("leetcode.com")) {
    const parts = url.pathname.split("/").filter(Boolean);
    const problemsIndex = parts.indexOf("problems");
    
    if (problemsIndex !== -1 && parts[problemsIndex + 1]) {
      const slug = parts[problemsIndex + 1];
      
      // Clean up common sub-routes like /submissions, /discussion, etc.
      if (["all", "community", "editorial", "submissions", "solutions", "discuss"].includes(slug)) {
        return null;
      }
      
      const title = getLeetCodeTitle(slug);
      
      problem = {
        source: "LeetCode",
        slug: slug,
        title: title,
        url: `https://leetcode.com/problems/${slug}/`,
        detectedAt: Date.now()
      };
    }
  }
  
  // 2. Detect NeetCode problem pages
  if (url.hostname.includes("neetcode.io")) {
    const parts = url.pathname.split("/").filter(Boolean);
    const problemIndex = parts.indexOf("problems");
    const slug = parts[problemIndex + 1];

    if (problemIndex === -1 || !slug || !parts.includes("question")) {
      return null;
    }

    const title = getNeetCodeTitle(slug);

    problem = {
      source: "NeetCode",
      slug: slug,
      title: title,
      url: url.href,
      detectedAt: Date.now()
    };
  }

  if (problem) {
    problem.isSolvedOnPage = detectIfAlreadySolved();
  }

  return problem;
}

function getLeetCodeTitle(slug) {
  // Try dynamic heading elements
  const heading = document.querySelector("div[class*='text-title-large'] span")?.textContent?.trim() || 
                  document.querySelector("div[class*='text-title-large']")?.textContent?.trim() || 
                  document.querySelector("h4[class*='text-label-1']")?.textContent?.trim();
  if (heading) {
    // LeetCode headers often have the number like "1. Two Sum", let's keep or clean it up
    return heading;
  }

  // Fallback to title tag (e.g. "Two Sum - LeetCode")
  let docTitle = document.title;
  if (docTitle && docTitle.toLowerCase().includes("leetcode")) {
    const cleaned = docTitle.replace(/\s*-\s*LeetCode.*/i, "").trim();
    if (cleaned && cleaned.toLowerCase() !== "problems" && cleaned.toLowerCase() !== "leetcode") {
      return cleaned;
    }
  }

  // Final fallback: format slug
  return slug
    .split("-")
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function getNeetCodeTitle(slug) {
  const heading = document.querySelector("h1")?.textContent?.trim();
  if (heading) {
    return heading;
  }

  return slug
    .split("-")
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function watchSubmitClicks() {
  document.addEventListener("click", event => {
    const target = event.target.closest("button, [role='button'], a");
    const text = target ? target.textContent.trim().toLowerCase() : event.target.textContent.trim().toLowerCase();
    if (text === "submit") {
      submitClickedTime = Date.now();
      const problem = getProblemFromPage();
      submitProblemSlug = problem ? problem.slug : "";
    }
  });
}

function checkSubmissionStatus() {
  if (submitClickedTime === 0 || Date.now() - submitClickedTime > 30000) {
    submitClickedTime = 0;
    submitProblemSlug = "";
    return;
  }

  const problem = getProblemFromPage();
  if (!problem || problem.slug !== submitProblemSlug) {
    return;
  }

  const isAccepted = checkAcceptedStatus();
  if (isAccepted) {
    submitClickedTime = 0; // Reset to avoid double logging
    submitProblemSlug = "";
    
    if (problem) {
      chrome.runtime.sendMessage({
        type: "auto-log-solved",
        slug: problem.slug,
        title: problem.title
      }, response => {
        if (chrome.runtime.lastError) return;
        showSolvedToast(problem.title);
      });
    }
  }
}

function checkAcceptedStatus() {
  const elements = Array.from(document.querySelectorAll("div, span, h1, h2, h3, h4, h5, h6, p, strong"));
  for (const el of elements) {
    if (el.children.length === 0) {
      const text = el.textContent.trim();
      if (text === "Accepted") {
        const parentText = el.parentElement ? el.parentElement.textContent : "";
        if (parentText.includes("test cases") || parentText.includes("Accepted")) {
          return true;
        }
      }
    }
  }
  return false;
}

function showSolvedToast(problemTitle) {
  const existingToast = document.querySelector("#dsa-focus-toast");
  if (existingToast) {
    existingToast.remove();
  }

  const toast = document.createElement("div");
  toast.id = "dsa-focus-toast";
  toast.setAttribute("role", "status");
  
  const themeColor = "#10b981"; // Emerald green
  
  toast.innerHTML = `
    <div class="dsa-focus-toast-mark" aria-hidden="true" style="background: linear-gradient(180deg, ${themeColor}, ${darkenColor(themeColor)})">✓</div>
    <div class="dsa-focus-toast-copy">
      <strong>Problem Solved!</strong>
      <span>Logged to DSA Focus Mode</span>
    </div>
  `;

  const style = document.createElement("style");
  style.id = "dsa-focus-toast-style";
  style.textContent = `
    #dsa-focus-toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 12px;
      width: min(320px, calc(100vw - 28px));
      padding: 13px 15px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-left: 5px solid ${themeColor};
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.95);
      backdrop-filter: blur(8px);
      color: #f8fafc;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
      transform: translateY(12px);
      opacity: 0;
      transition: opacity 200ms ease, transform 200ms ease;
    }

    #dsa-focus-toast.dsa-focus-toast-visible {
      transform: translateY(0);
      opacity: 1;
    }

    #dsa-focus-toast .dsa-focus-toast-mark {
      width: 32px;
      height: 32px;
      border-radius: 999px;
      color: white;
      display: grid;
      place-items: center;
      font-size: 14px;
      font-weight: bold;
      flex: 0 0 auto;
    }

    #dsa-focus-toast .dsa-focus-toast-copy {
      display: grid;
      gap: 2px;
      min-width: 0;
    }

    #dsa-focus-toast strong {
      color: #f8fafc;
      font-size: 13px;
      font-weight: 700;
      line-height: 1.2;
    }

    #dsa-focus-toast span {
      color: rgba(226, 232, 240, 0.8);
      font-size: 11px;
      line-height: 1.3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;

  document.documentElement.append(style);
  document.body.append(toast);

  requestAnimationFrame(() => {
    toast.classList.add("dsa-focus-toast-visible");
  });

  window.setTimeout(() => {
    toast.classList.remove("dsa-focus-toast-visible");
    window.setTimeout(() => toast.remove(), 200);
  }, 4000);
}

function detectIfAlreadySolved() {
  const url = window.location.href;
  
  if (url.includes("neetcode.io")) {
    const heading = document.querySelector("h1");
    if (heading && heading.parentElement) {
      const text = heading.parentElement.textContent;
      const hasCheckmark = text.includes("✓") || text.includes("✔") || !!heading.parentElement.querySelector("svg[class*='green']");
      if (hasCheckmark) {
        return true;
      }
    }
  } else if (url.includes("leetcode.com")) {
    // LeetCode checkmark detection: look for SVG/icons with class containing 'green' or 'emerald' 
    // inside the title container or header area.
    const titleEl = document.querySelector("div[class*='text-title-large']") || 
                    document.querySelector("h4[class*='text-label-1']") ||
                    document.querySelector("div[class*='text-lg']");
    if (titleEl) {
      const container = titleEl.closest("div");
      if (container) {
        const hasCheckmark = container.querySelector("svg[class*='green']") || 
                             container.querySelector("svg[class*='emerald']") ||
                             container.querySelector("path[fill='#00af9b']") ||
                             container.querySelector("path[fill='#2cbb5d']") ||
                             container.textContent.includes("✓") ||
                             container.textContent.includes("✔");
        if (hasCheckmark) return true;
      }
    }
  }
  return false;
}
