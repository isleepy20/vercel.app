import { VTuberStage } from "./avatar.js";
import { detectGestureFromText, gestureFromMood, pickTalkGesture } from "./animations.js";

const KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "biboo_ai_settings_v27",
  memories: "candid_ai_memories_v1",
  appearance: "biboo_ai_appearance_v27",
  savedOutfits: "biboo_saved_outfits_v27"
};

const DEFAULT_SETTINGS = {
  name: "Kasey",
  preset: "vtuber",
  speechEnabled: true,
  ttsVoice: "Kore",
  voiceMode: "auto",
  kokoroVoice: "af_heart",
  deviceVoice: "",
  contextNotes: ""
};

const DEFAULT_APPEARANCE = {
  wallpaper: "sunset",
  brightness: 1.0,
  hairLift: 0.0,
  hairBack: 0.08,
  hairSide: 0.0,
  physicsEnabled: false,
  physicsBounce: 0.0,
  physicsWind: 0.0,
  outfitTint: "#ffffff",
  parts: {},
  bgBlur: 0,
  bgDim: 10
};

const WARDROBE_ITEMS = [
  { key: "shirt", name: "Sleep Shirt", icon: "👕", locked: true },
  { key: "shorts", name: "Shorts", icon: "🩳" },
  { key: "shoes", name: "Slippers", icon: "🥿" },
  { key: "socks", name: "Socks", icon: "🧦" },
  { key: "wings", name: "Wings", icon: "🪽" },
  { key: "headphones", name: "Headphones", icon: "🎧" },
  { key: "mask", name: "Sleep Mask", icon: "😴" },
  { key: "gems", name: "Gems", icon: "💎" },
  { key: "jewelry", name: "Jewelry", icon: "📿" }
];

const load = (k, f) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : f; } catch { return f; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const state = {
  messages: load(KEYS.messages, []),
  settings: { ...DEFAULT_SETTINGS, ...load(KEYS.settings, {}) },
  appearance: { ...DEFAULT_APPEARANCE, ...load(KEYS.appearance, {}) },
  memories: load(KEYS.memories, []),
  busy: false,
  isSpeaking: false,
  lastSpokenText: "",
  lastMood: "calm",
  customOutfits: [],
  savedOutfits: load(KEYS.savedOutfits, [])
};

const $ = (id) => document.getElementById(id);

const stage = new VTuberStage($("avatarCanvas"), {
  ...state.appearance,
  onLoadStatus: ({ loading, text, error, label, isVrm }) => {
    $("loaderOverlay").classList.toggle("hidden", !loading);
    if (text) $("loaderText").textContent = text;
    if (error) $("uploadStatus").textContent = error;
    else if (label) {
      $("uploadStatus").textContent = isVrm ? `Rigged VRM: ${label}` : `Loaded: ${label}`;
      Object.entries(state.appearance.parts || {}).forEach(([k, v]) => {
        if (v === false) stage.setPartVisible(k, false);
      });
      stage.setOutfitTint(state.appearance.outfitTint || "#ffffff");
    }
  }
});

// Persistent unlockable HTML5 audio element (NEVER falls back to robotic browser TTS!)
const ttsAudio = $("ttsAudio");
let activeUrl = null;
let analyserRaf = null;
let talkTimer = null;
let audioUnlocked = false;

// Tiny silent WAV data URI used once on user tap so Android Chrome allows live-mic replies to play Studio TTS
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function unlockAudioElement() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  try {
    ttsAudio.src = SILENT_WAV;
    const p = ttsAudio.play();
    if (p && typeof p.then === "function") p.then(() => ttsAudio.pause()).catch(() => {});
  } catch {}
}

function stopAudio() {
  clearInterval(talkTimer);
  talkTimer = null;
  if (analyserRaf) { cancelAnimationFrame(analyserRaf); analyserRaf = null; }
  speakSessionId += 1;
  if (kokoroWorker) { try { kokoroWorker.postMessage({ type: "cancel" }); } catch {} }
  try { ttsAudio.pause(); ttsAudio.currentTime = 0; } catch {}
  if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch {} }
  if (activeUrl) { URL.revokeObjectURL(activeUrl); activeUrl = null; }
  state.isSpeaking = false;
  stage.setSpeakingEnergy(0);
  stage.playGesture("relax", 0.5);
  $("captionBar").classList.add("hidden");
  if (!state.busy) resumeMicAfterSpeech();
}

function showCaption(text) {
  $("captionText").textContent = text.length > 100 ? `${text.slice(0, 97)}…` : text;
  $("captionBar").classList.remove("hidden");
}

function pickBestDeviceFemaleVoice() {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  if (state.settings.deviceVoice) {
    const exact = voices.find((v) => v.name === state.settings.deviceVoice);
    if (exact) return exact;
  }
  const score = (v) => {
    const n = `${v.name} ${v.lang}`.toLowerCase();
    let s = 0;
    if (/en[-_]us|en[-_]gb|en/.test(n)) s += 10;
    if (/natural|neural|online|google|samantha|ava|aria|jenny|kore|sara|emma|olivia|zira|melissa/.test(n)) s += 20;
    if (/female|woman|girl|samantha|aria|jenny|ava|emma|olivia|zira|victoria|karen|moira|tessa/.test(n)) s += 15;
    if (/male|david|mark|alex|daniel|fred|george|guy|eric/.test(n)) s -= 25;
    if (v.localService) s += 4;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0] || voices[0];
}

