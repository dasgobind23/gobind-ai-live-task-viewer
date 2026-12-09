const form = document.querySelector("#taskForm");
const startButton = document.querySelector("#startButton");
const stopButton = document.querySelector("#stopButton");
const statusDot = document.querySelector("#healthDot");
const healthText = document.querySelector("#healthText");
const liveLabel = document.querySelector("#liveLabel");
const logList = document.querySelector("#activityLog");
const frame = document.querySelector("#browserFrame");
const placeholder = document.querySelector("#previewPlaceholder");
const openPreview = document.querySelector("#openPreview");
const historyList = document.querySelector("#historyList");

let currentTaskId = null;
let currentReader = null;
let stopRequested = false;
const HISTORY_KEY = "gobind-ai-task-history-v1";

function addEvent(type, detail = "") {
  const empty = logList.querySelector(".empty-log");
  if (empty) empty.remove();
  const li = document.createElement("li");
  const time = new Date().toLocaleTimeString();
  const safeType = document.createElement("strong");
  safeType.className = "event-type";
  safeType.textContent = type;
  const timeEl = document.createElement("span");
  timeEl.className = "event-time";
  timeEl.textContent = time;
  const detailEl = document.createElement("span");
  detailEl.className = "event-detail";
  detailEl.textContent = typeof detail === "string" ? detail : JSON.stringify(detail);
  li.append(timeEl, safeType, detailEl);
  logList.append(li);
  logList.scrollTop = logList.scrollHeight;
}

function setRunning(running) {
  startButton.disabled = running;
  stopButton.disabled = !running;
  liveLabel.textContent = running ? "RUNNING" : "IDLE";
  liveLabel.classList.toggle("running", running);
}

function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); }
  catch { return []; }
}

function saveHistory(item) {
  const items = [item, ...getHistory()].slice(0, 12);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  renderHistory();
}

function renderHistory() {
  const items = getHistory();
  historyList.replaceChildren();
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "empty-log";
    p.textContent = "No saved tasks on this device yet.";
    historyList.append(p);
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "history-item";
    const task = document.createElement("span");
    task.textContent = item.goal;
    const date = document.createElement("span");
    date.textContent = new Date(item.at).toLocaleString();
    row.append(task, date);
    historyList.append(row);
  }
}

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("Server unavailable");
    statusDot.className = "pulse ok";
    healthText.textContent = data.apiKeyConfigured ? "Server connected" : "API key needed";
    if (!data.apiKeyConfigured) statusDot.className = "pulse";
  } catch {
    statusDot.className = "pulse bad";
    healthText.textContent = "Server offline";
  }
}

function findPreviewUrl(payload) {
  if (!payload || typeof payload !== "object") return null;
  return payload.streaming_url || payload.streamingUrl ||
    payload.data?.streaming_url || payload.data?.streamingUrl ||
    payload.result?.streaming_url || payload.result?.streamingUrl || null;
}

function processPayload(payload, eventName = "EVENT") {
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); }
    catch { addEvent(eventName, payload); return; }
  }
  const type = payload?.type || payload?.event || eventName;
  addEvent(type, payload?.message || payload?.status || payload?.error || "");
  const previewUrl = findPreviewUrl(payload);
  if (previewUrl) {
    try {
      const parsed = new URL(previewUrl);
      if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("Unsupported preview URL");
      frame.src = parsed.toString();
      frame.hidden = false;
      placeholder.hidden = true;
      openPreview.href = parsed.toString();
      openPreview.hidden = false;
      addEvent("PREVIEW_READY", "Live preview URL received.");
    } catch {
      addEvent("PREVIEW_WARNING", "TinyFish returned a preview URL that could not be opened.");
    }
  }
  const normalized = String(type).toUpperCase();
  if (normalized.includes("COMPLETE")) {
    liveLabel.textContent = "COMPLETED";
    liveLabel.classList.remove("running");
  }
  if (normalized.includes("ERROR")) {
    liveLabel.textContent = "ERROR";
    liveLabel.classList.add("error");
  }
}

async function runTask(url, goal) {
  currentTaskId = crypto.randomUUID();
  stopRequested = false;
  frame.hidden = true;
  frame.removeAttribute("src");
  placeholder.hidden = false;
  openPreview.hidden = true;
  logList.replaceChildren();
  setRunning(true);
  addEvent("TASK_CREATED", goal);
  saveHistory({ goal, url, at: new Date().toISOString(), taskId: currentTaskId });

  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, goal, taskId: currentTaskId })
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || `Server error ${response.status}`);
    }
    if (!response.body) throw new Error("Streaming response is not available.");

    currentReader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await currentReader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        const eventLine = block.split("\n").find(line => line.startsWith("event:"));
        const dataLines = block.split("\n").filter(line => line.startsWith("data:"));
        if (!dataLines.length) continue;
        const eventName = eventLine ? eventLine.slice(6).trim() : "MESSAGE";
        const raw = dataLines.map(line => line.slice(5).trim()).join("\n");
        processPayload(raw, eventName);
      }
    }
    if (!stopRequested && liveLabel.textContent === "RUNNING") {
      liveLabel.textContent = "STREAM ENDED";
      liveLabel.classList.remove("running");
      addEvent("STREAM_ENDED", "The browser event stream ended.");
    }
  } catch (error) {
    if (!stopRequested) {
      liveLabel.textContent = "ERROR";
      liveLabel.classList.add("error");
      addEvent("TASK_ERROR", error.message);
    }
  } finally {
    currentReader = null;
    currentTaskId = null;
    setRunning(false);
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const url = document.querySelector("#targetUrl").value.trim();
  const goal = document.querySelector("#taskGoal").value.trim();
  if (!url || !goal) return;
  runTask(url, goal);
});

stopButton.addEventListener("click", async () => {
  if (!currentTaskId) return;
  stopRequested = true;
  const id = currentTaskId;
  addEvent("STOP_REQUESTED", "Asking the server to stop this run…");
  try {
    await fetch("/api/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId: id })
    });
  } catch { /* The stream may already have ended. */ }
  if (currentReader) await currentReader.cancel().catch(() => {});
  liveLabel.textContent = "STOPPED";
  liveLabel.classList.remove("running");
  setRunning(false);
});

document.querySelector("#clearLog").addEventListener("click", () => {
  logList.replaceChildren();
  const li = document.createElement("li");
  li.className = "empty-log";
  li.textContent = "Activity log cleared.";
  logList.append(li);
});

document.querySelector("#clearHistory").addEventListener("click", () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

checkHealth();
renderHistory();