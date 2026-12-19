const STORAGE_KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "candid_ai_settings_v1",
  memories: "candid_ai_memories_v1"
};

const DEFAULT_SETTINGS = {
  name: "Candid",
  preset: "candid",
  directness: 4,
  warmth: 4,
  humor: 2,
  systemPrompt:
    "Give honest, grounded answers without lecturing or flattery. If you don't know something, admit it plainly. Match the user's energy naturally and favor everyday language over corporate jargon.",
  contextNotes: ""
};

const PRESET_SUBTITLES = {
  candid: "Honest voice. Local memory.",
  journal: "Calm reflection. Local memory.",
  creative: "Sharp ideas. Real pushback.",
  guide: "Clear answers. Grounded tone."
};

let state = {
  messages: loadJson(STORAGE_KEYS.messages, []),
  settings: { ...DEFAULT_SETTINGS, ...loadJson(STORAGE_KEYS.settings, {}) },
  memories: loadJson(STORAGE_KEYS.memories, []),
  apiConfigured: false,
  modelName: "checking",
  busy: false
};

const el = {
  statusDot: document.getElementById("statusDot"),
  aiTitle: document.getElementById("aiTitle"),
  aiSubtitle: document.getElementById("aiSubtitle"),
  memoryCount: document.getElementById("memoryCount"),
  modeBanner: document.getElementById("modeBanner"),
  modeBannerText: document.getElementById("modeBannerText"),
  chatScroll: document.getElementById("chatScroll"),
  emptyState: document.getElementById("emptyState"),
  messages: document.getElementById("messages"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  sendBtn: document.getElementById("sendBtn"),
  modelTag: document.getElementById("modelTag"),
  exportBtn: document.getElementById("exportBtn"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  backdrop: document.getElementById("backdrop"),
  settingsDrawer: document.getElementById("settingsDrawer"),
  memoryDrawer: document.getElementById("memoryDrawer"),
  openSettingsBtn: document.getElementById("openSettingsBtn"),
  openMemoryBtn: document.getElementById("openMemoryBtn"),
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

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function applyBranding() {
  const title = state.settings.name || "Candid";
  el.aiTitle.textContent = title;
  el.aiSubtitle.textContent = PRESET_SUBTITLES[state.settings.preset] || PRESET_SUBTITLES.candid;
  document.title = `${title} — An Authentic AI`;
  el.memoryCount.textContent = String(state.memories.length);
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
  el.settingPrompt.value = state.settings.systemPrompt;
  el.settingContext.value = state.settings.contextNotes;
}

function renderMessages() {
  el.messages.innerHTML = "";
  const hasMessages = state.messages.length > 0;
  el.emptyState.classList.toggle("hidden", hasMessages);

  for (const msg of state.messages) {
    const wrapper = document.createElement("div");
    wrapper.className = `msg ${msg.role}${msg.demo ? " demo-msg" : ""}${msg.error ? " error-msg" : ""}`;

    const role = document.createElement("span");
    role.className = "msg-role";
    role.textContent =
      msg.role === "user"
        ? "You"
        : `${state.settings.name || "Candid"}${msg.demo ? " · Demo" : ""}`;

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.textContent = msg.content;

    wrapper.appendChild(role);
    wrapper.appendChild(bubble);
    el.messages.appendChild(wrapper);
  }

  el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
}

function renderMemories() {
  el.memoryList.innerHTML = "";
  el.memoryCount.textContent = String(state.memories.length);

  if (state.memories.length === 0) {
    const empty = document.createElement("li");
    empty.className = "memory-empty";
    empty.textContent = "No saved memories yet. Add a preference, project detail, or fact you want me to keep in mind.";
    el.memoryList.appendChild(empty);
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
    del.setAttribute("aria-label", "Remove memory");
    del.addEventListener("click", () => {
      state.memories.splice(idx, 1);
      saveJson(STORAGE_KEYS.memories, state.memories);
      renderMemories();
    });

    li.appendChild(span);
    li.appendChild(del);
    el.memoryList.appendChild(li);
  });
}

function openDrawer(drawerId) {
  el.backdrop.classList.remove("hidden");
  el.settingsDrawer.classList.add("hidden");
  el.memoryDrawer.classList.add("hidden");
  document.getElementById(drawerId).classList.remove("hidden");
}

function closeDrawers() {
  el.backdrop.classList.add("hidden");
  el.settingsDrawer.classList.add("hidden");
  el.memoryDrawer.classList.add("hidden");
}

function generateDemoReply(userText) {
  const name = state.settings.name || "Candid";
  const hasContext = Boolean(state.settings.contextNotes.trim());
  const memCount = state.memories.length;

  return [
    `I'm ${name}, currently running in local Demo Mode because no GEMINI_API_KEY is connected yet.`,
    "",
    `You said: "${userText}"`,
    "",
    `Right now I'm configured in "${state.settings.preset}" mode (Directness ${state.settings.directness}/5, Warmth ${state.settings.warmth}/5, Humor ${state.settings.humor}/5), with ${memCount} saved ${memCount === 1 ? "memory" : "memories"} and ${hasContext ? "your personal context notes loaded." : "no personal context notes yet."}`,
    "",
    "Once you add GEMINI_API_KEY in Vercel → Settings → Environment Variables and redeploy, every message here gets a real AI reply shaped by those exact settings."
  ].join("\n");
}

async function checkStatus() {
  try {
    const res = await fetch("/api/chat", { method: "GET" });
    if (!res.ok) throw new Error("No backend");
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
    el.modelTag.textContent = "Demo mode (no API key yet)";
  }
}

async function sendMessage(rawText) {
  const text = rawText.trim();
  if (!text || state.busy) return;

  state.busy = true;
  el.sendBtn.disabled = true;
  el.chatInput.value = "";
  autoResize();

  state.messages.push({ role: "user", content: text });
  saveJson(STORAGE_KEYS.messages, state.messages);
  renderMessages();

  const typingIdx = state.messages.push({ role: "assistant", content: "..." }) - 1;
  renderMessages();

  try {
    const historyToSend = state.messages.slice(0, typingIdx);
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: historyToSend,
        settings: state.settings,
        memories: state.memories
      })
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 503 && data.demo) {
      state.messages[typingIdx] = {
        role: "assistant",
        content: generateDemoReply(text),
        demo: true
      };
    } else if (!res.ok) {
      state.messages[typingIdx] = {
        role: "assistant",
        content: `Couldn't reach the AI backend: ${data.error || `HTTP ${res.status}`}`,
        error: true
      };
    } else {
      state.messages[typingIdx] = {
        role: "assistant",
        content: data.reply
      };
      if (!state.apiConfigured) {
        state.apiConfigured = true;
        el.statusDot.className = "status-dot live";
        el.modeBanner.classList.add("hidden");
        el.modelTag.textContent = `Live · ${data.model || state.modelName}`;
      }
    }
  } catch {
    state.messages[typingIdx] = {
      role: "assistant",
      content: generateDemoReply(text),
      demo: true
    };
  } finally {
    saveJson(STORAGE_KEYS.messages, state.messages);
    renderMessages();
    state.busy = false;
    el.sendBtn.disabled = false;
    el.chatInput.focus();
  }
}

