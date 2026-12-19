// Worker 2: Lightweight off-main-thread PCM -> WAV encoder & text chunker (~1 MB RAM).

self.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type !== "encodeWav") return;
  try {
    const { id, samples, sampleRate = 24000 } = msg;
    const pcm = samples instanceof Float32Array ? samples : new Float32Array(samples);
    const numSamples = pcm.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    self.postMessage({ type: "wav", id, buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ type: "error", id: msg.id, error: err?.message || "WAV encode failed." });
  }
};
