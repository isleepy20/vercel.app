import { VTuberStage } from "./avatar.js";
import { GESTURE_LIST, detectGestureFromText, gestureFromMood, pickTalkGesture } from "./animations.js";

const KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "biboo_ai_settings_v12",
  memories: "candid_ai_memories_v1",
  appearance: "biboo_ai_appearance_v12"
};

const DEFAULT_SETTINGS = {
  name: "Biboo",
  preset: "vtuber",
  speechEnabled: true,
  ttsVoice: "Kore",
  wakeWord: "hello",
  contextNotes: ""
};

const DEFAULT_APPEARANCE = {
  theme: "bijou",
  brightness: 1.0,
  hairLift: 0.08,
  hairBack: 0.28,
  hairSide: 0.08,
  physicsEnabled: true,
  physicsBounce: 1.75,
  physicsWind: 0.55,
  outfitTint: "#ffffff",
  parts: {},
  bgBlur: 0,
  bgDim: 20
};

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
  lastMood: "calm"
};

const $ = (id) => document.getElementById(id);

const stage = new VTuberStage($("avatarCanvas"), {
  ...state.appearance,
  onLoadStatus: ({ loading, text, error, label, isVrm }) => {
    $("loaderOverlay").classList.toggle("hidden", !loading);
    if (text) $("loaderText").textContent = text;
    if (error) $("uploadStatus").textContent = error;
    else if (label) $("uploadStatus").textContent = isVrm ? `Rigged VRM: ${label}` : `Loaded: ${label}`;
  }
});

// Audio + seamless uninterrupted playback
let audioCtx = null;
let activeAudio = null;
let activeUrl = null;
let analyserRaf = null;
let talkTimer = null;

function stopAudio() {
  clearInterval(talkTimer);
  talkTimer = null;
  if (analyserRaf) { cancelAnimationFrame(analyserRaf); analyserRaf = null; }
  if (activeAudio) { activeAudio.pause(); activeAudio.currentTime = 0; activeAudio = null; }
  if (activeUrl) { URL.revokeObjectURL(activeUrl); activeUrl = null; }
  state.isSpeaking = false;
  stage.setSpeakingEnergy(0);
  $("captionBar").classList.add("hidden");
}

function showCaption(text) {
  $("captionText").textContent = text.length > 110 ? `${text.slice(0, 107)}…` : text;
  $("captionBar").classList.remove("hidden");
}

async function speak(text, mood = "calm") {
  if (!state.settings.speechEnabled || !text) return;
  stopAudio();
  state.lastSpokenText = text;
  state.lastMood = mood;
  state.isSpeaking = true;

  try {
    showCaption(text);
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, mood, voice: state.settings.ttsVoice || "Kore" })
    });
    if (!res.ok) {
      state.isSpeaking = false;
      $("captionBar").classList.add("hidden");
      $("voiceTestStatus").textContent = `TTS error (${res.status})`;
      return;
    }

    const blob = await res.blob();
    activeUrl = URL.createObjectURL(blob);
    const audio = new Audio(activeUrl);
    activeAudio = audio;

    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") await audioCtx.resume();
      const src = audioCtx.createMediaElementSource(audio);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!activeAudio || activeAudio.paused || activeAudio.ended) {
          stage.setSpeakingEnergy(0);
          return;
        }
        analyser.getByteFrequencyData(bins);
        let sum = 0;
        for (let i = 2; i < 36; i++) sum += bins[i];
        stage.setSpeakingEnergy(Math.min(1, (sum / (34 * 255)) * 2.6));
        analyserRaf = requestAnimationFrame(tick);
      };
      audio.addEventListener("play", () => { analyserRaf = requestAnimationFrame(tick); });
    } catch {
      stage.setSpeakingEnergy(0.7);
    }

    talkTimer = setInterval(() => {
      if (!state.isSpeaking) return;
      stage.playGesture(pickTalkGesture(mood), 2.6);
    }, 3000);

    audio.addEventListener("ended", stopAudio);
    audio.addEventListener("error", stopAudio);
    $("voiceTestStatus").textContent = `Speaking (${state.settings.ttsVoice})`;
    await audio.play();
  } catch {
    stopAudio();
  }
}

