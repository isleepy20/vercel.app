// Worker 1: Dedicated serialized Kokoro-82M synthesis worker.
// Runs strictly ONE ONNX inference at a time to eliminate mobile RAM/WASM crashes.

let tts = null;
let loadPromise = null;
let activeId = null;
let busy = false;
let latestJob = null;

async function ensureLoaded() {
  if (tts) {
    self.postMessage({ type: "ready" });
    return tts;
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    self.postMessage({ type: "progress", text: "Loading Kokoro runtime…" });
    let mod;
    try {
      mod = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm");
    } catch {
      mod = await import("https://esm.sh/kokoro-js@1.2.1?bundle");
    }
    const { KokoroTTS } = mod;
    if (!KokoroTTS) throw new Error("KokoroTTS export missing.");

    tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p) => {
        if (p && p.status === "progress" && p.total > 0) {
          const pct = Math.min(99, Math.round((p.loaded / p.total) * 100));
          self.postMessage({ type: "progress", pct, text: `Downloading Kokoro: ${pct}%` });
        }
      }
    });
    self.postMessage({ type: "ready" });
    return tts;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

async function processQueue() {
  if (busy || !latestJob) return;
  busy = true;
  const job = latestJob;
  latestJob = null;
  activeId = job.id;

  try {
    const engine = await ensureLoaded();
    // If user already picked a newer voice/text while loading, skip stale job!
    if (latestJob) return;
    const result = await engine.generate(job.text, { voice: job.voice || "af_heart" });
    const samples = result.audio instanceof Float32Array ? result.audio : new Float32Array(result.audio);
    const sampleRate = result.sampling_rate || 24000;
    self.postMessage({ type: "pcm", id: job.id, voice: job.voice, samples, sampleRate }, [samples.buffer]);
  } catch (err) {
    self.postMessage({ type: "error", id: job.id, error: err?.message || "Kokoro synthesis error." });
  } finally {
    activeId = null;
    busy = false;
    if (latestJob) setTimeout(processQueue, 16);
  }
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "load") {
    try { await ensureLoaded(); } catch (err) {
      self.postMessage({ type: "error", error: err?.message || "Failed to load Kokoro." });
    }
    return;
  }
  if (msg.type === "cancel") {
    latestJob = null;
    return;
  }
  if (msg.type === "generate") {
    // Replace any queued stale job with only the newest request (never runs 2 ONNX calls concurrently!)
    if (latestJob) {
      self.postMessage({ type: "cancelled", id: latestJob.id });
    }
    latestJob = { id: msg.id, text: msg.text, voice: msg.voice };
    processQueue();
  }
};
