import { VTuberStage } from "./avatar.js";
import { detectGestureFromText, gestureFromMood, pickTalkGesture } from "./animations.js";

const KEYS = {
  messages: "candid_ai_messages_v1",
  settings: "biboo_ai_settings_v14",
  memories: "candid_ai_memories_v1",
  appearance: "biboo_ai_appearance_v14"
};

const DEFAULT_SETTINGS = {
  name: "Kasey",
  preset: "vtuber",
  speechEnabled: true,
  ttsVoice: "Kore",
  wakeWord: "Kasey",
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

const WARDROBE_ITEMS = [
  { key: "shirt", name: "Sleep Shirt", icon: "👕", locked: true },
  { key: "wings", name: "Wings", icon: "🪽" },
  { key: "headphones", name: "Headphones", icon: "🎧" },
  { key: "mask", name: "Sleep Mask", icon: "😴" },
  { key: "shoes", name: "Slippers", icon: " slippers".includes("slip") ? "🥿" : "👟" },
  { key: "socks", name: "Socks", icon: "🧦" },
  { key: "gems", name: "Crystals & Gems", icon: "💎" },
  { key: "jewelry", name: "Bracelet & Rings", icon: "📿" }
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
  customOutfits: []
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

// Audio + uninterrupted playback with browser voice fallback if TTS endpoint errors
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
  if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch {} }
  state.isSpeaking = false;
  stage.setSpeakingEnergy(0);
  if (!wakeOn) $("captionBar").classList.add("hidden");
  else if (listeningForCommand) showCaption('Listening to you…');
}

function showCaption(text) {
  $("captionText").textContent = text.length > 110 ? `${text.slice(0, 107)}…` : text;
  $("captionBar").classList.remove("hidden");
}

function speakBrowserFallback(text, mood) {
  if (!("speechSynthesis" in window)) { stopAudio(); return; }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.02;
    u.pitch = 1.1;
    state.isSpeaking = true;
    showCaption(text);
    stage.setSpeakingEnergy(0.65);
    talkTimer = setInterval(() => {
      if (!state.isSpeaking) return;
      stage.playGesture(pickTalkGesture(mood), 2.6);
    }, 3000);
    u.onend = () => stopAudio();
    u.onerror = () => stopAudio();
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

  try {
    showCaption(text);
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, mood, voice: state.settings.ttsVoice || "Kore" })
    });
    if (!res.ok) {
      $("voiceTestStatus").textContent = `Studio TTS unavailable (${res.status}) — using device voice`;
      speakBrowserFallback(text, mood);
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
    audio.addEventListener("error", () => speakBrowserFallback(text, mood));
    $("voiceTestStatus").textContent = `Speaking (${state.settings.ttsVoice})`;
    await audio.play();
  } catch {
    speakBrowserFallback(text, mood);
  }
}

// Device Mic & Wake Word ("Kasey" + phonetic speech-to-text variants)
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let wakeOn = false;
let listeningForCommand = false;
let commandUntil = 0;
let lastWakeAt = 0;
let restartTimer = null;

function getWakePatterns() {
  const custom = (state.settings.wakeWord || "Kasey").toLowerCase().trim();
  const variants = new Set([custom]);
  if (custom === "kasey" || custom === "casey") {
    ["kasey", "casey", "kacy", "kaycee", "kacie", "kaysie", "kc", "hey kasey", "hey casey", "hi kasey", "hi casey"].forEach((v) => variants.add(v));
  }
  return Array.from(variants).filter(Boolean).sort((a, b) => b.length - a.length);
}

function findWakeMatch(lowerText) {
  const patterns = getWakePatterns();
  for (const p of patterns) {
    const idx = lowerText.indexOf(p);
    if (idx !== -1) return { pattern: p, index: idx };
  }
  return null;
}

function setMicStatus(dotClass, msg) {
  $("micStatusDot").className = `status-dot ${dotClass}`;
  $("micStatusText").textContent = msg;
}

function updateWakeUI() {
  const wake = state.settings.wakeWord || "Kasey";
  const btn = $("toggleWakeBtn");
  btn.classList.toggle("listening", wakeOn);
  btn.title = wakeOn ? `Listening for "${wake}"` : `Wake word mic ("${wake}")`;
  $("enableMicBtn").textContent = wakeOn ? `Stop Mic ("${wake}")` : `Enable Mic ("${wake}")`;
  if (!wakeOn) setMicStatus("", `Mic off — tap 🎙️ or Enable Mic`);
}

function scheduleRestart() {
  clearTimeout(restartTimer);
  if (!wakeOn) return;
  restartTimer = setTimeout(() => {
    if (!wakeOn) return;
    try { recognition?.start(); } catch {}
  }, 260);
}