// Wake Word + continuous user-speech detection
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let wakeOn = false;
let lastWakeAt = 0;

function updateWakeUI() {
  const btn = $("toggleWakeBtn");
  btn.classList.toggle("listening", wakeOn);
  btn.title = wakeOn ? `Listening for "${state.settings.wakeWord || "hello"}"` : "Wake word mic";
}

async function startWake() {
  if (!SpeechRec) { alert("Speech recognition requires Chrome on desktop or Android."); return; }
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  } catch {
    alert("Allow microphone permission to use the wake word.");
    return;
  }

  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  recognition.onresult = (event) => {
    // NEVER interrupt Biboo while she is actively speaking!
    if (state.busy || state.isSpeaking) return;
    const res = event.results[event.results.length - 1];
    if (!res) return;
    const text = res[0].transcript.trim();
    const lower = text.toLowerCase();
    const wake = (state.settings.wakeWord || "hello").toLowerCase().trim();

    if (res.isFinal) {
      const idx = lower.indexOf(wake);
      const now = Date.now();
      if (idx !== -1 && now - lastWakeAt > 1800) {
        lastWakeAt = now;
        const after = text.slice(idx + wake.length).replace(/^[,.\s]+/, "").trim();
        stage.playGesture("wave", 2.6);
        setMood("happy");
        sendMessage(after || "Hello!");
      }
    } else if (lower.includes(wake)) {
      showCaption(`Heard you: "${text}"`);
    }
  };

  recognition.onend = () => {
    if (wakeOn) setTimeout(() => { try { recognition?.start(); } catch {} }, 250);
  };
  recognition.onerror = () => {};

  wakeOn = true;
  updateWakeUI();
  showCaption(`Listening for "${state.settings.wakeWord || "hello"}"…`);
  setTimeout(() => { if (!state.isSpeaking) $("captionBar").classList.add("hidden"); }, 1800);
  try { recognition.start(); } catch {}
}

function stopWake() {
  wakeOn = false;
  updateWakeUI();
  try { recognition?.stop(); } catch {}
}

function setMood(m) {
  $("moodPill").textContent = m || "calm";
  stage.setMood(m || "calm");
}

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

function applyBg() {
  const { bgImage, bgTop, bgBot, bgBlur = 0, bgDim = 20 } = state.appearance;
  $("bgBlurVal").textContent = `${bgBlur}px`;
  $("bgDimVal").textContent = `${bgDim}%`;
  $("settingBgBlur").value = bgBlur;
  $("settingBgDim").value = bgDim;
  if (bgTop && bgBot) {
    document.body.style.background = `radial-gradient(circle at 38% 30%, ${bgTop}, ${bgBot} 76%)`;
    $("bgColorTop").value = bgTop;
    $("bgColorBot").value = bgBot;
  } else {
    document.body.style.background = "";
  }
  const wp = $("bgWallpaper");
  if (bgImage) {
    wp.style.backgroundImage = `linear-gradient(rgba(0,0,0,${bgDim/100}),rgba(0,0,0,${bgDim/100})),url(${bgImage})`;
    wp.style.filter = bgBlur ? `blur(${bgBlur}px)` : "";
    $("resetBgBtn").classList.remove("hidden");
  } else {
    wp.style.backgroundImage = "";
    wp.style.filter = "";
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
  $("sendBtn").disabled = true;
  $("chatInput").value = "";
  const ug = detectGestureFromText(text);
  if (ug) stage.playGesture(ug, 2.4);
  setMood("thinking");

  state.messages.push({ role: "user", content: text });
  save(KEYS.messages, state.messages);
  renderMessages();
  const idx = state.messages.push({ role: "assistant", content: "…" }) - 1;
  renderMessages();

  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: state.messages.slice(0, idx),
        settings: state.settings,
        memories: state.memories
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      state.messages[idx] = { role: "assistant", content: d.error || `Error ${r.status}`, error: true };
    } else {
      state.messages[idx] = { role: "assistant", content: d.reply };
      const mood = d.mood || "happy";
      setMood(mood);
      stage.playGesture(d.gesture || gestureFromMood(mood), 3.0);
      speak(d.reply, mood);
    }
  } catch {
    state.messages[idx] = { role: "assistant", content: "Couldn't reach server.", error: true };
  } finally {
    save(KEYS.messages, state.messages);
    renderMessages();
    state.busy = false;
    $("sendBtn").disabled = false;
  }
}

