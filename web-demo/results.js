const API_BASE = "https://novasearch-gateway.onrender.com";
const navEntry = performance.getEntriesByType("navigation")[0];
if (navEntry && navEntry.type === "reload" && window.location.search) {
  window.location.replace("index.html");
}
const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
const suggestionsBox = document.getElementById("suggestions");
const cameraBtn = document.getElementById("cameraBtn");
const imageInput = document.getElementById("imageInput");
const micBtn = document.getElementById("micBtn");
const metaDiv = document.getElementById("meta");
const ragBox = document.getElementById("ragBox");
const resultsDiv = document.getElementById("results");
const aiModeBtn = document.getElementById("aiModeBtn");

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode") || "web";
const initialQuery = params.get("q") || "";
searchInput.value = initialQuery;

window.addEventListener("pageshow", () => {
  const p = new URLSearchParams(window.location.search);
  if (!p.get("q")) {
    searchInput.value = "";
  }
});

let debounceTimer = null;

function saveSearchTimestamp(q) {
  try {
    const map = JSON.parse(localStorage.getItem("ns_history_times") || "{}");
    map[q.toLowerCase()] = Date.now();
    localStorage.setItem("ns_history_times", JSON.stringify(map));
  } catch {}
}

function getRelativeTime(query, itemTimestamp) {
  let ts = itemTimestamp ? new Date(itemTimestamp).getTime() : null;
  if (!ts || Number.isNaN(ts)) {
    try {
      const map = JSON.parse(localStorage.getItem("ns_history_times") || "{}");
      ts = map[query.toLowerCase()] || null;
    } catch { ts = null; }
  }
  if (!ts) return "Recently";

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  return `${diffMo}mo ago`;
}

function goToQuery(q) {
  const clean = q.trim();
  if (!clean) return;
  saveSearchTimestamp(clean);
  window.location.href = `index.html?q=${encodeURIComponent(clean)}`;
}

function hideSuggestions() {
  suggestionsBox.classList.remove("active");
  suggestionsBox.innerHTML = "";
}

const HISTORY_ICON_SVG = `
  <svg class="sug-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
    <path d="M3 3v5h5"/>
    <path d="M12 7v5l3 2"/>
  </svg>`;

const SEARCH_ICON_SVG = `
  <svg class="sug-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="11" cy="11" r="7"/>
    <path d="m20 20-3.5-3.5"/>
  </svg>`;

function renderSuggestions(items) {
  if (!items || !items.length) return hideSuggestions();
  suggestionsBox.innerHTML = "";
  items.forEach((item) => {
    const div = document.createElement("div");
    div.className = "suggestion-item";
    const isHist = item.source === "history";
    const timeLabel = isHist
      ? `<span class="time-ago-text">${getRelativeTime(item.query, item.timestamp || item.last_searched)}</span>`
      : "";

    div.innerHTML = `
      <span class="suggestion-left">
        ${isHist ? HISTORY_ICON_SVG : SEARCH_ICON_SVG}
        <span>${item.query}</span>
      </span>
      ${timeLabel}
    `;
    div.addEventListener("mousedown", (e) => {
      e.preventDefault();
      goToQuery(item.query);
    });
    suggestionsBox.appendChild(div);
  });
  suggestionsBox.classList.add("active");
}

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim();
  clearTimeout(debounceTimer);
  if (!q) return hideSuggestions();
  debounceTimer = setTimeout(async () => {
    try {
      const r = await fetch(`${API_BASE}/autocomplete?q=${encodeURIComponent(q)}`);
      if (!r.ok) return;
      const d = await r.json();
      renderSuggestions(d.suggestions || []);
    } catch { hideSuggestions(); }
  }, 150);
});

searchInput.addEventListener("blur", () => setTimeout(hideSuggestions, 120));
searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  hideSuggestions();
  goToQuery(searchInput.value);
});

// 1. Image Upload (Leftmost)
cameraBtn.addEventListener("click", () => imageInput.click());
imageInput.addEventListener("change", async () => {
  const file = imageInput.files[0];
  if (!file) return;
  metaDiv.textContent = "Uploading & scanning image...";
  resultsDiv.innerHTML = "";
  const formData = new FormData();
  formData.append("file", file);
  try {
    const resp = await fetch(`${API_BASE}/search-image`, { method: "POST", body: formData });
    const data = await resp.json();
    renderImageResults(data);
  } catch {
    metaDiv.textContent = "Error uploading image to NovaSearch backend.";
  } finally {
    imageInput.value = "";
  }
});

