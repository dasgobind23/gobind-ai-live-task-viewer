import express from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.TINYFISH_API_KEY;
const TINYFISH_ENDPOINT = "https://agent.tinyfish.ai/v1/automation/run-sse";
const activeRuns = new Map();

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, "../public");

app.use(express.json({ limit: "32kb" }));
app.use(express.static(publicDir));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "Gobind AI Live Task Viewer",
    apiKeyConfigured: Boolean(API_KEY)
  });
});

app.post("/api/run", async (req, res) => {
  if (!API_KEY) {
    return res.status(503).json({
      error: "TinyFish API key is not configured on the server."
    });
  }

  const { url, goal, taskId } = req.body || {};
  let target;
  try {
    target = new URL(String(url || ""));
  } catch {
    return res.status(400).json({ error: "Enter a valid website URL." });
  }

  if (!["http:", "https:"].includes(target.protocol)) {
    return res.status(400).json({ error: "Only HTTP and HTTPS URLs are supported." });
  }
  if (typeof goal !== "string" || !goal.trim() || goal.length > 5000) {
    return res.status(400).json({ error: "Enter a task description (maximum 5000 characters)." });
  }

  const id = typeof taskId === "string" && taskId.length < 100 ? taskId : randomUUID();
  if (activeRuns.has(id)) {
    return res.status(409).json({ error: "A task with this ID is already running." });
  }

  const controller = new AbortController();
  activeRuns.set(id, controller);

  req.on("close", () => {
    // The browser may close the stream intentionally; /api/stop performs cancellation.
  });

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event, data) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  try {
    send("viewer", { type: "CONNECTED", taskId: id, message: "Connecting to TinyFish…" });

    const upstream = await fetch(TINYFISH_ENDPOINT, {
      method: "POST",
      headers: {
        "X-API-Key": API_KEY,
        "Content-Type": "application/json",
        "Accept": "text/event-stream"
      },
      body: JSON.stringify({ url: target.toString(), goal: goal.trim() }),
      signal: controller.signal
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => "");
      send("viewer-error", {
        error: `TinyFish returned HTTP ${upstream.status}.`,
        detail: detail.slice(0, 1200)
      });
      return res.end();
    }

    if (!upstream.body) {
      send("viewer-error", { error: "TinyFish did not return a streaming response." });
      return res.end();
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (!res.writableEnded) res.write(chunk);
    }
    const tail = decoder.decode();
    if (tail && !res.writableEnded) res.write(tail);
    send("viewer", { type: "STREAM_CLOSED", taskId: id });
    res.end();
  } catch (error) {
    if (error?.name === "AbortError") {
      send("viewer", { type: "STOPPED", taskId: id, message: "Task stopped." });
    } else {
      send("viewer-error", { error: error?.message || "Unable to run TinyFish task." });
    }
    if (!res.writableEnded) res.end();
  } finally {
    activeRuns.delete(id);
  }
});

app.post("/api/stop", (req, res) => {
  const id = req.body?.taskId;
  const controller = activeRuns.get(id);
  if (!controller) {
    return res.status(404).json({ error: "No active task found for that ID." });
  }
  controller.abort();
  res.json({ ok: true, taskId: id, status: "stop_requested" });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Gobind AI Live Task Viewer listening on port ${PORT}`);
});