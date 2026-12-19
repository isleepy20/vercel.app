import { VTuberStage } from "./avatar.js";
import { GESTURE_LIST, detectGestureFromText, gestureFromMood, pickTalkGesture } from "./animations.js";

const STORAGE_KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "bijou_ai_settings_v3",
  memories: "candid_ai_memories_v1",
  appearance: "bijou_ai_appearance_v3"
};

const DEFAULT_SETTINGS = {
  name: "Biboo",
  preset: "vtuber",
  directness: 4,
  warmth: 4,
  humor: 3,
  speechEnabled: true,
  useStudioTts: true,
  ttsVoice: "Kore",
  voiceStyle: "",
  wakeWord: "hello",
  systemPrompt:
    "Sound warm, natural, playful, and genuinely human—like a real VTuber talking live on mic. Skip corporate filler and keep replies concise unless asked to go deep.",
  contextNotes: ""
};

const DEFAULT_APPEARANCE = {
  theme: "bijou",
  brightness: 1.15,
  motionEnabled: true,
  hairLift: 0.08,
  hairBack: 0.22,
  hairSide: 0.06
};

const state = {
  messages: loadJson(STORAGE_KEYS.messages, []),
  settings: { ...DEFAULT_SETTINGS, ...loadJson(STORAGE_KEYS.settings, {}) },
  appearance: { ...DEFAULT_APPEARANCE, ...loadJson(STORAGE_KEYS.appearance, {}) },
  memories: loadJson(STORAGE_KEYS.memories, []),
  apiConfigured: false,
  modelName: "checking",
  busy: false,
  lastSpokenText: "",
  lastMood: "calm"
};