function populateDeviceVoices() {
  const sel = $("settingDeviceVoice");
  if (!sel || !("speechSynthesis" in window)) return;
  const voices = (window.speechSynthesis.getVoices() || []).filter((v) => /^en/i.test(v.lang));
  const current = state.settings.deviceVoice || "";
  sel.innerHTML = `<option value="">Auto-pick best female voice</option>`;
  voices.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v.name;
    opt.textContent = `${v.name} (${v.lang})`;
    sel.appendChild(opt);
  });
  sel.value = current;
}
if ("speechSynthesis" in window) {
  populateDeviceVoices();
  window.speechSynthesis.onvoiceschanged = populateDeviceVoices;
}

// Dual-Worker Architecture:
//   Worker 1 (kokoro-worker.js): Serialized 1-at-a-time Kokoro neural synthesis (prevents OOM/crashes!)
//   Worker 2 (audio-worker.js):  Off-main-thread PCM -> WAV encoder (keeps 3D avatar & UI silky smooth!)
let kokoroWorker = null;
let audioWorker = null;
let kokoroReady = false;
let kokoroReqId = 0;
const kokoroPending = new Map();
const wavPending = new Map();
const previewCache = new Map(); // Instant replay if user switches back to a voice already generated!

function getAudioWorker() {
  if (audioWorker) return audioWorker;
  audioWorker = new Worker("./audio-worker.js", { type: "module" });
  audioWorker.onmessage = (e) => {
    const d = e.data || {};
    if (d.type === "wav") {
      const w = wavPending.get(d.id);
      if (w) {
        wavPending.delete(d.id);
        w.resolve(new Blob([d.buffer], { type: "audio/wav" }));
      }
    } else if (d.type === "error") {
      const w = wavPending.get(d.id);
      if (w) { wavPending.delete(d.id); w.reject(new Error(d.error)); }
    }
  };
  return audioWorker;
}

function encodeWavAsync(id, samples, sampleRate) {
  return new Promise((resolve, reject) => {
    wavPending.set(id, { resolve, reject });
    getAudioWorker().postMessage({ type: "encodeWav", id, samples, sampleRate }, [samples.buffer]);
  });
}

function getKokoroWorker() {
  if (kokoroWorker) return kokoroWorker;
  kokoroWorker = new Worker("./kokoro-worker.js", { type: "module" });
  kokoroWorker.onmessage = async (e) => {
    const d = e.data || {};
    const btn = $("downloadKokoroBtn");
    if (d.type === "progress") {
      $("voiceTestStatus").textContent = d.text;
      showCaption(d.text);
      if (btn) btn.textContent = d.text;
    } else if (d.type === "ready") {
      kokoroReady = true;
      if (btn) { btn.disabled = false; btn.textContent = "Kokoro Ready ✓"; }
      $("voiceTestStatus").textContent = "Kokoro-82M ready (dual-worker · crash-safe)!";
      if (!state.isSpeaking) $("captionBar").classList.add("hidden");
      const waiter = kokoroPending.get("__load__");
      if (waiter) { kokoroPending.delete("__load__"); waiter.resolve(); }
    } else if (d.type === "cancelled") {
      const w = kokoroPending.get(d.id);
      if (w) { kokoroPending.delete(d.id); w.reject(new Error("Cancelled")); }
    } else if (d.type === "pcm") {
      const w = kokoroPending.get(d.id);
      if (!w) return;
      kokoroPending.delete(d.id);
      try {
        const blob = await encodeWavAsync(d.id, d.samples, d.sampleRate);
        w.resolve(blob);
      } catch (err) {
        w.reject(err);
      }
    } else if (d.type === "error") {
      if (btn) { btn.disabled = false; btn.textContent = "Retry Kokoro Download"; }
      const msg = `Kokoro error: ${d.error}`;
      $("voiceTestStatus").textContent = msg;
      showCaption(msg);
      if (d.id && kokoroPending.has(d.id)) {
        const w = kokoroPending.get(d.id);
        kokoroPending.delete(d.id);
        w.reject(new Error(d.error));
      }
      if (kokoroPending.has("__load__")) {
        const w = kokoroPending.get("__load__");
        kokoroPending.delete("__load__");
        w.reject(new Error(d.error));
      }
    }
  };
  kokoroWorker.onerror = (err) => {
    const btn = $("downloadKokoroBtn");
    if (btn) { btn.disabled = false; btn.textContent = "Retry Kokoro Download"; }
    const msg = `Worker error: ${err?.message || "Could not start kokoro-worker.js"}`;
    $("voiceTestStatus").textContent = msg;
    showCaption(msg);
  };
  return kokoroWorker;
}

function ensureKokoro() {
  if (kokoroReady) return Promise.resolve();
  const btn = $("downloadKokoroBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Downloading in background…"; }
  $("voiceTestStatus").textContent = "Downloading Kokoro in background (UI stays smooth)…";
  const w = getKokoroWorker();
  return new Promise((resolve, reject) => {
    kokoroPending.set("__load__", { resolve, reject });
    w.postMessage({ type: "load" });
  });
}

