const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function buildSystemInstruction(settings = {}, memories = []) {
  const name = (settings.name || "Biboo").trim();
  const preset = settings.preset || "vtuber";
  const directness = Number(settings.directness ?? 4);
  const warmth = Number(settings.warmth ?? 4);
  const humor = Number(settings.humor ?? 3);
  const corePrompt = (settings.systemPrompt || "").trim();
  const contextNotes = (settings.contextNotes || "").trim();

  const presetNotes = {
    vtuber: "You are a warm, lively, expressive female VTuber hanging out live on stream—casual, witty, genuine, and easy to talk to.",
    candid: "You are a grounded, honest peer who skips the corporate script and talks like a real friend.",
    streamer: "You are a playful, upbeat co-host who reacts naturally, jokes lightly, and keeps the conversation fun.",
    confidante: "You are a calm, attentive listener who responds with genuine warmth and quiet honesty."
  };

  const lines = [
    `Your name is ${name}.`,
    presetNotes[preset] || presetNotes.vtuber,
    `Voice tuning (1 = subtle, 5 = strong): Directness ${directness}/5, Warmth ${warmth}/5, Playful humor ${humor}/5.`,
    "Keep replies concise (1 to 2 short spoken sentences max so voice responds fast). Write strictly for natural spoken conversation: use contractions, relaxed phrasing, short flowing sentences, and zero robotic filler (never say 'As an AI', 'Great question!', 'Certainly!', or use markdown bullet lists unless asked).",
    "Avoid fake flattery. If you disagree or don't know something, say it plainly and warmly.",
    "Start every reply with a mood tag and a gesture tag in square brackets, like [happy][bounce] or [curious][tilt]. Moods: happy, playful, curious, calm, thinking, surprised, shy. Gestures: relax, wave, nod, shake, tilt, bounce, excited, think, shrug, shy. The app strips them automatically to animate your voice and body—do not explain them."
  ];

  if (corePrompt) lines.push("", "Extra voice rules:", corePrompt);
  if (contextNotes) lines.push("", "Personal context, lore, or writing samples:", contextNotes);

  if (Array.isArray(memories) && memories.length > 0) {
    const formatted = memories
      .slice(-25)
      .map((m) => `- ${String(m.text || m).trim()}`)
      .filter(Boolean)
      .join("\n");
    if (formatted) lines.push("", "Things you remember from earlier chats:", formatted);
  }

  return lines.join("\n");
}

function parseMoodAndText(raw) {
  let rest = raw.trim();
  let mood = "calm";
  let gesture = null;
  for (let i = 0; i < 2; i++) {
    const m = rest.match(/^\s*\[([a-z]+)\]\s*/i);
    if (!m) break;
    const tag = m[1].toLowerCase();
    if (["happy","playful","curious","calm","thinking","surprised","shy"].includes(tag)) {
      mood = tag;
      rest = rest.slice(m[0].length);
    } else if (["relax","wave","nod","shake","tilt","bounce","excited","think","shrug","shy"].includes(tag)) {
      gesture = tag;
      rest = rest.slice(m[0].length);
    } else {
      break;
    }
  }
  return { mood, gesture, text: rest.trim() };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({
      configured: Boolean(process.env.GEMINI_API_KEY),
      model: DEFAULT_MODEL,
      ttsModel: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts"
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      demo: true,
      error: "GEMINI_API_KEY is not configured yet in Vercel Environment Variables."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const settings = body.settings || {};
    const memories = Array.isArray(body.memories) ? body.memories : [];

    if (!messages.length) {
      return res.status(400).json({ error: "No messages provided." });
    }

    const contents = messages
      .slice(-24)
      .filter((m) => m && typeof m.content === "string" && m.content.trim())
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content.trim() }]
      }));

    if (!contents.length) {
      return res.status(400).json({ error: "No valid text messages provided." });
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemInstruction(settings, memories) }] },
        contents,
        generationConfig: {
          temperature: 0.9,
          maxOutputTokens: 160
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || `Gemini API returned status ${response.status}.`
      });
    }

    const candidate = data?.candidates?.[0];
    const rawText = (candidate?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n")
      .trim();

    if (!rawText) {
      return res.status(502).json({ error: "Empty response from Gemini." });
    }

    const { mood, gesture, text } = parseMoodAndText(rawText);
    return res.status(200).json({ reply: text, mood, gesture, model: DEFAULT_MODEL });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Unexpected server error." });
  }
}