const el = {
  loaderOverlay: document.getElementById("loaderOverlay"),
  loaderText: document.getElementById("loaderText"),
  statusDot: document.getElementById("statusDot"),
  aiTitle: document.getElementById("aiTitle"),
  emptyName: document.getElementById("emptyName"),
  moodPill: document.getElementById("moodPill"),
  memoryCount: document.getElementById("memoryCount"),
  modeBanner: document.getElementById("modeBanner"),
  modelTag: document.getElementById("modelTag"),
  chatPanel: document.getElementById("chatPanel"),
  chatScroll: document.getElementById("chatScroll"),
  emptyState: document.getElementById("emptyState"),
  messages: document.getElementById("messages"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  sendBtn: document.getElementById("sendBtn"),
  captionBar: document.getElementById("captionBar"),
  captionText: document.getElementById("captionText"),
  toggleSpeechBtn: document.getElementById("toggleSpeechBtn"),
  speechIcon: document.getElementById("speechIcon"),
  speechLabel: document.getElementById("speechLabel"),
  toggleChatBtn: document.getElementById("toggleChatBtn"),
  openAvatarBtn: document.getElementById("openAvatarBtn"),
  openMemoryBtn: document.getElementById("openMemoryBtn"),
  openSettingsBtn: document.getElementById("openSettingsBtn"),
  backdrop: document.getElementById("backdrop"),
  replayLastBtn: document.getElementById("replayLastBtn"),
  exportBtn: document.getElementById("exportBtn"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  zoomInBtn: document.getElementById("zoomInBtn"),
  zoomOutBtn: document.getElementById("zoomOutBtn"),
  settingLight: document.getElementById("settingLight"),
  lightVal: document.getElementById("lightVal"),
  settingMotion: document.getElementById("settingMotion"),
  settingHairLift: document.getElementById("settingHairLift"),
  settingHairBack: document.getElementById("settingHairBack"),
  settingHairSide: document.getElementById("settingHairSide"),
  hairLiftVal: document.getElementById("hairLiftVal"),
  hairBackVal: document.getElementById("hairBackVal"),
  hairSideVal: document.getElementById("hairSideVal"),
  modelStatusCopy: document.getElementById("modelStatusCopy"),
  modelUploadInput: document.getElementById("modelUploadInput"),
  resetModelBtn: document.getElementById("resetModelBtn"),
  uploadStatus: document.getElementById("uploadStatus"),
  settingTtsVoice: document.getElementById("settingTtsVoice"),
  settingVoiceStyle: document.getElementById("settingVoiceStyle"),
  settingUseStudioTts: document.getElementById("settingUseStudioTts"),
  testVoiceBtn: document.getElementById("testVoiceBtn"),
  voiceTestStatus: document.getElementById("voiceTestStatus"),
  settingName: document.getElementById("settingName"),
  settingPreset: document.getElementById("settingPreset"),
  settingDirectness: document.getElementById("settingDirectness"),
  settingWarmth: document.getElementById("settingWarmth"),
  settingHumor: document.getElementById("settingHumor"),
  directnessVal: document.getElementById("directnessVal"),
  warmthVal: document.getElementById("warmthVal"),
  humorVal: document.getElementById("humorVal"),
  settingPrompt: document.getElementById("settingPrompt"),
  settingContext: document.getElementById("settingContext"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  resetSettingsBtn: document.getElementById("resetSettingsBtn"),
  memoryForm: document.getElementById("memoryForm"),
  memoryInput: document.getElementById("memoryInput"),
  memoryList: document.getElementById("memoryList"),
  clearMemoryBtn: document.getElementById("clearMemoryBtn")
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

// 3D Stage
const stage = new VTuberStage(document.getElementById("avatarCanvas"), {
  ...state.appearance,
  onLoadStatus: ({ loading, text, error, label, isVrm }) => {
    el.loaderOverlay.classList.toggle("hidden", !loading);
    if (text) el.loaderText.textContent = text;
    if (error) {
      el.uploadStatus.textContent = error;
      el.modelStatusCopy.textContent = error;
    } else if (label) {
      el.modelStatusCopy.textContent = isVrm
        ? `Loaded rigged VRM: ${label} (full real-time mouth lip-sync & blinking active).`
        : `Loaded GLB: ${label}. Smooth orbit/zoom, gentle breathing, and voice-reactive aura active.`;
    }
  }
});

// High-quality Web Audio player with real-time amplitude analysis
let audioCtx = null;
let activeAudio = null;
let activeObjectUrl = null;
let analyserRaf = null;

function stopAudio() {
  if (analyserRaf) {
    cancelAnimationFrame(analyserRaf);
    analyserRaf = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  stage.setSpeakingEnergy(0);
  el.captionBar.classList.add("hidden");
}

function showCaption(text) {
  el.captionText.textContent = text.length > 130 ? `${text.slice(0, 127)}...` : text;
  el.captionBar.classList.remove("hidden");
}

async function speakWithStudioTTS(text, mood = "calm") {
  if (!state.settings.speechEnabled || !text) return;
  stopAudio();
  state.lastSpokenText = text;
  state.lastMood = mood;

  if (!state.settings.useStudioTts) {
    return;
  }

  try {
    showCaption(text);
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        mood,
        voice: state.settings.ttsVoice || "Kore",
        style: state.settings.voiceStyle || ""
      })
    });

    if (!res.ok) {
      el.captionBar.classList.add("hidden");
      const errData = await res.json().catch(() => ({}));
      el.voiceTestStatus.textContent = errData.error || `Studio TTS error (${res.status}).`;
      return;
    }

    const blob = await res.blob();
    activeObjectUrl = URL.createObjectURL(blob);
    const audio = new Audio(activeObjectUrl);
    activeAudio = audio;

    // Attach Web Audio Analyser for real syllable-accurate amplitude pulse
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
        const avg = sum / (34 * 255);
        stage.setSpeakingEnergy(Math.min(1, avg * 2.6));
        analyserRaf = requestAnimationFrame(tick);
      };
      audio.addEventListener("play", () => {
        analyserRaf = requestAnimationFrame(tick);
      });
    } catch {
      // Fallback gentle pulse if AudioContext blocked
      stage.setSpeakingEnergy(0.65);
    }

    let talkGestureTimer = setInterval(() => {
      if (!activeAudio || activeAudio.paused || activeAudio.ended) {
        clearInterval(talkGestureTimer);
        return;
      }
      stage.playGesture(pickTalkGesture(mood), 2.5);
    }, 3000);
    audio.addEventListener("ended", () => { clearInterval(talkGestureTimer); stopAudio(); });
    audio.addEventListener("error", () => stopAudio());
    el.voiceTestStatus.textContent = `Speaking with ${state.settings.ttsVoice} (Gemini Studio Voice)`;
    await audio.play();
  } catch {
    el.captionBar.classList.add("hidden");
    el.voiceTestStatus.textContent = "Couldn't reach /api/tts yet — deploy to Vercel with GEMINI_API_KEY.";
  }
}