function splitIntoFastChunks(text) {
  const parts = String(text || "")
    .replace(/[*_`#>~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : [];
}

function playWavBlob(wavBlob, mood) {
  return new Promise((resolve) => {
    if (activeUrl) URL.revokeObjectURL(activeUrl);
    activeUrl = URL.createObjectURL(wavBlob);
    ttsAudio.src = activeUrl;

    const tick = () => {
      if (ttsAudio.paused || ttsAudio.ended) {
        stage.setSpeakingEnergy(0);
        return;
      }
      stage.setSpeakingEnergy(0.48 + 0.34 * Math.abs(Math.sin(performance.now() * 0.011)));
      analyserRaf = requestAnimationFrame(tick);
    };
    ttsAudio.onplay = () => { analyserRaf = requestAnimationFrame(tick); };
    ttsAudio.onended = () => resolve();
    ttsAudio.onerror = () => resolve();
    ttsAudio.play().catch(() => resolve());
  });
}

let speakSessionId = 0;

async function speakKokoro(text, mood = "calm") {
  pauseMicForSpeech();
  const mySession = ++speakSessionId;
  try {
    await ensureKokoro();
    if (mySession !== speakSessionId) return;
    const chunks = splitIntoFastChunks(text);
    if (!chunks.length) { stopAudio(); return; }

    const voice = state.settings.kokoroVoice || "af_heart";
    showCaption(chunks.join(" "));

    // Kick off ALL sentence chunks right away in FIFO order so Chunk 2 renders while Chunk 1 plays!
    const chunkPromises = chunks.map((chunk) => {
      const cacheKey = `${voice}::${chunk}`;
      const cached = previewCache.get(cacheKey);
      if (cached) return Promise.resolve(cached);
      const id = ++kokoroReqId;
      return new Promise((resolve, reject) => {
        kokoroPending.set(id, { resolve, reject });
        getKokoroWorker().postMessage({ type: "generate", id, text: chunk, voice });
      }).then((blob) => {
        if (chunk.length < 180) {
          if (previewCache.size > 30) previewCache.delete(previewCache.keys().next().value);
          previewCache.set(cacheKey, blob);
        }
        return blob;
      });
    });

    talkTimer = setInterval(() => {
      if (!state.isSpeaking) return;
      stage.playGesture(pickTalkGesture(mood), 2.4);
    }, 3000);

    for (let i = 0; i < chunkPromises.length; i++) {
      if (mySession !== speakSessionId) return;
      $("voiceTestStatus").textContent = i === 0
        ? `Preparing first words (${voice})…`
        : `Speaking Kokoro (${voice}) · Part ${i + 1}/${chunkPromises.length}`;
      const blob = await chunkPromises[i];
      if (mySession !== speakSessionId) return;
      $("voiceTestStatus").textContent = `Speaking Kokoro (${voice}) · Free`;
      await playWavBlob(blob, mood);
    }
    if (mySession === speakSessionId) stopAudio();
  } catch (err) {
    if (err?.message === "Cancelled" || mySession !== speakSessionId) return;
    const msg = `Kokoro error: ${err?.message || "Could not load model"}`;
    $("voiceTestStatus").textContent = msg;
    showCaption(msg);
    state.isSpeaking = false;
    resumeMicAfterSpeech();
  }
}

function speakOnDevice(text, mood = "calm", reason = "") {
  if (!("speechSynthesis" in window)) {
    $("voiceTestStatus").textContent = "On-device voice unavailable in this browser.";
    state.isSpeaking = false;
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const cleaned = String(text || "").replace(/[*_`#>~]/g, "").replace(/\s+/g, " ").trim();
    const u = new SpeechSynthesisUtterance(cleaned);
    const chosen = pickBestDeviceFemaleVoice();
    if (chosen) u.voice = chosen;
    u.rate = 1.02;
    u.pitch = 1.08;
    state.isSpeaking = true;
    showCaption(cleaned);
    $("voiceTestStatus").textContent = reason
      ? `${reason} · On-device: ${chosen ? chosen.name : "Default"}`
      : `On-device: ${chosen ? chosen.name : "Default"}`;

    const tick = () => {
      if (!state.isSpeaking) { stage.setSpeakingEnergy(0); return; }
      stage.setSpeakingEnergy(0.45 + 0.32 * Math.abs(Math.sin(performance.now() * 0.011)));
      analyserRaf = requestAnimationFrame(tick);
    };
    u.onstart = () => { analyserRaf = requestAnimationFrame(tick); };
    u.onend = () => stopAudio();
    u.onerror = () => stopAudio();
    talkTimer = setInterval(() => {
      if (!state.isSpeaking) return;
      stage.playGesture(pickTalkGesture(mood), 2.4);
    }, 3000);
    window.speechSynthesis.speak(u);
  } catch {
    stopAudio();
  }
}

async function speak(text, mood = "calm") {
  if (!state.settings.speechEnabled || !text) return;
  stopAudio();
  state.lastSpokenText = text;
  state.lastMood = mood;
  state.isSpeaking = true;

  const mode = state.settings.voiceMode || "auto";
  if (mode === "kokoro") {
    await speakKokoro(text, mood);
    return;
  }
  if (mode === "device") {
    speakOnDevice(text, mood, "Zero quota");
    return;
  }

  try {
    showCaption(text);
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, mood, voice: state.settings.ttsVoice || "Kore" })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData.error || `Studio voice busy (${res.status})`;
      if (mode === "auto") {
        speakOnDevice(text, mood, "Studio busy");
        return;
      }
      $("voiceTestStatus").textContent = msg;
      showCaption(msg);
      state.isSpeaking = false;
      return;
    }

    const blob = await res.blob();
    if (activeUrl) URL.revokeObjectURL(activeUrl);
    activeUrl = URL.createObjectURL(blob);
    ttsAudio.src = activeUrl;

    const tick = () => {
      if (ttsAudio.paused || ttsAudio.ended) {
        stage.setSpeakingEnergy(0);
        return;
      }
      const pulse = 0.48 + 0.35 * Math.abs(Math.sin(performance.now() * 0.011));
      stage.setSpeakingEnergy(pulse);
      analyserRaf = requestAnimationFrame(tick);
    };

    ttsAudio.onplay = () => { analyserRaf = requestAnimationFrame(tick); };
    ttsAudio.onended = () => stopAudio();
    ttsAudio.onerror = () => {
      $("voiceTestStatus").textContent = "Could not play Studio TTS audio.";
      stopAudio();
    };

    talkTimer = setInterval(() => {
      if (!state.isSpeaking) return;
      stage.playGesture(pickTalkGesture(mood), 2.4);
    }, 3000);

    $("voiceTestStatus").textContent = `Speaking (${state.settings.ttsVoice})`;
    await ttsAudio.play();
  } catch (err) {
    if ((state.settings.voiceMode || "auto") === "auto") {
      speakOnDevice(text, mood, "Auto backup");
      return;
    }
    $("voiceTestStatus").textContent = err?.name === "NotAllowedError"
      ? "Tap once on the screen so audio can play automatically."
      : "Studio voice failed to play — tap Replay.";
    state.isSpeaking = false;
    stage.setSpeakingEnergy(0);
  }
}