// 2. Voice Search (Rightmost)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  const recognition = new SpeechRecognition();
  recognition.lang = "en-IN";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  let isListening = false;

  micBtn.addEventListener("click", () => {
    if (isListening) {
      recognition.stop();
      return;
    }
    try {
      recognition.start();
    } catch {
      // Ignore if already started
    }
  });

  recognition.onstart = () => {
    isListening = true;
    micBtn.classList.add("listening");
    metaDiv.textContent = "Listening... bolo!";
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    searchInput.value = transcript;
    goToQuery(transcript);
  };

  recognition.onerror = () => {
    isListening = false;
    micBtn.classList.remove("listening");
    metaDiv.textContent = "Voice error: Mic permission allow karo.";
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.classList.remove("listening");
  };
}

function renderImageResults(data) {
  const meta = data.meta || {};
  const hex = meta.dominant_color || "#38bdf8";
  metaDiv.innerHTML = `
    <span>Found ${data.count || 0} image results for "${data.query || "image"}"</span>
    ${meta.width ? `<span>• ${meta.width}×${meta.height}px</span>` : ""}
    <span class="color-pill"><span class="color-dot" style="background:${hex};"></span>${hex}</span>
  `;

  const grid = document.createElement("div");
  grid.className = "image-grid";
  (data.results || []).forEach((r) => {
    const card = document.createElement("div");
    card.className = "img-card";
    card.innerHTML = `
      <a href="${r.url || r.image}" target="_blank" rel="noopener noreferrer">
        <img src="${r.image}" alt="${r.title}" loading="lazy" />
      </a>
      <div class="img-card-body">
        <a class="img-card-title" href="${r.url || r.image}" target="_blank" rel="noopener noreferrer">${r.title}</a>
        <div class="img-card-foot">
          <span>${r.source || "Web"}</span>
          <span class="badge ${r.level || "UNKNOWN"}">${r.level || "UNKNOWN"} • ${r.risk_percent ?? 0}%</span>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
  ragBox.innerHTML = "";
  resultsDiv.innerHTML = "";
  resultsDiv.appendChild(grid);
}


async function loadRagSummary(q) {
  if (!q) return;
  ragBox.innerHTML = `<div class="rag-card"><div class="rag-title">✨ AI Summary • Generating...</div></div>`;
  try {
    const resp = await fetch(`${API_BASE}/rag-summary?q=${encodeURIComponent(q)}`);
    if (!resp.ok) throw new Error("RAG failed");
    const data = await resp.json();
    if (!data.summary) {
      ragBox.innerHTML = "";
      return;
    }
    const pills = (data.sources || []).slice(0, 4).map(
      (s) => `<a class="rag-src-pill" href="${s.url}" target="_blank" rel="noopener noreferrer">[${s.id}] ${(s.title || "Source").slice(0, 32)}</a>`
    ).join("");
    ragBox.innerHTML = `
      <div class="rag-card">
        <div class="rag-header">
          <span class="rag-title">✨ AI Summary</span>
          <span class="rag-badge">${data.mode || "local-tfidf-rag"}</span>
        </div>
        <div class="rag-text">${data.summary}</div>
        <div class="rag-sources">${pills}</div>
      </div>
    `;
  } catch {
    ragBox.innerHTML = "";
  }
}


function triggerDangerWebhook(query, results) {
  const dangerous = (results || []).filter((r) => r.level === "DANGER");
  if (!dangerous.length) return;
  if (!chrome.identity || !chrome.identity.getProfileUserInfo) return;

  chrome.identity.getProfileUserInfo({ accountStatus: "ANY" }, (info) => {
    const email = info && info.email ? info.email : "";
    if (!email) return;
    dangerous.slice(0, 2).forEach((item) => {
      fetch(`${API_BASE}/alert-webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          query,
          url: item.url,
          risk_percent: item.risk_percent || 0
        })
      }).catch(() => {});
    });
  });
}