function applyBranding() {
  const name = state.settings.name || "Biboo";
  el.aiTitle.textContent = name;
  el.emptyName.textContent = name;
  document.title = `${name} — 3D VTuber AI`;
  document.body.dataset.theme = state.appearance.theme || "bijou";
  el.speechIcon.textContent = state.settings.speechEnabled ? "🔊" : "🔇";
  el.speechLabel.textContent = state.settings.speechEnabled ? "Voice On" : "Muted";
  el.memoryCount.textContent = String(state.memories.length);
  document.querySelectorAll("[data-theme]").forEach((b) => {
    b.classList.toggle("active", b.dataset.theme === state.appearance.theme);
  });
}

function setMood(mood) {
  const m = mood || "calm";
  el.moodPill.textContent = m;
  stage.setMood(m);
}

function syncForms() {
  el.settingLight.value = state.appearance.brightness;
  el.lightVal.textContent = Number(state.appearance.brightness).toFixed(2);
  el.settingMotion.checked = state.appearance.motionEnabled !== false;
  el.settingHairLift.value = state.appearance.hairLift ?? 0.08;
  el.settingHairBack.value = state.appearance.hairBack ?? 0.22;
  el.settingHairSide.value = state.appearance.hairSide ?? 0.06;
  el.hairLiftVal.textContent = Number(el.settingHairLift.value).toFixed(2);
  el.hairBackVal.textContent = Number(el.settingHairBack.value).toFixed(2);
  el.hairSideVal.textContent = Number(el.settingHairSide.value).toFixed(2);
  el.settingTtsVoice.value = state.settings.ttsVoice || "Kore";
  el.settingVoiceStyle.value = state.settings.voiceStyle || "";
  const wwInp = document.getElementById("settingWakeWord");
  if (wwInp) wwInp.value = state.settings.wakeWord || "hello";
  el.settingUseStudioTts.checked = state.settings.useStudioTts !== false;
  el.settingName.value = state.settings.name;
  el.settingPreset.value = state.settings.preset;
  el.settingDirectness.value = state.settings.directness;
  el.settingWarmth.value = state.settings.warmth;
  el.settingHumor.value = state.settings.humor;
  el.directnessVal.textContent = state.settings.directness;
  el.warmthVal.textContent = state.settings.warmth;
  el.humorVal.textContent = state.settings.humor;
  el.settingPrompt.value = state.settings.systemPrompt;
  el.settingContext.value = state.settings.contextNotes;
}

function renderMessages() {
  el.messages.innerHTML = "";
  el.emptyState.classList.toggle("hidden", state.messages.length > 0);
  for (const m of state.messages) {
    const wrap = document.createElement("div");
    wrap.className = `msg ${m.role}${m.error ? " error-msg" : ""}`;
    const role = document.createElement("span");
    role.className = "msg-role";
    role.textContent = m.role === "user" ? "You" : state.settings.name;
    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.textContent = m.content;
    wrap.append(role, bubble);
    el.messages.appendChild(wrap);
  }
  el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
}

function renderMemories() {
  el.memoryList.innerHTML = "";
  el.memoryCount.textContent = String(state.memories.length);
  if (!state.memories.length) {
    const li = document.createElement("li");
    li.className = "memory-empty";
    li.textContent = "No saved memories yet.";
    el.memoryList.appendChild(li);
    return;
  }
  state.memories.forEach((mem, idx) => {
    const li = document.createElement("li");
    li.className = "memory-item";
    const span = document.createElement("span");
    span.textContent = mem.text;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.addEventListener("click", () => {
      state.memories.splice(idx, 1);
      saveJson(STORAGE_KEYS.memories, state.memories);
      renderMemories();
    });
    li.append(span, del);
    el.memoryList.appendChild(li);
  });
}

