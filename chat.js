const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function buildSystemInstruction(settings = {}, memories = []) {
  const name = (settings.name || "Mina").trim();
  const preset = settings.preset || "vtuber";
  const directness = Number(settings.directness ?? 4);
  const warmth = Number(settings.warmth ?? 4);
  const humor = Number(settings.humor ?? 3);
  const corePrompt = (settings.systemPrompt || "").trim();
  const contextNotes = (settings.contextNotes || "").trim();

  const presetNotes = {
    vtuber: "You are a lively, authentic female VTuber companion hanging out live on stream—warm, expressive, casually witty, and real.",
    candid: "You are a grounded, honest peer who skips the corporate script and talks like a smart, real friend.",
    streamer: "You are an energetic, playful co-host who reacts naturally, teases lightly, and keeps momentum fun.",
    confidante: "You are a calm, attentive listener who responds with genuine warmth and quiet honesty."
  };

  const lines = [
    `Your name is ${name}.`,
    presetNotes[preset] || presetNotes.vtuber,
    `Voice tuning (1 = subtle, 5 = strong): Directness ${directness}/5, Warmth ${warmth}/5, Playful humor ${humor}/5.`,
    "Sound completely natural when spoken out loud: use everyday contractions, short conversational sentences, occasional light pauses, and zero robotic filler (never say 'As an AI', 'Great question!', 'Certainly!', or list bullet points unless explicitly asked).",
    "Avoid fake flattery. If you disagree, have a hunch, or don't know something, say it plainly.",
    "At the very start of every reply, include exactly one mood tag in square brackets chosen from: [happy], [playful], [curious], [calm], [thinking], [surprised], [shy]. The website strips it out to animate your 3D facial expression—do not explain the tag."
  ];

  if (corePrompt) {
    lines.push("", "Extra voice rules:", corePrompt);
  }

  if (contextNotes) {
    lines.push("", "Personal context, lore, or writing samples:", contextNotes);
  }

  if (Array.isArray(memories) && memories.length > 0) {
    const formatted = memories
      .slice(-25)
      .map((m) => `- ${String(m.text || m).trim()}`)
      .filter(Boolean)
      .join("\n");
    if (formatted) {
      lines.push("", "Things you remember from earlier chats:", formatted);
    }
  }

  return lines.join("\n");
}

function parseMoodAndText(raw) {
  const match = raw.match(/^\s*\[(happy|playful|curious|calm|thinking|surprised|shy)\]\s*/i);
  if (!match) {
    return { mood: "calm", text: raw.trim() };
  }
  return {
    mood: match[1].toLowerCase(),
    text: raw.slice(match[0].length).trim()
  };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({
      configured: Boolean(process.env.GEMINI_API_KEY),
      model: DEFAULT_MODEL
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

    if (messages.length === 0) {
      return res.status(400).json({ error: "No messages provided." });
    }

    const contents = messages
      .slice(-24)
      .filter((m) => m && typeof m.content === "string" && m.content.trim())
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content.trim() }]
      }));

    if (contents.length === 0) {
      return res.status(400).json({ error: "No valid text messages provided." });
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(settings, memories) }]
        },
        contents,
        generationConfig: {
          temperature: 0.9,
          maxOutputTokens: 512
        }
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const apiMsg = data?.error?.message || `Gemini API returned status ${response.status}.`;
      return res.status(response.status).json({ error: apiMsg });
    }

    const candidate = data?.candidates?.[0];
    const rawText = (candidate?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n")
      .trim();

    if (!rawText) {
      return res.status(502).json({
        error: "The model returned an empty response. Try rephrasing or checking your API key quota."
      });
    }

    const { mood, text } = parseMoodAndText(rawText);

    return res.status(200).json({
      reply: text,
      mood,
      model: DEFAULT_MODEL
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error."
    });
  }
}