async function checkSemanticHistory(q) {
  try {
    const r = await fetch(`${API_BASE}/semantic-history?q=${encodeURIComponent(q)}`);
    if (!r.ok) return;
    const d = await r.json();
    const matches = (d.matches || []).filter((m) => m.query.toLowerCase() !== q.toLowerCase());
    if (!matches.length) return;
    const bar = document.createElement("div");
    bar.style.cssText = "font-size:12px;color:#94a3b8;margin-bottom:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    bar.innerHTML = `<span>Related history:</span>` + matches.slice(0, 3).map(
      (m) => `<a href="index.html?q=${encodeURIComponent(m.query)}" style="color:#7dd3fc;background:#1e293b;border:1px solid #334155;padding:2px 9px;border-radius:999px;text-decoration:none;">${m.query}</a>`
    ).join("");
    resultsDiv.prepend(bar);
  } catch {}
}


function isDirectUrl(input) {
  const s = (input || "").trim();
  if (!s || /[\s\[\]()<>]/.test(s)) return false;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : "http://" + s);
    return u.hostname.includes(".");
  } catch {
    return false;
  }
}

function showFraudWarningScreen(targetUrl, riskPercent, level) {
  const isDanger = level === "DANGER";
  const accentColor = isDanger ? "#f43f5e" : "#f59e0b";
  const accentSoft = isDanger ? "rgba(244, 63, 94, 0.12)" : "rgba(245, 158, 11, 0.12)";
  const accentBorder = isDanger ? "rgba(244, 63, 94, 0.35)" : "rgba(245, 158, 11, 0.35)";
  const accentGlow = isDanger ? "rgba(244, 63, 94, 0.22)" : "rgba(245, 158, 11, 0.18)";
  const riskScore = Math.min(100, Math.max(0, Number(riskPercent) || 0));

  const hostname = (() => {
    try { return new URL(targetUrl).hostname; } catch { return targetUrl; }
  })();

  document.body.innerHTML = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
      
      body {
        min-height: 100vh;
        background-color: #080d1a;
        background-image:
          radial-gradient(ellipse 65% 55% at 50% 10%, ${accentGlow}, transparent 70%),
          radial-gradient(ellipse 45% 45% at 85% 85%, rgba(14, 165, 233, 0.08), transparent 75%);
        color: #f8fafc;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 36px 48px;
        overflow-x: hidden;
      }

      /* Top Header */
      .ns-shield-header {
        display: flex;
        align-items: center;
        gap: 10px;
        user-select: none;
      }
      .ns-shield-ring {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: rgba(15, 23, 42, 0.7);
        border: 1.5px solid rgba(14, 165, 233, 0.35);
        box-shadow: 0 0 12px rgba(14, 165, 233, 0.2);
      }
      .ns-shield-icon {
        width: 22px;
        height: 22px;
      }
      .ns-brand-title {
        font-size: 19px;
        font-weight: 800;
        letter-spacing: 0.3px;
        color: #ffffff;
      }
      .ns-badge-protected {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.6px;
        text-transform: uppercase;
        color: #38bdf8;
        background: rgba(56, 189, 248, 0.12);
        border: 1px solid rgba(56, 189, 248, 0.3);
        padding: 3px 9px;
        border-radius: 999px;
        margin-left: 6px;
      }

      /* Center Content */
      .ns-center-container {
        max-width: 680px;
        width: 100%;
        margin: auto;
        padding: 24px 0;
      }

      /* Glowing Danger/Warning Triangle */
      .ns-hazard-icon-wrapper {
        display: flex;
        justify-content: center;
        margin-bottom: 28px;
      }
      .ns-hazard-icon {
        width: 80px;
        height: 80px;
        color: ${accentColor};
        filter: drop-shadow(0 0 24px ${accentGlow}) drop-shadow(0 0 12px ${accentColor}44);
        animation: pulseHazard 3s ease-in-out infinite;
      }
      @keyframes pulseHazard {
        0%, 100% { transform: scale(1); filter: drop-shadow(0 0 24px ${accentGlow}); }
        50% { transform: scale(1.03); filter: drop-shadow(0 0 32px ${accentColor}66); }
      }

      /* Warning Heading */
      .ns-warning-heading {
        font-size: 32px;
        font-weight: 700;
        color: #f8fafc;
        text-align: center;
        margin-bottom: 16px;
        letter-spacing: -0.5px;
      }

      /* Warning Paragraph */
      .ns-warning-desc {
        font-size: 15px;
        line-height: 1.6;
        color: #cbd5e1;
        text-align: center;
        margin-bottom: 14px;
      }
      .ns-highlight-host {
        font-weight: 700;
        color: #f8fafc;
        background: rgba(255, 255, 255, 0.06);
        padding: 1px 6px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        word-break: break-all;
      }

      /* Error Code / Diagnostic */
      .ns-diagnostic-code {
        font-size: 12px;
        color: #94a3b8;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        text-align: center;
        margin-bottom: 26px;
        user-select: text;
      }

      /* Enhanced Protection Banner */
      .ns-protection-banner {
        display: flex;
        align-items: center;
        gap: 14px;
        background: rgba(15, 23, 42, 0.55);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid ${accentBorder};
        border-radius: 14px;
        padding: 16px 20px;
        margin-bottom: 30px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
      }
      .ns-banner-icon {
        flex-shrink: 0;
        width: 24px;
        height: 24px;
        color: ${accentColor};
      }
      .ns-banner-text {
        font-size: 13.5px;
        line-height: 1.45;
        color: #cbd5e1;
      }

      /* Advanced Section Drawer */
      .ns-advanced-drawer {
        display: none;
        background: rgba(8, 13, 26, 0.6);
        border: 1px solid rgba(148, 163, 184, 0.15);
        border-radius: 12px;
        padding: 18px;
        margin-bottom: 24px;
        animation: slideDown 0.2s ease-out;
      }
      @keyframes slideDown {
        from { opacity: 0; transform: translateY(-8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .ns-advanced-title {
        font-size: 13px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #94a3b8;
        margin-bottom: 8px;
      }
      .ns-advanced-details {
        font-size: 13px;
        line-height: 1.55;
        color: #94a3b8;
        margin-bottom: 12px;
      }
      .ns-continue-link {
        font-size: 13px;
        color: #f43f5e;
        text-decoration: underline;
        cursor: pointer;
        opacity: 0.85;
        transition: opacity 0.15s ease;
      }
      .ns-continue-link:hover {
        opacity: 1;
      }

      /* Bottom Navigation Bar */
      .ns-bottom-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        max-width: 680px;
        width: 100%;
        margin: 0 auto;
        padding-top: 16px;
      }

      /* Buttons */
      .ns-btn-advanced {
        background: transparent;
        color: #94a3b8;
        border: 1.5px solid rgba(148, 163, 184, 0.3);
        border-radius: 999px;
        padding: 10px 22px;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }
      .ns-btn-advanced:hover,
      .ns-btn-advanced.active {
        background: rgba(148, 163, 184, 0.12);
        color: #f8fafc;
        border-color: rgba(148, 163, 184, 0.5);
      }

      .ns-btn-safe {
        background: linear-gradient(135deg, #0ea5e9, #0284c7);
        color: #ffffff;
        border: none;
        border-radius: 999px;
        padding: 11px 26px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(14, 165, 233, 0.35);
        transition: transform 0.15s ease, filter 0.2s ease, box-shadow 0.2s ease;
      }
      .ns-btn-safe:hover {
        transform: translateY(-1px);
        filter: brightness(1.08);
        box-shadow: 0 6px 18px rgba(14, 165, 233, 0.45);
      }
    </style>

    <!-- Header -->
    <header class="ns-shield-header">
      <div class="ns-shield-ring">
        <svg class="ns-shield-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="10.5" cy="10.5" r="7" stroke="#ffffff" stroke-width="2.2"/>
          <path d="M16 16L21 21" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>
          <path d="M10.5 6.5L11.6 9.4L14.5 10.5L11.6 11.6L10.5 14.5L9.4 11.6L6.5 10.5L9.4 9.4L10.5 6.5Z" fill="#ffffff"/>
        </svg>
      </div>
      <span class="ns-brand-title">NOVAsearch Shield</span>
      <span class="ns-badge-protected">PROTECTED</span>
    </header>

    <!-- Main Warning Content -->
    <main class="ns-center-container">
      <div class="ns-hazard-icon-wrapper">
        <svg class="ns-hazard-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
          <line x1="12" y1="9" x2="12" y2="13"/>
          <line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      </div>

      <h1 class="ns-warning-heading">Deceptive site ahead</h1>

      <p class="ns-warning-desc">
        Attackers on <span class="ns-highlight-host">${hostname}</span> might be trying to steal your information (for example, passwords, messages, or credit cards). NOVAsearch AI detected high threat indicators on this domain.
      </p>

      <div class="ns-diagnostic-code">
        NOVA_SHIELD::ERR_HIGH_FRAUD_RISK_DETECTED (XGBoost Risk Score: ${riskScore}% • ${level})
      </div>

      <!-- Enhanced Protection Card -->
      <div class="ns-protection-banner">
        <svg class="ns-banner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <path d="m9 11 2 2 4-4"/>
        </svg>
        <div class="ns-banner-text">
          Enable real-time AI scanning to get NOVAsearch's highest level of threat protection against phishing and cyber fraud.
        </div>
      </div>

      <!-- Advanced Drawer (hidden by default) -->
      <div id="nsAdvancedDrawer" class="ns-advanced-drawer">
        <div class="ns-advanced-title">Security Breakdown</div>
        <p class="ns-advanced-details">
          This site was flagged by NovaSearch AI's real-time risk classification model (XGBoost) due to suspicious domain age, deceptive pattern matches, and unverified credentials. Visiting this site could compromise your security.
        </p>
        <span id="nsContinueAnyway" class="ns-continue-link">Proceed to ${hostname} (unsafe)</span>
      </div>
    </main>

    <!-- Bottom Action Bar -->
    <footer class="ns-bottom-bar">
      <button id="nsBtnAdvanced" class="ns-btn-advanced">Advanced</button>
      <button id="nsBtnSafe" class="ns-btn-safe">Go back to safety</button>
    </footer>
  `;

  // Actions & Event Handlers
  const btnAdvanced = document.getElementById("nsBtnAdvanced");
  const drawer = document.getElementById("nsAdvancedDrawer");
  const btnSafe = document.getElementById("nsBtnSafe");
  const linkContinue = document.getElementById("nsContinueAnyway");

  btnAdvanced.addEventListener("click", () => {
    const isVisible = drawer.style.display === "block";
    drawer.style.display = isVisible ? "none" : "block";
    btnAdvanced.classList.toggle("active", !isVisible);
  });

  btnSafe.addEventListener("click", () => {
    history.back();
  });

  linkContinue.addEventListener("click", () => {
    window.location.href = targetUrl;
  });
}

async function handleDirectUrlCheck(rawInput) {
  const targetUrl = /^https?:\/\//i.test(rawInput) ? rawInput : "http://" + rawInput;
  try {
    const r = await fetch(`${API_BASE}/scan-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: targetUrl })
    });
    const d = await r.json();
    const level = d.level || "SAFE";
    const risk = d.risk_percent || 0;
    if (level === "DANGER" || level === "WARNING") {
      if (typeof triggerDangerWebhook === "function") {
        triggerDangerWebhook(rawInput, [{ url: targetUrl, level: "DANGER", risk_percent: risk }]);
      }
      showFraudWarningScreen(targetUrl, risk, level);
    } else {
      window.location.href = targetUrl;
    }
  } catch {
    window.location.href = targetUrl;
  }
}

