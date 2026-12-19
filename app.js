import { VTuberStage } from "./avatar.js";

const STORAGE_KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "candid_ai_settings_v2",
  memories: "candid_ai_memories_v1",
  appearance: "candid_ai_appearance_v2"
};

const DEFAULT_SETTINGS = {
  name: "Mina",
  preset: "vtuber",
  directness: 4,
  warmth: 4,
  humor: 3,
  speechEnabled: true,
  voiceName: "",
  speechRate: 1.0,
  speechPitch: 1.12,
  systemPrompt:
    "Sound like a real person talking on mic—warm, candid, expressive, and natural. Skip corporate filler and keep replies punchy unless asked to go deep.",
  contextNotes: ""
};

const DEFAULT_APPEARANCE = {
  theme: "neon",
  hairColor: "#f4b8c8",
  eyeColor: "#7c6cff",
  outfitColor: "#ff6b9d"
};

const PRESET_SUBTITLES = {
  vtuber: "Live VTuber Companion",
  candid: "Honest Voice · 3D Avatar",
  streamer: "Playful Co-Host",
  confidante: "Calm & Real"
};

let state = {
  messages: loadJson(STORAGE_KEYS.messages, []),
  settings: { ...DEFAULT_SETTINGS, ...loadJson(STORAGE_KEYS.settings, {}) },
  appearance: { ...DEFAULT_APPEARANCE, ...loadJson(STORAGE_KEYS.appearance, {}) },
  memories: loadJson(STORAGE_KEYS.memories, []),
  apiConfigured: false,
  modelName: "checking",
  busy: false,
  tracking: true
};

const el = {
  statusDot: document.getElementById("statusDot"),
  aiTitle: document.getElementById("aiTitle"),
  aiSubtitle: document.getElementById("aiSubtitle"),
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
  toggleChatBtn: document.getElementById("toggleChatBtn"),
  openAvatarBtn: document.getElementById("openAvatarBtn"),
  openMemoryBtn: document.getElementById("openMemoryBtn"),
  openSettingsBtn: document.getElementById("openSettingsBtn"),
  backdrop: document.getElementById("backdrop"),
  exportBtn: document.getElementById("exportBtn"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  zoomInBtn: document.getElementById("zoomInBtn"),
  zoomOutBtn: document.getElementById("zoomOutBtn"),
  trackToggleBtn: document.getElementById("trackToggleBtn"),
  vrmUploadInput: document.getElementById("vrmUploadInput"),
  resetAvatarModelBtn: document.getElementById("resetAvatarModelBtn"),
  vrmStatus: document.getElementById("vrmStatus"),
  settingName: document.getElementById("settingName"),
  settingPreset: document.getElementById("settingPreset"),
  settingDirectness: document.getElementById("settingDirectness"),
  settingWarmth: document.getElementById("settingWarmth"),
  settingHumor: document.getElementById("settingHumor"),
  directnessVal: document.getElementById("directnessVal"),
  warmthVal: document.getElementById("warmthVal"),
  humorVal: document.getElementById("humorVal"),
  settingVoiceName: document.getElementById("settingVoiceName"),
  settingRate: document.getElementById("settingRate"),
  settingPitch: document.getElementById("settingPitch"),
  rateVal: document.getElementById("rateVal"),
  pitchVal: document.getElementById("pitchVal"),
  testVoiceBtn: document.getElementById("testVoiceBtn"),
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

// Initialize 3D VTuber Stage
const stage = new VTuberStage(document.getElementById("avatarCanvas"), state.appearance);

// Speech + Lip-sync engine
let lipPulseTimer = null;
function stopSpeaking() {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  clearInterval(lipPulseTimer);
  lipPulseTimer = null;
  stage.setSpeakingLevel(0);
  el.captionBar.classList.add("hidden");
}

function pickPreferredFemaleVoice(voices) {
  if (state.settings.voiceName) {
    const saved = voices.find((v) => v.name === state.settings.voiceName);
    if (saved) return saved;
  }
  const preferred = [
    /Google US English/i,
    /Samantha/i,
    /Aria/i,
    /Jenny/i,
    /Sonia/i,
    /Zira/i,
    /Ava/i,
    /Female/i
  ];
  for (const rx of preferred) {
    const match = voices.find((v) => rx.test(v.name));
    if (match) return match;
  }
  return voices.find((v) => /^en/i.test(v.lang)) || voices[0] || null;
}

function populateVoices() {
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;
  el.settingVoiceName.innerHTML = "";
  const autoOpt = document.createElement("option");
  autoOpt.value = "";
  autoOpt.textContent = "Auto (natural female voice)";
  el.settingVoiceName.appendChild(autoOpt);

  voices.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v.name;
    opt.textContent = `${v.name} (${v.lang})`;
    if (v.name === state.settings.voiceName) opt.selected = true;
    el.settingVoiceName.appendChild(opt);
  });
}