function openDrawer(id) {
  el.backdrop.classList.remove("hidden");
  document.querySelectorAll(".drawer").forEach((d) => d.classList.add("hidden"));
  document.getElementById(id).classList.remove("hidden");
}

function closeDrawers() {
  el.backdrop.classList.add("hidden");
  document.querySelectorAll(".drawer").forEach((d) => d.classList.add("hidden"));
}

async function checkStatus() {
  try {
    const res = await fetch("/api/chat", { method: "GET" });
    if (!res.ok) throw new Error();
    const data = await res.json();
    state.apiConfigured = Boolean(data.configured);
    state.modelName = data.model || "gemini-3.5-flash-lite";
  } catch {
    state.apiConfigured = false;
    state.modelName = "demo";
  }

  if (state.apiConfigured) {
    el.statusDot.className = "status-dot live";
    el.modeBanner.classList.add("hidden");
    el.modelTag.textContent = `Live · ${state.modelName} + Studio TTS`;
  } else {
    el.statusDot.className = "status-dot demo";
    el.modeBanner.classList.remove("hidden");
    el.modelTag.textContent = "Demo mode";
  }
}

async function sendMessage(rawText) {
  const text = rawText.trim();
  if (!text || state.busy) return;
  state.busy = true;
  el.sendBtn.disabled = true;
  el.chatInput.value = "";
  autoResize();
  const userGesture = detectGestureFromText(text);
  if (userGesture) stage.playGesture(userGesture, 2.4);
  setMood("thinking");

  state.messages.push({ role: "user", content: text });
  saveJson(STORAGE_KEYS.messages, state.messages);
  renderMessages();

  const typingIdx = state.messages.push({ role: "assistant", content: "..." }) - 1;
  renderMessages();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: state.messages.slice(0, typingIdx),
        settings: state.settings,
        memories: state.memories
      })
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 503 && data.demo) {
      const msg = "Demo Mode is active right now—add GEMINI_API_KEY on Vercel to turn on live chat and natural studio voice.";
      state.messages[typingIdx] = { role: "assistant", content: msg };
      setMood("playful");
    } else if (!res.ok) {
      state.messages[typingIdx] = {
        role: "assistant",
        content: `Backend error: ${data.error || `HTTP ${res.status}`}`,
        error: true
      };
      setMood("surprised");
    } else {
      state.messages[typingIdx] = { role: "assistant", content: data.reply };
      const mood = data.mood || "happy";
      const gesture = data.gesture || gestureFromMood(mood);
      setMood(mood);
      stage.playGesture(gesture, 3.0);
      speakWithStudioTTS(data.reply, mood);
    }
  } catch {
    state.messages[typingIdx] = {
      role: "assistant",
      content: "Couldn't reach the server right now. Check that this site is live on Vercel.",
      error: true
    };
  } finally {
    saveJson(STORAGE_KEYS.messages, state.messages);
    renderMessages();
    state.busy = false;
    el.sendBtn.disabled = false;
  }
}

function autoResize() {
  el.chatInput.style.height = "auto";
  el.chatInput.style.height = `${Math.min(el.chatInput.scrollHeight, 120)}px`;
}

// Events
el.chatForm.addEventListener("submit", (e) => { e.preventDefault(); sendMessage(el.chatInput.value); });
el.chatInput.addEventListener("input", autoResize);
el.chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(el.chatInput.value); }
});
document.querySelectorAll(".starter-chip").forEach((c) => {
  c.addEventListener("click", () => sendMessage(c.dataset.prompt || c.textContent));
});

el.toggleSpeechBtn.addEventListener("click", () => {
  state.settings.speechEnabled = !state.settings.speechEnabled;
  saveJson(STORAGE_KEYS.settings, state.settings);
  if (!state.settings.speechEnabled) stopAudio();
  applyBranding();
});

el.replayLastBtn.addEventListener("click", () => {
  if (state.lastSpokenText) speakWithStudioTTS(state.lastSpokenText, state.lastMood);
});