// Always-on Real-Time Mic via Pop-up Permission (no mic toggle button!)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let micAllowed = false;
let restartTimer = null;
let lastFinalAt = 0;
let interimSendTimer = null;
let pendingTranscript = "";

function setMicStatus(dotClass, msg, badgeOn = false) {
  $("micStatusDot").className = `status-dot ${dotClass}`;
  $("micStatusText").textContent = msg;
  $("micAllowedBadge").classList.toggle("hidden", !badgeOn);
}


let micPausedBySpeech = false;
function pauseMicForSpeech() {
  if (!micAllowed || !recognition) return;
  micPausedBySpeech = true;
  clearTimeout(restartTimer);
  clearTimeout(interimSendTimer);
  pendingTranscript = "";
  try { recognition.abort(); } catch {}
}

function resumeMicAfterSpeech() {
  if (!micAllowed || !recognition) return;
  micPausedBySpeech = false;
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    if (!micAllowed || state.isSpeaking || state.busy) return;
    try { recognition.start(); } catch {}
  }, 400);
}

function scheduleRestart() {
  clearTimeout(restartTimer);
  if (!micAllowed) return;
  restartTimer = setTimeout(() => {
    if (!micAllowed || micPausedBySpeech || state.isSpeaking || state.busy) return;
    try { recognition?.start(); } catch {}
  }, 250);
}

async function enableRealTimeMic() {
  if (!SpeechRec) {
    setMicStatus("err", "Use Chrome for live voice input.", false);
    $("micPromptModal").classList.add("hidden");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    setMicStatus("err", "Mic permission denied in browser.", false);
    $("micPromptModal").classList.add("hidden");
    return;
  }

  unlockAudioElement();

  $("micPromptModal").classList.add("hidden");
  micAllowed = true;
  setMicStatus("live", "Mic permissions allowed · Listening live", true);

  if (recognition) { try { recognition.abort(); } catch {} }
  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = navigator.language || "en-US";

  const flushPendingSpeech = (forcedText) => {
    clearTimeout(interimSendTimer);
    interimSendTimer = null;
    const toSend = (forcedText ?? pendingTranscript).trim();
    pendingTranscript = "";
    if (!toSend || state.busy || toSend.length < 2) return;
    const now = Date.now();
    if (now - lastFinalAt < 750) return;
    lastFinalAt = now;
    sendMessage(toSend);
  };

  recognition.onresult = (event) => {
    const res = event.results[event.results.length - 1];
    if (!res || !res[0]) return;
    const text = res[0].transcript.trim();
    if (!text) return;

    const lower = text.toLowerCase();
    const wordCount = text.split(/\s+/).filter(Boolean).length;

    // Mic is half-duplex paused while Kasey speaks/thinks to prevent self-echo
    if (state.isSpeaking || state.busy || micPausedBySpeech) return;

    if (state.busy) return;

    showCaption(`Heard: "${text}"`);

    if (res.isFinal) {
      flushPendingSpeech(text);
      return;
    }

    // Android Chrome often delays isFinal on short words like "hi" — send after 1.0s pause!
    pendingTranscript = text;
    clearTimeout(interimSendTimer);
    interimSendTimer = setTimeout(() => flushPendingSpeech(), 1000);
  };

  recognition.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      micAllowed = false;
      setMicStatus("err", "Microphone blocked by browser settings.", false);
      return;
    }
    if (e.error !== "no-speech" && e.error !== "aborted") {
      setMicStatus("demo", `Listening (${e.error})…`, true);
    }
  };

  recognition.onend = () => {
    scheduleRestart();
  };

  try { recognition.start(); } catch {}
}

window.addEventListener("pointerdown", unlockAudioElement, { once: true });
$("allowMicPopupBtn").onclick = () => { unlockAudioElement(); enableRealTimeMic(); };
$("skipMicPopupBtn").onclick = () => {
  $("micPromptModal").classList.add("hidden");
  setMicStatus("", "Text mode — tap below to allow mic anytime", false);
};
$("reopenMicPromptBtn").onclick = () => {
  $("micPromptModal").classList.remove("hidden");
};

