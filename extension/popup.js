const API_BASE = "https://novasearch-ml-service.onrender.com";
const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
const suggestionsBox = document.getElementById("suggestions");
const cameraBtn = document.getElementById("cameraBtn");
const imageInput = document.getElementById("imageInput");
const micBtn = document.getElementById("micBtn");
const statusDiv = document.getElementById("status");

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

function openResults(query) {
  const clean = query.trim();
  if (!clean) return;
  saveSearchTimestamp(clean);
  chrome.tabs.create({
    url: chrome.runtime.getURL(`results.html?q=${encodeURIComponent(clean)}`)
  });
}

function hideSuggestions() {
  suggestionsBox.classList.remove("active");
  suggestionsBox.innerHTML = "";
}

const HISTORY_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:#94a3b8;flex-shrink:0;">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
    <path d="M3 3v5h5"/>
    <path d="M12 7v5l3 2"/>
  </svg>`;

const SEARCH_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:#94a3b8;flex-shrink:0;">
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
      ? `<span class="src-tag">${getRelativeTime(item.query, item.timestamp || item.last_searched)}</span>`
      : "";

    div.innerHTML = `
      <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        ${isHist ? HISTORY_ICON_SVG : SEARCH_ICON_SVG}
        <span>${item.query}</span>
      </span>
      ${timeLabel}
    `;
    div.addEventListener("mousedown", (e) => {
      e.preventDefault();
      openResults(item.query);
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
  openResults(searchInput.value);
});

// 1. Image Upload Search (Leftmost)
cameraBtn.addEventListener("click", () => imageInput.click());

imageInput.addEventListener("change", async () => {
  const file = imageInput.files[0];
  if (!file) return;

  statusDiv.textContent = "Uploading & scanning image...";
  const formData = new FormData();
  formData.append("file", file);

  try {
    const resp = await fetch(`${API_BASE}/search-image`, {
      method: "POST",
      body: formData
    });
    if (!resp.ok) throw new Error("Upload failed");
    const data = await resp.json();

    chrome.storage.local.set({ lastImageSearch: data }, () => {
      chrome.tabs.create({
        url: chrome.runtime.getURL(`results.html?mode=image&q=${encodeURIComponent(data.query || "image")}`)
      });
    });
  } catch (err) {
    statusDiv.textContent = "Error: Backend reachable nahi hai ya rebuild chal raha hai.";
  } finally {
    imageInput.value = "";
  }
});

// 2. Voice Search (Rightmost - Safe Toggle)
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
    statusDiv.textContent = "Listening... bolo!";
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    searchInput.value = transcript;
    statusDiv.textContent = `Heard: "${transcript}"`;
    openResults(transcript);
  };

  recognition.onerror = () => {
    isListening = false;
    micBtn.classList.remove("listening");
    statusDiv.textContent = "Voice error: Mic permission allow karo.";
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.classList.remove("listening");
  };
} else {
  micBtn.addEventListener("click", () => {
    statusDiv.textContent = "Speech recognition is browser mein supported nahi hai.";
  });
}