if ("speechSynthesis" in window) {
  populateVoices();
  window.speechSynthesis.addEventListener("voiceschanged", populateVoices);
}

function speakText(text) {
  if (!state.settings.speechEnabled || !("speechSynthesis" in window) || !text) {
    return;
  }
  stopSpeaking();

  const clean = text.replace(/[*_`#>]/g, "").trim();
  const utter = new SpeechSynthesisUtterance(clean);
  const voices = window.speechSynthesis.getVoices();
  const voice = pickPreferredFemaleVoice(voices);
  if (voice) utter.voice = voice;
  utter.rate = Number(state.settings.speechRate || 1.0);
  utter.pitch = Number(state.settings.speechPitch || 1.12);

  el.captionText.textContent = clean.length > 130 ? `${clean.slice(0, 127)}...` : clean;
  el.captionBar.classList.remove("hidden");
  stage.setSpeakingLevel(0.85);

  lipPulseTimer = setInterval(() => {
    stage.setSpeakingLevel(0.55 + Math.random() * 0.45);
  }, 110);

  utter.onboundary = () => {
    stage.setSpeakingLevel(0.95);
  };
  utter.onend = () => stopSpeaking();
  utter.onerror = () => stopSpeaking();

  window.speechSynthesis.speak(utter);
}

function applyBranding() {
  const name = state.settings.name || "Mina";
  el.aiTitle.textContent = name;
  el.emptyName.textContent = name;
  el.aiSubtitle.textContent = PRESET_SUBTITLES[state.settings.preset] || PRESET_SUBTITLES.vtuber;
  document.title = `${name} — 3D VTuber AI`;
  document.body.dataset.theme = state.appearance.theme || "neon";
  el.speechIcon.textContent = state.settings.speechEnabled ? "🔊" : "🔇";
  el.memoryCount.textContent = String(state.memories.length);
  highlightSwatches();
}

function highlightSwatches() {
  document.querySelectorAll("[data-theme]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.theme === state.appearance.theme);
  });
  document.querySelectorAll("[data-hair]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.hair === state.appearance.hairColor);
  });
  document.querySelectorAll("[data-eye]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.eye === state.appearance.eyeColor);
  });
  document.querySelectorAll("[data-outfit]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.outfit === state.appearance.outfitColor);
  });
}

function setMood(mood) {
  const label = mood || "calm";
  el.moodPill.textContent = label;
  stage.setMood(label);
}

function syncSettingsForm() {
  el.settingName.value = state.settings.name;
  el.settingPreset.value = state.settings.preset;
  el.settingDirectness.value = state.settings.directness;
  el.settingWarmth.value = state.settings.warmth;
  el.settingHumor.value = state.settings.humor;
  el.directnessVal.textContent = state.settings.directness;
  el.warmthVal.textContent = state.settings.warmth;
  el.humorVal.textContent = state.settings.humor;
  el.settingRate.value = state.settings.speechRate;
  el.settingPitch.value = state.settings.speechPitch;
  el.rateVal.textContent = Number(state.settings.speechRate).toFixed(2);
  el.pitchVal.textContent = Number(state.settings.speechPitch).toFixed(2);
  el.settingPrompt.value = state.settings.systemPrompt;
  el.settingContext.value = state.settings.contextNotes;
  populateVoices();
}

function renderMessages() {
  el.messages.innerHTML = "";
  el.emptyState.classList.toggle("hidden", state.messages.length > 0);
  for (const m of state.messages) {
    const wrap = document.createElement("div");
    wrap.className = `msg ${m.role}${m.demo ? " demo-msg" : ""}${m.error ? " error-msg" : ""}`;

    const role = document.createElement("span");
    role.className = "msg-role";
    role.textContent = m.role === "user" ? "You" : `${state.settings.name}${m.demo ? " · Demo" : ""}`;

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
    state.modelName = "demo-mode";
  }

  if (state.apiConfigured) {
    el.statusDot.className = "status-dot live";
    el.modeBanner.classList.add("hidden");
    el.modelTag.textContent = `Live · ${state.modelName}`;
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
      const demoReply = `Hey! I'm ${state.settings.name}, running in Demo Mode right now. Add GEMINI_API_KEY in Vercel to hear my real live answers!`;
      state.messages[typingIdx] = { role: "assistant", content: demoReply, demo: true };
      setMood("playful");
      speakText(demoReply);
    } else if (!res.ok) {
      state.messages[typingIdx] = {
        role: "assistant",
        content: `Couldn't reach the backend: ${data.error || `HTTP ${res.status}`}`,
        error: true
      };
      setMood("surprised");
    } else {
      state.messages[typingIdx] = { role: "assistant", content: data.reply };
      setMood(data.mood || "happy");
      speakText(data.reply);
    }
  } catch {
    const fallback = `Hey! I'm ${state.settings.name} in local preview. Once deployed with GEMINI_API_KEY on Vercel, we'll chat live!`;
    state.messages[typingIdx] = { role: "assistant", content: fallback, demo: true };
    setMood("playful");
    speakText(fallback);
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

// Event bindings
el.chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendMessage(el.chatInput.value);
});
el.chatInput.addEventListener("input", autoResize);
el.chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage(el.chatInput.value);
  }
});