function renderMessages() {
  const box = $("messages");
  box.innerHTML = "";
  $("emptyState").classList.toggle("hidden", state.messages.length > 0);
  state.messages.forEach((m) => {
    const w = document.createElement("div");
    w.className = `msg ${m.role}${m.error ? " error-msg" : ""}`;
    const b = document.createElement("div");
    b.className = "msg-bubble";
    b.textContent = m.content;
    w.appendChild(b);
    box.appendChild(w);
  });
  $("chatScroll").scrollTop = $("chatScroll").scrollHeight;
}

function renderMemories() {
  const list = $("memoryList");
  list.innerHTML = "";
  state.memories.forEach((mem, i) => {
    const li = document.createElement("li");
    li.className = "memory-item";
    const span = document.createElement("span");
    span.textContent = mem.text;
    const del = document.createElement("button");
    del.textContent = "×";
    del.onclick = () => { state.memories.splice(i, 1); save(KEYS.memories, state.memories); renderMemories(); };
    li.append(span, del);
    list.appendChild(li);
  });
}

function renderWardrobe() {
  const grid = $("wardrobeGrid");
  grid.innerHTML = "";

  WARDROBE_ITEMS.forEach((item) => {
    const isWorn = item.locked
      ? !((state.appearance.parts || {}).shirt === false && state.customOutfits.some((o) => o.visible))
      : (state.appearance.parts || {})[item.key] !== false;

    const card = document.createElement("div");
    card.className = `wardrobe-card ${isWorn ? "worn" : "removed"}`;

    const top = document.createElement("div");
    top.className = "wardrobe-card-top";
    const icon = document.createElement("div");
    icon.className = "wardrobe-icon";
    icon.textContent = item.icon;

    const meta = document.createElement("div");
    meta.className = "wardrobe-meta";
    const name = document.createElement("div");
    name.className = "wardrobe-name";
    name.textContent = item.name;
    const st = document.createElement("div");
    st.className = "wardrobe-state";
    st.textContent = isWorn ? "Wearing" : "Removed";
    meta.append(name, st);
    top.append(icon, meta);

    const actions = document.createElement("div");
    actions.className = "wardrobe-actions";
    if (item.locked) {
      const hasCustom = state.customOutfits.some((o) => o.visible);
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn-add";
      addBtn.textContent = "+ Add";
      addBtn.disabled = isWorn;
      addBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: true };
        stage.setPartVisible("shirt", true);
        save(KEYS.appearance, state.appearance);
        $("wardrobeFeedback").textContent = "Wearing Sleep Shirt.";
        renderWardrobe();
      };
      const remBtn = document.createElement("button");
      remBtn.type = "button";
      remBtn.className = "btn-remove";
      remBtn.textContent = hasCustom ? "Swap Off" : "Upload 1st";
      remBtn.disabled = !isWorn || !hasCustom;
      remBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: false };
        stage.setPartVisible("shirt", false);
        save(KEYS.appearance, state.appearance);
        $("wardrobeFeedback").textContent = "Sleep Shirt hidden under custom outfit.";
        renderWardrobe();
      };
      actions.append(addBtn, remBtn);
    } else {
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn-add";
      addBtn.textContent = "+ Add";
      addBtn.disabled = isWorn;
      addBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), [item.key]: true };
        stage.setPartVisible(item.key, true);
        save(KEYS.appearance, state.appearance);
        $("wardrobeFeedback").textContent = `Added ${item.name}.`;
        renderWardrobe();
      };
      const remBtn = document.createElement("button");
      remBtn.type = "button";
      remBtn.className = "btn-remove";
      remBtn.textContent = "Remove";
      remBtn.disabled = !isWorn;
      remBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), [item.key]: false };
        stage.setPartVisible(item.key, false);
        save(KEYS.appearance, state.appearance);
        $("wardrobeFeedback").textContent = `Removed ${item.name}.`;
        renderWardrobe();
      };
      actions.append(addBtn, remBtn);
    }

    card.append(top, actions);
    grid.appendChild(card);
  });
}

