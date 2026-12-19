const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function buildSystemInstruction(settings = {}, memories = []) {
  const name = (settings.name || "Candid").trim();
  const preset = settings.preset || "candid";
  const directness = Number(settings.directness ?? 4);
  const warmth = Number(settings.warmth ?? 4);
  const humor = Number(settings.humor ?? 2);
  const corePrompt = (settings.systemPrompt || "").trim();
  const contextNotes = (settings.contextNotes || "").trim();

  const toneLines = [
    `Your name is ${name}.`,
    `Active mode: ${preset}.`,
    `Style calibration (1 = subtle, 5 = strong): Directness ${directness}/5, Warmth ${warmth}/5, Light humor ${humor}/5.`,
    "Speak like a real, thoughtful person—not a corporate chatbot or scripted assistant.",
    "Avoid empty filler openings (no 'Great question!', 'Certainly!', 'As an AI...'), buzzwords, and sycophantic agreement.",
    "Be honest about what you know and don't know. If you disagree or notice a weak assumption, say so plainly and kindly.",
    "Keep replies concise and natural unless the user asks for depth."
  ];

  if (corePrompt) {
    toneLines.push("", "Core voice & ground rules:", corePrompt);
  }

  if (contextNotes) {
    toneLines.push("", "Personal context & writing samples to ground your voice:", contextNotes);
  }

  if (Array.isArray(memories) && memories.length > 0) {
    const formatted = memories
      .slice(-25)
      .map((m) => `- ${String(m.text || m).trim()}`)
      .filter(Boolean)
      .join("\n");
    if (formatted) {
      toneLines.push("", "Remembered details from earlier conversations:", formatted);
    }
  }

  return toneLines.join("\n");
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
          temperature: 0.85,
          maxOutputTokens: 1024
        }
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const apiMsg = data?.error?.message || `Gemini API returned status ${response.status}.`;
      return res.status(response.status).json({ error: apiMsg });
    }

    const candidate = data?.candidates?.[0];
    const text = (candidate?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n")
      .trim();

    if (!text) {
      return res.status(502).json({
        error: "The model returned an empty response. Try rephrasing or checking your API key quota."
      });
    }

    return res.status(200).json({
      reply: text,
      model: DEFAULT_MODEL
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error."
    });
  }
}