// UI Bindings
$("chatForm").onsubmit = (e) => { e.preventDefault(); sendMessage($("chatInput").value); };
$("chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage($("chatInput").value); }
});
$("toggleWakeBtn").onclick = () => (wakeOn ? stopWake() : startWake());
$("toggleSpeechBtn").onclick = () => {
  state.settings.speechEnabled = !state.settings.speechEnabled;
  save(KEYS.settings, state.settings);
  $("toggleSpeechBtn").textContent = state.settings.speechEnabled ? "🔊" : "🔇";
  if (!state.settings.speechEnabled) stopAudio();
};
$("toggleChatBtn").onclick = () => { $("chatPanel").classList.toggle("hidden"); window.dispatchEvent(new Event("resize")); };
$("replayLastBtn").onclick = () => { if (state.lastSpokenText) speak(state.lastSpokenText, state.lastMood); };
$("clearChatBtn").onclick = () => { stopAudio(); state.messages = []; save(KEYS.messages, []); renderMessages(); };

$("zoomInBtn").onclick = () => stage.zoom(-0.35);
$("zoomOutBtn").onclick = () => stage.zoom(0.35);
document.querySelectorAll("[data-cam]").forEach((b) => { b.onclick = () => stage.setCameraPreset(b.dataset.cam); });

// Unified Studio Drawer + Tabs
$("openStudioBtn").onclick = () => { $("backdrop").classList.remove("hidden"); $("studioDrawer").classList.remove("hidden"); };
const closeStudio = () => { $("backdrop").classList.add("hidden"); $("studioDrawer").classList.add("hidden"); };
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

// Changing Room bindings
document.querySelectorAll("#dressingToggles [data-part]").forEach((btn) => {
  const part = btn.dataset.part;
  if ((state.appearance.parts || {})[part] === false) {
    btn.classList.remove("active");
    setTimeout(() => stage.setPartVisible(part, false), 650);
  }
  btn.onclick = () => {
    const on = !btn.classList.contains("active");
    btn.classList.toggle("active", on);
    stage.setPartVisible(part, on);
    state.appearance.parts = { ...(state.appearance.parts || {}), [part]: on };
    save(KEYS.appearance, state.appearance);
  };
});

document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((btn) => {
  const saved = state.appearance.outfitTint || "#ffffff";
  btn.classList.toggle("active", btn.dataset.tint === saved);
  if (btn.dataset.tint === saved) setTimeout(() => stage.setOutfitTint(saved), 650);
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
  document.querySelectorAll("#dressingToggles [data-part]").forEach((b) => { b.classList.add("active"); stage.setPartVisible(b.dataset.part, true); });
  document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => b.classList.toggle("active", b.dataset.tint === "#ffffff"));
  stage.setOutfitTint("#ffffff");
};

// Animations grid
GESTURE_LIST.forEach((g) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "style-chip";
  b.textContent = g.label;
  b.onclick = () => stage.playGesture(g.id, 2.8);
  $("gestureGrid").appendChild(b);
});