el.toggleChatBtn.addEventListener("click", () => {
  el.chatPanel.classList.toggle("hidden");
  setTimeout(() => window.dispatchEvent(new Event("resize")), 40);
});

el.zoomInBtn.addEventListener("click", () => stage.zoom(-0.35));
el.zoomOutBtn.addEventListener("click", () => stage.zoom(0.35));
document.querySelectorAll("[data-cam]").forEach((b) => {
  b.addEventListener("click", () => stage.setCameraPreset(b.dataset.cam));
});

document.querySelectorAll("[data-theme]").forEach((b) => {
  b.addEventListener("click", () => {
    state.appearance.theme = b.dataset.theme;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
    stage.applyTheme(b.dataset.theme);
    applyBranding();
  });
});

el.settingLight.addEventListener("input", () => {
  const v = Number(el.settingLight.value);
  el.lightVal.textContent = v.toFixed(2);
  state.appearance.brightness = v;
  stage.setBrightness(v);
  saveJson(STORAGE_KEYS.appearance, state.appearance);
});

el.settingMotion.addEventListener("change", () => {
  state.appearance.motionEnabled = el.settingMotion.checked;
  stage.setMotionEnabled(el.settingMotion.checked);
  saveJson(STORAGE_KEYS.appearance, state.appearance);
});

el.modelUploadInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  el.uploadStatus.textContent = "Loading...";
  await stage.loadFile(file);
  el.resetModelBtn.classList.remove("hidden");
  el.uploadStatus.textContent = `Switched to ${file.name}`;
});

el.resetModelBtn.addEventListener("click", async () => {
  await stage.resetToDefault();
  el.resetModelBtn.classList.add("hidden");
  el.uploadStatus.textContent = "";
});

el.openAvatarBtn.addEventListener("click", () => openDrawer("avatarDrawer"));
el.openMemoryBtn.addEventListener("click", () => { renderMemories(); openDrawer("memoryDrawer"); });
el.openSettingsBtn.addEventListener("click", () => { syncForms(); openDrawer("settingsDrawer"); });
el.backdrop.addEventListener("click", closeDrawers);
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeDrawers));

el.settingDirectness.addEventListener("input", () => (el.directnessVal.textContent = el.settingDirectness.value));
el.settingWarmth.addEventListener("input", () => (el.warmthVal.textContent = el.settingWarmth.value));
el.settingHumor.addEventListener("input", () => (el.humorVal.textContent = el.settingHumor.value));

el.testVoiceBtn.addEventListener("click", () => {
  state.settings.ttsVoice = el.settingTtsVoice.value;
  state.settings.voiceStyle = el.settingVoiceStyle.value.trim();
  state.settings.useStudioTts = el.settingUseStudioTts.checked;
  state.settings.speechEnabled = true;
  applyBranding();
  el.voiceTestStatus.textContent = "Generating studio voice preview...";
  speakWithStudioTTS("Hey! Wait—tell me honestly, does my voice sound way smoother and more real now?", "playful");
});

el.saveSettingsBtn.addEventListener("click", () => {
  state.settings = {
    ...state.settings,
    name: el.settingName.value.trim() || DEFAULT_SETTINGS.name,
    preset: el.settingPreset.value,
    directness: Number(el.settingDirectness.value),
    warmth: Number(el.settingWarmth.value),
    humor: Number(el.settingHumor.value),
    ttsVoice: el.settingTtsVoice.value,
    voiceStyle: el.settingVoiceStyle.value.trim(),
    wakeWord: (document.getElementById("settingWakeWord")?.value.trim().toLowerCase()) || "hello",
    useStudioTts: el.settingUseStudioTts.checked,
    systemPrompt: el.settingPrompt.value.trim(),
    contextNotes: el.settingContext.value.trim()
  };
  saveJson(STORAGE_KEYS.settings, state.settings);
  applyBranding();
  renderMessages();
  closeDrawers();
});

el.resetSettingsBtn.addEventListener("click", () => {
  state.settings = { ...DEFAULT_SETTINGS };
  saveJson(STORAGE_KEYS.settings, state.settings);
  syncForms();
  applyBranding();
});