document.querySelectorAll(".starter-chip").forEach((chip) => {
  chip.addEventListener("click", () => sendMessage(chip.dataset.prompt || chip.textContent));
});

el.toggleSpeechBtn.addEventListener("click", () => {
  state.settings.speechEnabled = !state.settings.speechEnabled;
  saveJson(STORAGE_KEYS.settings, state.settings);
  if (!state.settings.speechEnabled) stopSpeaking();
  applyBranding();
});

el.toggleChatBtn.addEventListener("click", () => {
  el.chatPanel.classList.toggle("hidden");
  setTimeout(() => window.dispatchEvent(new Event("resize")), 40);
});

el.zoomInBtn.addEventListener("click", () => stage.zoom(-0.35));
el.zoomOutBtn.addEventListener("click", () => stage.zoom(0.35));
document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => stage.setCameraPreset(btn.dataset.cam));
});
el.trackToggleBtn.addEventListener("click", () => {
  state.tracking = !state.tracking;
  stage.setTracking(state.tracking);
  el.trackToggleBtn.classList.toggle("active", state.tracking);
});

// Avatar Customization
document.querySelectorAll("[data-theme]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.appearance.theme = btn.dataset.theme;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
    stage.setAppearance({ theme: btn.dataset.theme });
    applyBranding();
  });
});
document.querySelectorAll("[data-hair]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.appearance.hairColor = btn.dataset.hair;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
    stage.setAppearance({ hairColor: btn.dataset.hair });
    highlightSwatches();
  });
});
document.querySelectorAll("[data-eye]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.appearance.eyeColor = btn.dataset.eye;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
    stage.setAppearance({ eyeColor: btn.dataset.eye });
    highlightSwatches();
  });
});
document.querySelectorAll("[data-outfit]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.appearance.outfitColor = btn.dataset.outfit;
    saveJson(STORAGE_KEYS.appearance, state.appearance);
    stage.setAppearance({ outfitColor: btn.dataset.outfit });
    highlightSwatches();
  });
});
document.querySelectorAll("[data-mood]").forEach((btn) => {
  btn.addEventListener("click", () => setMood(btn.dataset.mood));
});