function renderCustomOutfits() {
  const list = $("customOutfitList");
  list.innerHTML = "";
  state.customOutfits.forEach((o) => {
    const card = document.createElement("div");
    card.className = "custom-outfit-card";

    const head = document.createElement("div");
    head.className = "custom-outfit-head";
    const title = document.createElement("span");
    title.className = "custom-outfit-name";
    title.textContent = `${o.ext} · ${o.name}`;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "mini-btn danger";
    del.textContent = "Delete";
    del.onclick = () => {
      stage.deleteCustomOutfit(o.id);
      state.customOutfits = state.customOutfits.filter((x) => x.id !== o.id);
      if (!state.customOutfits.some((x) => x.visible)) {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: true };
        stage.setPartVisible("shirt", true);
        save(KEYS.appearance, state.appearance);
      }
      renderCustomOutfits();
      renderWardrobe();
    };
    head.append(title, del);

    const actions = document.createElement("div");
    actions.className = "wardrobe-actions";
    const addBtn = document.createElement("button");
    addBtn.type = "button"; addBtn.className = "btn-add"; addBtn.textContent = "+ Wear"; addBtn.disabled = o.visible;
    addBtn.onclick = () => { o.visible = true; stage.setCustomOutfitVisible(o.id, true); renderCustomOutfits(); renderWardrobe(); };
    const remBtn = document.createElement("button");
    remBtn.type = "button"; remBtn.className = "btn-remove"; remBtn.textContent = "Remove"; remBtn.disabled = !o.visible;
    remBtn.onclick = () => {
      o.visible = false;
      stage.setCustomOutfitVisible(o.id, false);
      if (!state.customOutfits.some((x) => x.visible)) {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: true };
        stage.setPartVisible("shirt", true);
        save(KEYS.appearance, state.appearance);
      }
      renderCustomOutfits();
      renderWardrobe();
    };
    const fitBtn = document.createElement("button");
    fitBtn.type = "button"; fitBtn.className = "btn-add"; fitBtn.textContent = "Fit Waist";
    fitBtn.onclick = () => {
      const updated = stage.autoFitOutfitToWaist(o.id);
      if (updated) Object.assign(o, updated);
      $("outfitUploadStatus").textContent = `Auto-fitted ${o.name} to exact waist size.`;
      renderCustomOutfits();
    };
    actions.append(addBtn, remBtn, fitBtn);

    const sliders = document.createElement("div");
    sliders.className = "custom-fit-sliders";
    const mk = (lbl, min, max, step, val, onChange) => {
      const l = document.createElement("label");
      l.textContent = lbl;
      const inp = document.createElement("input");
      inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
      inp.oninput = () => onChange(Number(inp.value));
      l.appendChild(inp);
      return l;
    };
    sliders.append(
      mk("Scale", "0.2", "2.5", "0.05", o.scale, (v) => { o.scale = v; stage.updateCustomOutfitTransform(o.id, { scale: v }); }),
      mk("Height", "0.0", "1.8", "0.01", o.posY, (v) => { o.posY = v; stage.updateCustomOutfitTransform(o.id, { posY: v }); }),
      mk("Depth", "-0.4", "0.6", "0.01", o.posZ, (v) => { o.posZ = v; stage.updateCustomOutfitTransform(o.id, { posZ: v }); }),
      mk("Rotate°", "-180", "180", "5", o.rotY || 0, (v) => { o.rotY = v; stage.updateCustomOutfitTransform(o.id, { rotY: v }); })
    );

    card.append(head, actions, sliders);
    list.appendChild(card);
  });
}

function applyBg() {
  const { wallpaper = "sunset", bgImage, bgBlur = 0, bgDim = 10 } = state.appearance;
  document.body.dataset.wallpaper = wallpaper;
  document.querySelectorAll("#wallpaperGrid [data-wp]").forEach((b) => {
    b.classList.toggle("active", !bgImage && b.dataset.wp === wallpaper);
  });
  $("bgBlurVal").textContent = `${bgBlur}px`;
  $("bgDimVal").textContent = `${bgDim}%`;
  $("settingBgBlur").value = bgBlur;
  $("settingBgDim").value = bgDim;

  const wp = $("bgWallpaper");
  if (bgImage) {
    wp.style.backgroundImage = `linear-gradient(rgba(0,0,0,${bgDim/100}),rgba(0,0,0,${bgDim/100})),url(${bgImage})`;
    wp.style.filter = bgBlur ? `blur(${bgBlur}px)` : "";
    $("resetBgBtn").classList.remove("hidden");
  } else {
    wp.style.backgroundImage = "";
    wp.style.filter = "";
    $("resetBgBtn").classList.add("hidden");
  }
}

async function checkStatus() {
  try {
    const r = await fetch("/api/chat");
    const d = await r.json();
    $("statusDot").className = d.configured ? "status-dot live" : "status-dot demo";
    $("modelTag").textContent = d.configured ? `Live · ${d.model}` : "Demo mode";
  } catch {
    $("statusDot").className = "status-dot demo";
    $("modelTag").textContent = "Offline preview";
  }
}

async function sendMessage(raw) {
  const text = raw.trim();
  if (!text || state.busy) return;
  state.busy = true;
  pauseMicForSpeech();
  $("sendBtn").disabled = true;
  $("chatInput").value = "";
  showCaption("Thinking…");

  state.messages.push({ role: "user", content: text });
  save(KEYS.messages, state.messages);
  renderMessages();
  const idx = state.messages.push({ role: "assistant", content: "…" }) - 1;
  renderMessages();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        messages: state.messages.slice(0, idx),
        settings: state.settings,
        memories: state.memories
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = d.error || `Server error (${r.status})`;
      state.messages[idx] = { role: "assistant", content: msg, error: true };
      showCaption(msg);
    } else {
      state.messages[idx] = { role: "assistant", content: d.reply };
      const mood = d.mood || "happy";
      state.lastMood = mood;
      stage.setMood(mood);
      const ug = detectGestureFromText(text);
      stage.playGesture(d.gesture || ug || gestureFromMood(mood), 2.4);
      speak(d.reply, mood);
    }
  } catch (err) {
    const msg = err?.name === "AbortError" ? "Reply timed out — try again." : "Couldn't reach server.";
    state.messages[idx] = { role: "assistant", content: msg, error: true };
    showCaption(msg);
  } finally {
    clearTimeout(timeout);
    save(KEYS.messages, state.messages);
    renderMessages();
    state.busy = false;
    $("sendBtn").disabled = false;
    if (!state.isSpeaking) resumeMicAfterSpeech();
  }
}

// UI bindings
$("chatForm").onsubmit = (e) => { e.preventDefault(); sendMessage($("chatInput").value); };
$("chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage($("chatInput").value); }
});
$("toggleSpeechBtn").onclick = () => {
  state.settings.speechEnabled = !state.settings.speechEnabled;
  save(KEYS.settings, state.settings);
  $("toggleSpeechBtn").textContent = state.settings.speechEnabled ? "🔊" : "🔇";
  if (!state.settings.speechEnabled) stopAudio();
};
$("toggleChatBtn").onclick = () => { $("chatPanel").classList.toggle("hidden"); window.dispatchEvent(new Event("resize")); };
$("replayLastBtn").onclick = () => { if (state.lastSpokenText) speak(state.lastSpokenText, state.lastMood); };
$("clearChatBtn").onclick = () => { stopAudio(); state.messages = []; save(KEYS.messages, []); renderMessages(); };