el.memoryForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = el.memoryInput.value.trim();
  if (!text) return;
  state.memories.push({ text, createdAt: new Date().toISOString() });
  saveJson(STORAGE_KEYS.memories, state.memories);
  el.memoryInput.value = "";
  renderMemories();
});

el.clearMemoryBtn.addEventListener("click", () => {
  state.memories = [];
  saveJson(STORAGE_KEYS.memories, state.memories);
  renderMemories();
});

el.clearChatBtn.addEventListener("click", () => {
  stopAudio();
  state.messages = [];
  saveJson(STORAGE_KEYS.messages, state.messages);
  renderMessages();
});

el.exportBtn.addEventListener("click", () => {
  if (!state.messages.length) return;
  const lines = state.messages.map((m) => `${m.role === "user" ? "You" : state.settings.name}: ${m.content}`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\n\n")], { type: "text/plain;charset=utf-8" }));
  a.download = `${(state.settings.name || "biboo").toLowerCase()}-chat.txt`;
  a.click();
});

applyBranding();
syncForms();
renderMessages();
renderMemories();
checkStatus();


[
  ["settingHairLift", "hairLiftVal", "hairLift", "lift"],
  ["settingHairBack", "hairBackVal", "hairBack", "back"],
  ["settingHairSide", "hairSideVal", "hairSide", "side"]
].forEach(([inpId, valId, storeKey, stageKey]) => {
  el[inpId].addEventListener("input", () => {
    const v = Number(el[inpId].value);
    el[valId].textContent = v.toFixed(2);
    state.appearance[storeKey] = v;
    stage.setHairOffset({ [stageKey]: v });
    saveJson(STORAGE_KEYS.appearance, state.appearance);
  });
});


const gestureGrid = document.getElementById("gestureGrid");
if (gestureGrid) {
  GESTURE_LIST.forEach((g) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "style-chip";
    btn.textContent = g.label;
    btn.addEventListener("click", () => stage.playGesture(g.id, 2.8));
    gestureGrid.appendChild(btn);
  });
}


// Custom animations folder (animations/manifest.json) + direct .vrma/.glb upload
const customAnimList = document.getElementById("customAnimList");
const animUploadInput = document.getElementById("animUploadInput");
const stopCustomAnimBtn = document.getElementById("stopCustomAnimBtn");
const customAnimStatus = document.getElementById("customAnimStatus");

async function loadCustomAnimManifest() {
  if (!customAnimList) return;
  try {
    const res = await fetch("./animations/manifest.json");
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data.animations) ? data.animations : [];
    customAnimList.innerHTML = "";
    list.forEach((item) => {
      if (!item.file) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "style-chip";
      btn.textContent = item.label || item.file;
      btn.addEventListener("click", async () => {
        try {
          const r = await stage.playCustomAnimation(`./animations/${item.file}`, item.file);
          customAnimStatus.textContent = `Playing: ${r.label}`;
          stopCustomAnimBtn?.classList.remove("hidden");
        } catch (err) {
          customAnimStatus.textContent = err.message;
        }
      });
      customAnimList.appendChild(btn);
    });
  } catch {
    // Optional manifest
  }
}

if (animUploadInput) {
  animUploadInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    customAnimStatus.textContent = `Loading ${file.name}...`;
    try {
      const r = await stage.playCustomAnimation(file, file.name);
      customAnimStatus.textContent = `Playing: ${r.label}`;
      stopCustomAnimBtn?.classList.remove("hidden");
    } catch (err) {
      customAnimStatus.textContent = err.message;
    }
  });
}

if (stopCustomAnimBtn) {
  stopCustomAnimBtn.addEventListener("click", () => {
    stage.stopCustomAnimation();
    stopCustomAnimBtn.classList.add("hidden");
    customAnimStatus.textContent = "Returned to built-in animations.";
  });
}

loadCustomAnimManifest();