el.vrmUploadInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  el.vrmStatus.textContent = "Loading VRM model...";
  try {
    await stage.loadCustomVRM(file);
    el.vrmStatus.textContent = `Loaded: ${file.name}`;
    el.resetAvatarModelBtn.classList.remove("hidden");
  } catch (err) {
    el.vrmStatus.textContent = `Could not load VRM: ${err.message}`;
  }
});

el.resetAvatarModelBtn.addEventListener("click", () => {
  stage.resetToBuiltIn();
  el.resetAvatarModelBtn.classList.add("hidden");
  el.vrmStatus.textContent = "";
});

// Drawers
el.openAvatarBtn.addEventListener("click", () => openDrawer("avatarDrawer"));
el.openMemoryBtn.addEventListener("click", () => {
  renderMemories();
  openDrawer("memoryDrawer");
});
el.openSettingsBtn.addEventListener("click", () => {
  syncSettingsForm();
  openDrawer("settingsDrawer");
});
el.backdrop.addEventListener("click", closeDrawers);
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeDrawers));

// Settings controls
el.settingDirectness.addEventListener("input", () => (el.directnessVal.textContent = el.settingDirectness.value));
el.settingWarmth.addEventListener("input", () => (el.warmthVal.textContent = el.settingWarmth.value));
el.settingHumor.addEventListener("input", () => (el.humorVal.textContent = el.settingHumor.value));
el.settingRate.addEventListener("input", () => (el.rateVal.textContent = Number(el.settingRate.value).toFixed(2)));
el.settingPitch.addEventListener("input", () => (el.pitchVal.textContent = Number(el.settingPitch.value).toFixed(2)));

el.testVoiceBtn.addEventListener("click", () => {
  state.settings.voiceName = el.settingVoiceName.value;
  state.settings.speechRate = Number(el.settingRate.value);
  state.settings.speechPitch = Number(el.settingPitch.value);
  setMood("happy");
  speakText(`Hey! This is how my voice sounds right now. Pretty natural, right?`);
});

el.saveSettingsBtn.addEventListener("click", () => {
  state.settings = {
    ...state.settings,
    name: el.settingName.value.trim() || DEFAULT_SETTINGS.name,
    preset: el.settingPreset.value,
    directness: Number(el.settingDirectness.value),
    warmth: Number(el.settingWarmth.value),
    humor: Number(el.settingHumor.value),
    voiceName: el.settingVoiceName.value,
    speechRate: Number(el.settingRate.value),
    speechPitch: Number(el.settingPitch.value),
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
  syncSettingsForm();
  applyBranding();
});

// Memory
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
  stopSpeaking();
  state.messages = [];
  saveJson(STORAGE_KEYS.messages, state.messages);
  renderMessages();
});

el.exportBtn.addEventListener("click", () => {
  if (!state.messages.length) return;
  const lines = state.messages.map((m) => `${m.role === "user" ? "You" : state.settings.name}: ${m.content}`);
  const blob = new Blob([lines.join("\n\n")], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(state.settings.name || "mina").toLowerCase()}-chat.txt`;
  a.click();
});

// Boot
applyBranding();
syncSettingsForm();
renderMessages();
renderMemories();
checkStatus();