$("openStudioBtn").onclick = () => { $("backdrop").classList.remove("hidden"); $("studioDrawer").classList.remove("hidden"); stage.setPaused(true); };
const closeStudio = () => { $("backdrop").classList.add("hidden"); $("studioDrawer").classList.add("hidden"); stage.setPaused(false); };
$("backdrop").onclick = closeStudio;
$("closeStudioBtn").onclick = closeStudio;
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    $(btn.dataset.tab).classList.remove("hidden");
  };
});

// Shirt colors
document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((btn) => {
  const saved = state.appearance.outfitTint || "#ffffff";
  btn.classList.toggle("active", btn.dataset.tint === saved);
  btn.onclick = () => {
    document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.appearance.outfitTint = btn.dataset.tint;
    stage.setOutfitTint(btn.dataset.tint);
    save(KEYS.appearance, state.appearance);
  };
});

$("resetOutfitBtn").onclick = () => {
  state.appearance.parts = {};
  state.appearance.outfitTint = "#ffffff";
  save(KEYS.appearance, state.appearance);
  WARDROBE_ITEMS.forEach((item) => stage.setPartVisible(item.key, true));
  document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => b.classList.toggle("active", b.dataset.tint === "#ffffff"));
  stage.setOutfitTint("#ffffff");
  $("wardrobeFeedback").textContent = "Outfit reset to default.";
  renderWardrobe();
};


// Top, Bottoms/Pants & Built-In garment buttons
async function handleGarmentUpload(inputEl, slot) {
  const f = inputEl.files?.[0];
  if (!f) return;
  $("outfitUploadStatus").textContent = `Adding ${f.name}…`;
  try {
    const added = await stage.addCustomOutfitFile(f, slot);
    state.customOutfits.push(added);
    if (slot === "top") {
      state.appearance.parts = { ...(state.appearance.parts || {}), shirt: false };
      save(KEYS.appearance, state.appearance);
    } else if (slot === "bottom") {
      state.appearance.parts = { ...(state.appearance.parts || {}), shorts: false };
      save(KEYS.appearance, state.appearance);
    }
    $("outfitUploadStatus").textContent = `Equipped ${added.name}.`;
    renderCustomOutfits();
    renderWardrobe();
  } catch (err) {
    $("outfitUploadStatus").textContent = err?.message || "Could not load file.";
  } finally {
    inputEl.value = "";
  }
}
$("topUploadInput").onchange = (e) => handleGarmentUpload(e.target, "top");
$("bottomUploadInput").onchange = (e) => handleGarmentUpload(e.target, "bottom");
$("outfitUploadInput").onchange = (e) => handleGarmentUpload(e.target, "outfit");

$("addBuiltInTopBtn").onclick = () => {
  try {
    const added = stage.addBuiltInGarment("top");
    state.customOutfits.push(added);
    state.appearance.parts = { ...(state.appearance.parts || {}), shirt: false };
    save(KEYS.appearance, state.appearance);
    $("outfitUploadStatus").textContent = "Equipped Built-in Top (replaced base shirt).";
    renderCustomOutfits();
    renderWardrobe();
  } catch (err) { $("outfitUploadStatus").textContent = err.message; }
};
$("addBuiltInPantsBtn").onclick = () => {
  try {
    const added = stage.addBuiltInGarment("bottom");
    state.customOutfits.push(added);
    state.appearance.parts = { ...(state.appearance.parts || {}), shorts: false };
    save(KEYS.appearance, state.appearance);
    $("outfitUploadStatus").textContent = "Equipped Built-in Pants.";
    renderCustomOutfits();
    renderWardrobe();
  } catch (err) { $("outfitUploadStatus").textContent = err.message; }
};


// Model swap
$("modelUploadInput").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  await stage.loadFile(f); $("resetModelBtn").classList.remove("hidden");
};
$("resetModelBtn").onclick = async () => { await stage.resetToDefault(); $("resetModelBtn").classList.add("hidden"); };

// Dynamic wallpapers
document.querySelectorAll("#wallpaperGrid [data-wp]").forEach((btn) => {
  btn.onclick = () => {
    delete state.appearance.bgImage;
    state.appearance.wallpaper = btn.dataset.wp;
    save(KEYS.appearance, state.appearance);
    applyBg();
  };
});
$("settingBgBlur").oninput = () => { state.appearance.bgBlur = Number($("settingBgBlur").value); save(KEYS.appearance, state.appearance); applyBg(); };
$("settingBgDim").oninput = () => { state.appearance.bgDim = Number($("settingBgDim").value); save(KEYS.appearance, state.appearance); applyBg(); };
$("bgUploadInput").onchange = (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { state.appearance.bgImage = String(rd.result); save(KEYS.appearance, state.appearance); applyBg(); };
  rd.readAsDataURL(f);
};
$("resetBgBtn").onclick = () => {
  delete state.appearance.bgImage;
  save(KEYS.appearance, state.appearance);
  applyBg();
};