// Hair & Wing Physics UI bindings
const physToggle = document.getElementById("settingPhysicsEnabled");
if (physToggle) {
  physToggle.checked = state.appearance.physicsEnabled !== false;
  physToggle.addEventListener("change", () => {
    state.appearance.physicsEnabled = physToggle.checked;
    stage.setPhysicsConfig({ enabled: physToggle.checked });
    saveJson(STORAGE_KEYS.appearance, state.appearance);
  });
}
[
  ["settingPhysBounce", "physBounceVal", "physicsBounce", "bounce", 2],
  ["settingPhysStiff", "physStiffVal", "physicsStiffness", "stiffness", 0],
  ["settingPhysWind", "physWindVal", "physicsWind", "wind", 2]
].forEach(([id, valId, storeKey, cfgKey, digits]) => {
  const inp = document.getElementById(id);
  const lbl = document.getElementById(valId);
  if (!inp || !lbl) return;
  if (state.appearance[storeKey] !== undefined) {
    inp.value = state.appearance[storeKey];
    lbl.textContent = Number(inp.value).toFixed(digits);
  }
  inp.addEventListener("input", () => {
    const v = Number(inp.value);
    lbl.textContent = v.toFixed(digits);
    state.appearance[storeKey] = v;
    stage.setPhysicsConfig({ [cfgKey]: v });
    saveJson(STORAGE_KEYS.appearance, state.appearance);
  });
});

// Custom Background Wallpaper & Gradient Controls
const bgWallpaper = document.getElementById("bgWallpaper");
const bgColorTop = document.getElementById("bgColorTop");
const bgColorBot = document.getElementById("bgColorBot");
const bgBlurInput = document.getElementById("settingBgBlur");
const bgBlurVal = document.getElementById("bgBlurVal");
const bgDimInput = document.getElementById("settingBgDim");
const bgDimVal = document.getElementById("bgDimVal");
const bgUploadInput = document.getElementById("bgUploadInput");
const resetBgBtn = document.getElementById("resetBgBtn");

function applyBackgroundSettings() {
  const img = state.appearance.bgImage || "";
  const blur = Number(state.appearance.bgBlur ?? 0);
  const dim = Number(state.appearance.bgDim ?? 20);
  if (bgBlurInput) { bgBlurInput.value = blur; bgBlurVal.textContent = `${blur}px`; }
  if (bgDimInput) { bgDimInput.value = dim; bgDimVal.textContent = `${dim}%`; }

  if (state.appearance.bgTop && state.appearance.bgBot) {
    document.body.style.background = `radial-gradient(circle at 38% 30%, ${state.appearance.bgTop}, ${state.appearance.bgBot} 76%)`;
    if (bgColorTop) bgColorTop.value = state.appearance.bgTop;
    if (bgColorBot) bgColorBot.value = state.appearance.bgBot;
  } else {
    document.body.style.background = "";
  }

  if (bgWallpaper) {
    if (img) {
      bgWallpaper.style.backgroundImage = `linear-gradient(rgba(0,0,0,${dim/100}), rgba(0,0,0,${dim/100})), url(${img})`;
      bgWallpaper.style.filter = blur ? `blur(${blur}px)` : "";
      resetBgBtn?.classList.remove("hidden");
    } else {
      bgWallpaper.style.backgroundImage = "";
      bgWallpaper.style.filter = "";
    }
  }
}

bgColorTop?.addEventListener("input", () => {
  state.appearance.bgTop = bgColorTop.value;
  state.appearance.bgBot = bgColorBot.value;
  saveJson(STORAGE_KEYS.appearance, state.appearance);
  applyBackgroundSettings();
});
bgColorBot?.addEventListener("input", () => {
  state.appearance.bgTop = bgColorTop.value;
  state.appearance.bgBot = bgColorBot.value;
  saveJson(STORAGE_KEYS.appearance, state.appearance);
  applyBackgroundSettings();
});
bgBlurInput?.addEventListener("input", () => {
  state.appearance.bgBlur = Number(bgBlurInput.value);
  saveJson(STORAGE_KEYS.appearance, state.appearance);
  applyBackgroundSettings();
});
bgDimInput?.addEventListener("input", () => {
  state.appearance.bgDim = Number(bgDimInput.value);
  saveJson(STORAGE_KEYS.appearance, state.appearance);
  applyBackgroundSettings();
});
bgUploadInput?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state.appearance.bgImage = String(reader.result);
      saveJson(STORAGE_KEYS.appearance, state.appearance);
    } catch {
      // If image is too large for localStorage, still apply for this session
      state.appearance.bgImage = String(reader.result);
    }
    applyBackgroundSettings();
  };
  reader.readAsDataURL(file);
});
resetBgBtn?.addEventListener("click", () => {
  delete state.appearance.bgImage;
  delete state.appearance.bgTop;
  delete state.appearance.bgBot;
  saveJson(STORAGE_KEYS.appearance, state.appearance);
  applyBackgroundSettings();
  resetBgBtn.classList.add("hidden");
});