async function startWake() {
  if (!SpeechRec) {
    setMicStatus("err", "Speech recognition requires Chrome on desktop or Android.");
    alert("Speech recognition requires Chrome on desktop or Android.");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    setMicStatus("err", "Mic permission denied. Allow microphone access in browser settings.");
    alert("Allow microphone permission so Kasey can hear you.");
    return;
  }

  // Unlock AudioContext on user gesture so voice plays right away
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") await audioCtx.resume();
  } catch {}

  if (recognition) { try { recognition.abort(); } catch {} }
  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = navigator.language || "en-US";

  recognition.onstart = () => {
    setMicStatus("live", `Mic active · Say "${state.settings.wakeWord || "Kasey"}"`);
  };

  recognition.onresult = (event) => {
    // Never interrupt Kasey while she is thinking or speaking
    if (state.busy || state.isSpeaking) return;

    const res = event.results[event.results.length - 1];
    if (!res || !res[0]) return;
    const text = res[0].transcript.trim();
    const lower = text.toLowerCase();
    const match = findWakeMatch(lower);
    const now = Date.now();
    const inFollowup = listeningForCommand && now < commandUntil;

    if (!res.isFinal) {
      if (match || inFollowup) {
        showCaption(`Heard: "${text}"`);
      }
      return;
    }

    if (match && now - lastWakeAt > 1400) {
      lastWakeAt = now;
      const after = text.slice(match.index + match.pattern.length).replace(/^[,.\s]+/, "").trim();
      stage.playGesture("wave", 2.4);
      setMood("happy");
      if (after.length >= 2) {
        listeningForCommand = false;
        sendMessage(after);
      } else {
        listeningForCommand = true;
        commandUntil = now + 12000;
        showCaption("Yes? I'm listening…");
        setMicStatus("live", "Heard wake word · Ask your question now!");
      }
      return;
    }

    if (inFollowup && text.length >= 2) {
      listeningForCommand = false;
      sendMessage(text);
    }
  };

  recognition.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      setMicStatus("err", "Microphone permission blocked by browser.");
      stopWake();
      return;
    }
    if (e.error !== "no-speech" && e.error !== "aborted") {
      setMicStatus("demo", `Mic notice: ${e.error} — retrying…`);
    }
  };

  recognition.onend = () => {
    scheduleRestart();
  };

  wakeOn = true;
  updateWakeUI();
  setMicStatus("live", `Mic active · Say "${state.settings.wakeWord || "Kasey"}"`);
  showCaption(`Listening for "${state.settings.wakeWord || "Kasey"}"…`);
  setTimeout(() => { if (!state.isSpeaking && !listeningForCommand) $("captionBar").classList.add("hidden"); }, 2200);
  try { recognition.start(); } catch {}
}