// Hair fit & physics sliders
$("settingPhysicsEnabled").checked = state.appearance.physicsEnabled !== false;
$("settingPhysicsEnabled").onchange = (e) => {
  state.appearance.physicsEnabled = e.target.checked;
  stage.setPhysicsConfig({ enabled: e.target.checked });
  save(KEYS.appearance, state.appearance);
};
[
  ["settingHairBack", "hairBackVal", "hairBack", (v) => stage.setHairOffset({ back: v }), 2],
  ["settingHairLift", "hairLiftVal", "hairLift", (v) => stage.setHairOffset({ lift: v }), 2],
  ["settingPhysBounce", "physBounceVal", "physicsBounce", (v) => stage.setPhysicsConfig({ bounce: v }), 2]
].forEach(([id, lblId, key, fn, d]) => {
  const inp = $(id);
  inp.value = state.appearance[key];
  $(lblId).textContent = Number(inp.value).toFixed(d);
  inp.oninput = () => {
    const v = Number(inp.value);
    $(lblId).textContent = v.toFixed(d);
    state.appearance[key] = v;
    fn(v);
    save(KEYS.appearance, state.appearance);
  };
});

// Voice & settings
$("settingName").value = state.settings.name;
$("settingPreset").value = state.settings.preset;
$("settingVoiceMode").value = state.settings.voiceMode || "auto";
$("settingKokoroVoice").value = state.settings.kokoroVoice || "af_heart";
$("settingDeviceVoice").value = state.settings.deviceVoice || "";
$("settingTtsVoice").value = state.settings.ttsVoice;
$("settingContext").value = state.settings.contextNotes || "";
$("aiTitle").textContent = state.settings.name;
$("toggleSpeechBtn").textContent = state.settings.speechEnabled ? "🔊" : "🔇";


$("downloadKokoroBtn").onclick = async () => {
  state.settings.voiceMode = "kokoro";
  $("settingVoiceMode").value = "kokoro";
  save(KEYS.settings, state.settings);
  try {
    await ensureKokoro();
  } catch (err) {
    $("voiceTestStatus").textContent = `Download error: ${err?.message || "Check connection"}`;
  }
};

$("testVoiceBtn").onclick = () => {
  state.settings.voiceMode = $("settingVoiceMode").value;
  state.settings.kokoroVoice = $("settingKokoroVoice").value;
  state.settings.kokoroVoice = $("settingKokoroVoice").value;
  state.settings.deviceVoice = $("settingDeviceVoice").value;
  state.settings.voiceMode = $("settingVoiceMode").value;
  state.settings.deviceVoice = $("settingDeviceVoice").value;
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.speechEnabled = true;
  $("toggleSpeechBtn").textContent = "🔊";
  speak("Hey! I'm Kasey, and I'm listening smoothly in real time.", "happy");
};
$("saveSettingsBtn").onclick = () => {
  state.settings.name = $("settingName").value.trim() || "Kasey";
  state.settings.preset = $("settingPreset").value;
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.contextNotes = $("settingContext").value.trim();
  save(KEYS.settings, state.settings);
  $("aiTitle").textContent = state.settings.name;
  closeStudio();
};

// Memories
$("memoryForm").onsubmit = (e) => {
  e.preventDefault();
  const t = $("memoryInput").value.trim(); if (!t) return;
  state.memories.push({ text: t }); save(KEYS.memories, state.memories);
  $("memoryInput").value = ""; renderMemories();
};


function renderSavedOutfits() {
  const list = $("savedOutfitList");
  list.innerHTML = "";
  if (!state.savedOutfits.length) {
    const empty = document.createElement("span");
    empty.className = "helper-copy";
    empty.textContent = "No saved looks yet. Adjust items below and tap Save.";
    list.appendChild(empty);
    return;
  }
  state.savedOutfits.forEach((look, i) => {
    const chip = document.createElement("div");
    chip.className = "saved-outfit-chip";
    chip.textContent = look.name;
    chip.onclick = () => {
      state.appearance.parts = { ...(look.parts || {}) };
      state.appearance.outfitTint = look.outfitTint || "#ffffff";
      save(KEYS.appearance, state.appearance);
      WARDROBE_ITEMS.forEach((item) => {
        const show = state.appearance.parts[item.key] !== false;
        stage.setPartVisible(item.key, show);
      });
      stage.setOutfitTint(state.appearance.outfitTint);
      document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => {
        b.classList.toggle("active", b.dataset.tint === state.appearance.outfitTint);
      });
      $("wardrobeFeedback").textContent = `Loaded look: ${look.name}`;
      renderWardrobe();
    };
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.onclick = (e) => {
      e.stopPropagation();
      state.savedOutfits.splice(i, 1);
      save(KEYS.savedOutfits, state.savedOutfits);
      renderSavedOutfits();
    };
    chip.appendChild(del);
    list.appendChild(chip);
  });
}

$("saveOutfitBtn").onclick = () => {
  const name = $("saveOutfitNameInput").value.trim() || `Look ${state.savedOutfits.length + 1}`;
  state.savedOutfits.push({
    name,
    parts: { ...(state.appearance.parts || {}) },
    outfitTint: state.appearance.outfitTint || "#ffffff"
  });
  save(KEYS.savedOutfits, state.savedOutfits);
  $("saveOutfitNameInput").value = "";
  $("wardrobeFeedback").textContent = `Saved "${name}".`;
  renderSavedOutfits();
};

$("applyDefaultLookBtn").onclick = () => {
  $("resetOutfitBtn").click();
};

applyBg();
renderWardrobe();
renderSavedOutfits();
renderCustomOutfits();
renderMessages();
renderMemories();
checkStatus();