applyBackgroundSettings();


// Dressing Room: toggle accessories & outfit color tint
document.querySelectorAll("#dressingToggles [data-part]").forEach((btn) => {
  const part = btn.dataset.part;
  const savedMap = state.appearance.parts || {};
  if (savedMap[part] === false) {
    btn.classList.remove("active");
    setTimeout(() => stage.setPartVisible(part, false), 600);
  }
  btn.addEventListener("click", () => {
    const nowOn = !btn.classList.contains("active");
    btn.classList.toggle("active", nowOn);
    stage.setPartVisible(part, nowOn);
    state.appearance.parts = { ...(state.appearance.parts || {}), [part]: nowOn };
    saveJson(STORAGE_KEYS.appearance, state.appearance);
  });
});

document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((btn) => {
  const savedTint = state.appearance.outfitTint || "#ffffff";
  btn.classList.toggle("active", btn.dataset.tint === savedTint);
  if (btn.dataset.tint === savedTint) {
    setTimeout(() => stage.setOutfitTint(savedTint), 600);
  }
  btn.addEventListener("click", () => {
    const tint = btn.dataset.tint;
    document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    stage.setOutfitTint(tint);
    state.appearance.outfitTint = tint;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
  });
});

// Hands-free Wake Word Listener ("hello") using Web SpeechRecognition
const toggleWakeBtn = document.getElementById("toggleWakeBtn");
const wakeLabel = document.getElementById("wakeLabel");
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let wakeEnabled = false;
let lastWakeAt = 0;

function updateWakeUI() {
  if (!toggleWakeBtn) return;
  toggleWakeBtn.classList.toggle("listening", wakeEnabled);
  if (wakeLabel) wakeLabel.textContent = wakeEnabled ? "Listening…" : `Wake: ${state.settings.wakeWord || "Hello"}`;
}

async function startWakeWord() {
  if (!SpeechRec) {
    alert("Your browser doesn't support SpeechRecognition. Try Chrome on desktop or Android.");
    return;
  }
  try {
    // Explicitly prompt for mic permission cleanly on click
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    alert("Microphone permission is required for the wake word.");
    return;
  }

  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  recognition.onresult = (event) => {
    if (state.busy || (activeAudio && !activeAudio.paused)) return;
    const result = event.results[event.results.length - 1];
    if (!result) return;
    const transcript = result[0].transcript.trim().toLowerCase();
    const wake = (state.settings.wakeWord || "hello").toLowerCase().trim();
    const idx = transcript.indexOf(wake);
    if (idx === -1) return;

    const now = Date.now();
    if (now - lastWakeAt < 3500) return;

    const after = transcript.slice(idx + wake.length).replace(/^[,.\s]+/, "").trim();
    // Respond quickly (< ~1s): fire immediately on final result or short wake phrase
    if (result.isFinal || after.length === 0) {
      lastWakeAt = now;
      stage.playGesture("wave", 2.8);
      setMood("happy");
      sendMessage(after || "Hello!");
    }
  };

  recognition.onend = () => {
    if (wakeEnabled) {
      setTimeout(() => {
        try { recognition?.start(); } catch {}
      }, 300);
    }
  };

  recognition.onerror = () => {
    // Quietly retry if transient
  };

  wakeEnabled = true;
  updateWakeUI();
  try { recognition.start(); } catch {}
}

function stopWakeWord() {
  wakeEnabled = false;
  updateWakeUI();
  try { recognition?.stop(); } catch {}
}

toggleWakeBtn?.addEventListener("click", () => {
  if (wakeEnabled) stopWakeWord();
  else startWakeWord();
});