function stopWake() {
  wakeOn = false;
  listeningForCommand = false;
  clearTimeout(restartTimer);
  updateWakeUI();
  if (!state.isSpeaking) $("captionBar").classList.add("hidden");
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

// Visual Changing Room rendering
function renderWardrobe() {
  const grid = $("wardrobeGrid");
  const strip = $("wearingStrip");
  grid.innerHTML = "";
  strip.innerHTML = "";

  let wornCount = 0;
  WARDROBE_ITEMS.forEach((item) => {
    const isWorn = item.locked ? true : (state.appearance.parts || {})[item.key] !== false;
    if (isWorn) {
      wornCount += 1;
      const badge = document.createElement("span");
      badge.className = "worn-badge";
      badge.textContent = `${item.icon} ${item.name}`;
      strip.appendChild(badge);
    }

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
    st.textContent = item.locked ? "Wearing · Color below" : (isWorn ? "Wearing" : "Removed");
    meta.append(name, st);
    top.append(icon, meta);

    const actions = document.createElement("div");
    actions.className = "wardrobe-actions";
    if (item.locked) {
      const hasCustom = state.customOutfits.some((o) => o.visible);
      const shirtHidden = (state.appearance.parts || {}).shirt === false && hasCustom;
      st.textContent = shirtHidden ? "Replaced by custom" : "Wearing · Color below";
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn-add";
      addBtn.textContent = "+ Add";
      addBtn.disabled = !shirtHidden;
      addBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: true };
        stage.setPartVisible("shirt", true);
        save(KEYS.appearance, state.appearance);
        renderWardrobe();
      };
      const remBtn = document.createElement("button");
      remBtn.type = "button";
      remBtn.className = "btn-remove";
      remBtn.textContent = hasCustom ? "Swap Off" : "Upload 1st";
      remBtn.disabled = shirtHidden || !hasCustom;
      remBtn.title = hasCustom ? "Hide base shirt under your custom outfit" : "Upload a custom outfit first to swap out the base shirt";
      remBtn.onclick = () => {
        state.appearance.parts = { ...(state.appearance.parts || {}), shirt: false };
        stage.setPartVisible("shirt", false);
        save(KEYS.appearance, state.appearance);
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
        renderWardrobe();
      };
      actions.append(addBtn, remBtn);
    }

    card.append(top, actions);
    grid.appendChild(card);
  });

  state.customOutfits.forEach((o) => {
    if (o.visible) {
      wornCount += 1;
      const badge = document.createElement("span");
      badge.className = "worn-badge";
      badge.textContent = `👗 ${o.name.replace(/\.[^.]+$/, "")}`;
      strip.appendChild(badge);
    }
  });

  $("wearingCount").textContent = `${wornCount} / ${WARDROBE_ITEMS.length + state.customOutfits.length}`;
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
    addBtn.type = "button";
    addBtn.className = "btn-add";
    addBtn.textContent = "+ Wear";
    addBtn.disabled = o.visible;
    addBtn.onclick = () => {
      o.visible = true;
      stage.setCustomOutfitVisible(o.id, true);
      renderCustomOutfits();
      renderWardrobe();
    };
    const remBtn = document.createElement("button");
    remBtn.type = "button";
    remBtn.className = "btn-remove";
    remBtn.textContent = "Remove";
    remBtn.disabled = !o.visible;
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
    actions.append(addBtn, remBtn);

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
      mk("Height", "0.0", "1.8", "0.02", o.posY, (v) => { o.posY = v; stage.updateCustomOutfitTransform(o.id, { posY: v }); }),
      mk("Depth", "-0.6", "0.6", "0.02", o.posZ, (v) => { o.posZ = v; stage.updateCustomOutfitTransform(o.id, { posZ: v }); })
    );

    card.append(head, actions, sliders);
    list.appendChild(card);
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
    $("modelTag").textContent = d.configured ? `Live · ${d.model}` : "Demo mode (set GEMINI_API_KEY)";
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
      const errMsg = d.error || `Server error (${r.status})`;
      state.messages[idx] = { role: "assistant", content: errMsg, error: true };
      setMood("calm");
      showCaption(errMsg);
    } else {
      state.messages[idx] = { role: "assistant", content: d.reply };
      const mood = d.mood || "happy";
      setMood(mood);
      stage.playGesture(d.gesture || gestureFromMood(mood), 3.0);
      speak(d.reply, mood);
    }
  } catch (err) {
    const msg = err?.name === "AbortError" ? "Reply timed out — try again." : "Couldn't reach server.";
    state.messages[idx] = { role: "assistant", content: msg, error: true };
    setMood("calm");
    showCaption(msg);
  } finally {
    clearTimeout(timeout);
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
$("enableMicBtn").onclick = () => (wakeOn ? stopWake() : startWake());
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

// Shirt color swatches
document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((btn) => {
  const saved = state.appearance.outfitTint || "#ffffff";
  btn.classList.toggle("active", btn.dataset.tint === saved);
  if (btn.dataset.tint === saved) setTimeout(() => stage.setOutfitTint(saved), 700);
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
  WARDROBE_ITEMS.forEach((item) => { if (!item.locked) stage.setPartVisible(item.key, true); });
  document.querySelectorAll("#outfitTintSwatches [data-tint]").forEach((b) => b.classList.toggle("active", b.dataset.tint === "#ffffff"));
  stage.setOutfitTint("#ffffff");
  renderWardrobe();
};

// Apply saved hidden parts once model mounts
setTimeout(() => {
  Object.entries(state.appearance.parts || {}).forEach(([k, v]) => {
    if (v === false) stage.setPartVisible(k, false);
  });
}, 800);

// Custom Outfit file upload (.glb, .gltf, .obj, .fbx, .vrm)
$("outfitUploadInput").onchange = async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  $("outfitUploadStatus").textContent = `Adding ${f.name}…`;
  try {
    const added = await stage.addCustomOutfitFile(f);
    state.customOutfits.push(added);
    $("outfitUploadStatus").textContent = `Equipped ${added.name}. Adjust Scale/Height/Depth below if needed.`;
    renderCustomOutfits();
    renderWardrobe();
  } catch (err) {
    $("outfitUploadStatus").textContent = err?.message || "Could not load outfit file.";
  } finally {
    e.target.value = "";
  }
};

// Autonomous AI animation: Kasey naturally picks expressive gestures on her own
setInterval(() => {
  if (state.isSpeaking || state.busy) return;
  const idlePick = pickTalkGesture(state.lastMood || "calm");
  if (idlePick) stage.playGesture(idlePick, 2.8);
}, 7500);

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
$("settingWakeWord").value = state.settings.wakeWord || "Kasey";
$("settingContext").value = state.settings.contextNotes || "";
$("aiTitle").textContent = state.settings.name;
$("toggleSpeechBtn").textContent = state.settings.speechEnabled ? "🔊" : "🔇";

$("testVoiceBtn").onclick = () => {
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.speechEnabled = true;
  $("toggleSpeechBtn").textContent = "🔊";
  speak("Hey! I'm Kasey, and I'm ready to talk whenever you say my name.", "happy");
};
$("saveSettingsBtn").onclick = () => {
  state.settings.name = $("settingName").value.trim() || "Kasey";
  state.settings.preset = $("settingPreset").value;
  state.settings.ttsVoice = $("settingTtsVoice").value;
  state.settings.wakeWord = $("settingWakeWord").value.trim() || "Kasey";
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
renderWardrobe();
renderCustomOutfits();
renderMessages();
renderMemories();
updateWakeUI();
checkStatus();