async function runSearch(q) {
  if (isDirectUrl(q)) { await handleDirectUrlCheck(q); return; }
  if (!q) return;

  metaDiv.textContent = `Searching for "${q}"...`;
  ragBox.innerHTML = "";
  ragBox.style.display = "none";
  if (aiModeBtn) aiModeBtn.classList.remove("active");

  // 1. Center rotating magnifying glass loader
  showLoadingState(resultsDiv, `Searching for "${q}"...`);

  // 2. Offline check
  if (!navigator.onLine) {
    metaDiv.textContent = "Offline";
    return showErrorState(resultsDiv, "network", () => runSearch(q));
  }

  const t0 = performance.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000); // 45s timeout
  // resultsDiv.innerHTML = "";
  // triggerDangerWebhook(q, data.results || []);
  // checkSemanticHistory(q);

  try {
    const resp = await fetch(`${API_BASE}/search?q=${encodeURIComponent(q)}`, {
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (resp.status >= 500) {
      metaDiv.textContent = "Server error";
      return showErrorState(resultsDiv, "server", () => runSearch(q));
    }
    if (!resp.ok) throw new Error("Request failed");

    const data = await resp.json();
    const secs = ((performance.now() - t0) / 1000).toFixed(2);
    const cacheTag = data.cached ? " • Cached ⚡" : "";
    metaDiv.textContent = `Found ${data.count} results for "${q}" in ${secs}s • Secured by XGBoost ML${cacheTag}`;

    resultsDiv.innerHTML = "";
    // triggerDangerWebhook(q, data.results || []);
    checkSemanticHistory(q);
    (data.results || []).forEach((r) => {
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `
        <div class="card-top">
          <a href="${r.url}" target="_blank" rel="noopener noreferrer">${r.title}</a>
          <span class="badge ${r.level}">${r.level} • ${r.risk_percent}%</span>
        </div>
        <div class="url">${r.url}</div>
        <div class="snippet">${r.snippet}</div>
      `;
      resultsDiv.appendChild(card);
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === "AbortError") {
      metaDiv.textContent = "Request timed out";
      showErrorState(resultsDiv, "timeout", () => runSearch(q));
    } else if (!navigator.onLine) {
      metaDiv.textContent = "Offline";
      showErrorState(resultsDiv, "network", () => runSearch(q));
    } else {
      metaDiv.textContent = "Backend unreachable";
      showErrorState(resultsDiv, "server", () => runSearch(q));
    }
  }
}

let ragTypingTimer = null;

function typeWriterInto(element, fullText, cardEl, speed = 16) {
  if (ragTypingTimer) clearInterval(ragTypingTimer);
  element.textContent = "";
  const cursor = document.createElement("span");
  cursor.className = "typing-cursor";
  element.appendChild(cursor);

  if (cardEl) cardEl.classList.add("typing-active");

  let i = 0;
  ragTypingTimer = setInterval(() => {
    if (i < fullText.length) {
      cursor.insertAdjacentText("beforebegin", fullText.charAt(i));
      i++;
    } else {
      clearInterval(ragTypingTimer);
      ragTypingTimer = null;
      cursor.remove();
      if (cardEl) cardEl.classList.remove("typing-active");
    }
  }, speed);
}

if (aiModeBtn) {
  aiModeBtn.addEventListener("click", async () => {
    const q = searchInput.value.trim();
    if (!ragBox || !q) return;

    ragBox.style.display = "block";
    aiModeBtn.classList.add("active");
    ragBox.scrollIntoView({ behavior: "smooth", block: "nearest" });

    await loadRagSummary(q);

    const card = ragBox.querySelector(".rag-card");
    const textEl = ragBox.querySelector(".rag-text");
    if (card && textEl) {
      const fullText = textEl.textContent.trim();
      if (fullText) {
        typeWriterInto(textEl, fullText, card, 16);
      }
    }
  });
}

if (mode === "image") {
  try {
    const saved = JSON.parse(localStorage.getItem("lastImageSearch") || "null");
    if (saved) renderImageResults(saved);
    else runSearch(initialQuery);
  } catch {
    runSearch(initialQuery);
  }
} else {
  runSearch(initialQuery);
}


// 1. Show Center Rotating Magnifying Glass Loader
function showLoadingState(container, message = "Searching securely...") {
  container.innerHTML = `
    <div class="ns-state-box">
      <div class="ns-loader-wrap">
        <svg class="ns-loader-svg" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="10.5" cy="10.5" r="6.8" stroke="#38bdf8" stroke-width="2.1"/>
          <path d="M15.8 15.8L21 21" stroke="#34d399" stroke-width="2.4" stroke-linecap="round"/>
          <path d="M10.5 6.8L11.5 9.5L14.2 10.5L11.5 11.5L10.5 14.2L9.5 11.5L6.8 10.5L9.5 9.5L10.5 6.8Z" fill="#ffffff"/>
        </svg>
      </div>
      <div class="ns-loader-text">${message}</div>
    </div>
  `;
}

// 2. Replace Loader with Clear Network / Server Load Error
function showErrorState(container, type, onRetry) {
  const isNetwork = type === "network";
  const isTimeout = type === "timeout";

  const title = isNetwork
    ? "No Internet Connection"
    : isTimeout
      ? "Network Too Slow"
      : "Server Under Heavy Load";

  const desc = isNetwork
    ? "Your internet connection appears offline. Please check your Wi-Fi or mobile data and try again."
    : isTimeout
      ? "The request took too long to respond due to slow connectivity. Please try again."
      : "NovaSearch AI backend is currently busy or unreachable. Please retry in a moment.";

  container.innerHTML = `
    <div class="ns-state-box">
      <div class="ns-error-icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          ${
            isNetwork || isTimeout
              ? `<path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><line x1="2" y1="2" x2="22" y2="22"/>`
              : `<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>`
          }
        </svg>
      </div>
      <div class="ns-error-title">${title}</div>
      <div class="ns-error-desc">${desc}</div>
      <button id="nsRetryBtn" class="ns-retry-btn">Retry</button>
    </div>
  `;

  const retryBtn = document.getElementById("nsRetryBtn");
  if (retryBtn && typeof onRetry === "function") {
    retryBtn.onclick = onRetry;
  }
}