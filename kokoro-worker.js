// Dedicated background Web Worker for Kokoro-82M neural TTS.
// Runs download, WASM compile, and speech synthesis OFF the main thread so the UI never freezes!

let tts = null;
let loading = false;

async function loadModel() {
  if (tts) {
    self.postMessage({ type: "ready" });
    return;
  }
  if (loading) return;
  loading = true;

  try {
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
  } catch (err) {
    self.postMessage({ type: "error", error: err?.message || "Failed to load Kokoro model." });
  } finally {
    loading = false;
  }
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "load") {
    await loadModel();
    return;
  }
  if (msg.type === "generate") {
    try {
      if (!tts) await loadModel();
      if (!tts) throw new Error("Kokoro model is not loaded yet.");
      const { id, text, voice } = msg;
      const result = await tts.generate(text, { voice: voice || "af_heart" });
      const samples = result.audio instanceof Float32Array ? result.audio : new Float32Array(result.audio);
      const sampleRate = result.sampling_rate || 24000;
      self.postMessage({ type: "audio", id, samples, sampleRate }, [samples.buffer]);
    } catch (err) {
      self.postMessage({ type: "error", id: msg.id, error: err?.message || "Kokoro synthesis failed." });
    }
  }
};