// Stage / Physics / Wallpaper
$("settingPhysicsEnabled").checked = state.appearance.physicsEnabled !== false;
$("settingPhysicsEnabled").onchange = (e) => {
  state.appearance.physicsEnabled = e.target.checked;
  stage.setPhysicsConfig({ enabled: e.target.checked });
  save(KEYS.appearance, state.appearance);
};
[
  ["settingHairBack", "hairBackVal", "hairBack", (v) => stage.setHairOffset({ back: v }), 2],
  ["settingHairLift", "hairLiftVal", "hairLift", (v) => stage.setHairOffset({ lift: v }), 2],
  ["settingHairSide", "hairSideVal", "hairSide", (v) => stage.setHairOffset({ side: v }), 2],
  ["settingPhysBounce", "physBounceVal", "physicsBounce", (v) => stage.setPhysicsConfig({ bounce: v }), 2],
  ["settingPhysWind", "physWindVal", "physicsWind", (v) => stage.setPhysicsConfig({ wind: v }), 2]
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

$("bgColorTop").oninput = () => { state.appearance.bgTop = $("bgColorTop").value; state.appearance.bgBot = $("bgColorBot").value; save(KEYS.appearance, state.appearance); applyBg(); };
$("bgColorBot").oninput = () => { state.appearance.bgTop = $("bgColorTop").value; state.appearance.bgBot = $("bgColorBot").value; save(KEYS.appearance, state.appearance); applyBg(); };
$("settingBgBlur").oninput = () => { state.appearance.bgBlur = Number($("settingBgBlur").value); save(KEYS.appearance, state.appearance); applyBg(); };
$("settingBgDim").oninput = () => { state.appearance.bgDim = Number($("settingBgDim").value); save(KEYS.appearance, state.appearance); applyBg(); };
$("bgUploadInput").onchange = (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { state.appearance.bgImage = String(rd.result); save(KEYS.appearance, state.appearance); applyBg(); };
  rd.readAsDataURL(f);
};
$("resetBgBtn").onclick = () => {
  delete state.appearance.bgImage; delete state.appearance.bgTop; delete state.appearance.bgBot;
  save(KEYS.appearance, state.appearance); applyBg(); $("resetBgBtn").classList.add("hidden");
};

// Model & custom animation upload
$("modelUploadInput").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  await stage.loadFile(f); $("resetModelBtn").classList.remove("hidden");
};
$("resetModelBtn").onclick = async () => { await stage.resetToDefault(); $("resetModelBtn").classList.add("hidden"); };
$("animUploadInput").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  try {
    const r = await stage.playCustomAnimation(f, f.name);
    $("customAnimStatus").textContent = `Playing: ${r.label}`;
    $("stopCustomAnimBtn").classList.remove("hidden");
  } catch (err) { $("customAnimStatus").textContent = err.message; }
};
$("stopCustomAnimBtn").onclick = () => { stage.stopCustomAnimation(); $("stopCustomAnimBtn").classList.add("hidden"); };

// Voice settings
$("settingName").value = state.settings.name;
$("settingPreset").value = state.settings.preset;
$("settingTtsVoice").value = state.settings.ttsVoice;
$("settingWakeWord").value = state.settings.wakeWord || "hello";
$("settingContext").value = state.settings.contextNotes || "";
$("aiTitle").textContent = state.settings.name;
$("toggleSpeechBtn").textContent = state.settings.speechEnabled ? "🔊" : "🔇";

$("testVoiceBtn").onclick = () => {
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.speechEnabled = true;
  $("toggleSpeechBtn").textContent = "🔊";
  speak("Hey! I'm talking smoothly now without pausing between sentences. How does that sound?", "happy");
};
$("saveSettingsBtn").onclick = () => {
  state.settings.name = $("settingName").value.trim() || "Biboo";
  state.settings.preset = $("settingPreset").value;
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.wakeWord = $("settingWakeWord").value.trim().toLowerCase() || "hello";
  state.settings.contextNotes = $("settingContext").value.trim();
  save(KEYS.settings, state.settings);
  $("aiTitle").textContent = state.settings.name;
  updateWakeUI();
  closeStudio();
};

// Memory
$("memoryForm").onsubmit = (e) => {
  e.preventDefault();
  const t = $("memoryInput").value.trim(); if (!t) return;
  state.memories.push({ text: t }); save(KEYS.memories, state.memories);
  $("memoryInput").value = ""; renderMemories();
};
$("clearMemoryBtn").onclick = () => { state.memories = []; save(KEYS.memories, []); renderMemories(); };

applyBg();
renderMessages();
renderMemories();
updateWakeUI();
checkStatus();