function autoResize() {
  el.chatInput.style.height = "auto";
  el.chatInput.style.height = `${Math.min(el.chatInput.scrollHeight, 140)}px`;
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
  chip.addEventListener("click", () => {
    sendMessage(chip.dataset.prompt || chip.textContent);
  });
});

el.openSettingsBtn.addEventListener("click", () => {
  syncSettingsForm();
  openDrawer("settingsDrawer");
});

el.openMemoryBtn.addEventListener("click", () => {
  renderMemories();
  openDrawer("memoryDrawer");
});

el.backdrop.addEventListener("click", closeDrawers);
document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", closeDrawers);
});

el.settingDirectness.addEventListener("input", () => (el.directnessVal.textContent = el.settingDirectness.value));
el.settingWarmth.addEventListener("input", () => (el.warmthVal.textContent = el.settingWarmth.value));
el.settingHumor.addEventListener("input", () => (el.humorVal.textContent = el.settingHumor.value));

el.saveSettingsBtn.addEventListener("click", () => {
  state.settings = {
    name: el.settingName.value.trim() || DEFAULT_SETTINGS.name,
    preset: el.settingPreset.value,
    directness: Number(el.settingDirectness.value),
    warmth: Number(el.settingWarmth.value),
    humor: Number(el.settingHumor.value),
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
  renderMessages();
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
  state.messages = [];
  saveJson(STORAGE_KEYS.messages, state.messages);
  renderMessages();
});

el.exportBtn.addEventListener("click", () => {
  if (state.messages.length === 0) return;
  const lines = state.messages.map((m) => `${m.role === "user" ? "You" : state.settings.name}: ${m.content}`);
  const blob = new Blob([lines.join("\n\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(state.settings.name || "candid").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-chat.txt`;
  a.click();
  URL.revokeObjectURL(url);
});

// Init
applyBranding();
syncSettingsForm();
renderMessages();
renderMemories();
checkStatus();
