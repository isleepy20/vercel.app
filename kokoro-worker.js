// Worker 1: Dedicated serialized Kokoro-82M synthesis worker.
// Runs strictly ONE ONNX inference at a time to eliminate mobile RAM/WASM crashes.

let tts = null;
let loadPromise = null;
let activeId = null;
let busy = false;
let queue = [];
let generationEpoch = 0;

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

    let sawNetworkBytes = false;
    const t0 = Date.now();
    tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      dtype: "q4",
      device: "wasm",
      progress_callback: (p) => {
        if (p && p.status === "progress" && p.total > 0) {
          sawNetworkBytes = true;
          const pct = Math.min(99, Math.round((p.loaded / p.total) * 100));
          self.postMessage({ type: "progress", pct, text: `Downloading Kokoro: ${pct}%` });
        }
      }
    });
    const elapsedMs = Date.now() - t0;
    const cached = !sawNetworkBytes || elapsedMs < 2500;
    self.postMessage({ type: "ready", cached });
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
  if (busy || queue.length === 0) return;
  busy = true;
  const job = queue.shift();

  try {
    const engine = await ensureLoaded();
    if (job.epoch !== generationEpoch) {
      self.postMessage({ type: "cancelled", id: job.id });
      return;
    }
    const result = await engine.generate(job.text, { voice: job.voice || "af_heart" });
    if (job.epoch !== generationEpoch) {
      self.postMessage({ type: "cancelled", id: job.id });
      return;
    }
    const raw = result?.audio;
    if (!raw || !raw.length) throw new Error("Kokoro returned empty audio.");
    // Clean standalone Float32Array copy so byteOffset is always 0 when encoded to WAV
    const samples = Float32Array.from(raw);
    let maxAmp = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > maxAmp) maxAmp = a;
    }
    if (maxAmp < 0.0005) throw new Error("Kokoro returned silent audio.");
    const sampleRate = result.sampling_rate || 24000;
    self.postMessage({ type: "pcm", id: job.id, voice: job.voice, samples, sampleRate, duration: samples.length / sampleRate }, [samples.buffer]);
  } catch (err) {
    self.postMessage({ type: "error", id: job.id, error: err?.message || "Kokoro synthesis error." });
  } finally {
    busy = false;
    if (queue.length > 0) setTimeout(processQueue, 4);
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
    generationEpoch += 1;
    queue.forEach((j) => self.postMessage({ type: "cancelled", id: j.id }));
    queue = [];
    return;
  }
  if (msg.type === "generate") {
    queue.push({ id: msg.id, text: msg.text, voice: msg.voice, epoch: msg.epoch ?? generationEpoch });
    processQueue();
  }
};
