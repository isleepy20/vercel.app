const DEFAULT_TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts";

const ALLOWED_VOICES = new Set([
  "Kore",
  "Aoede",
  "Autonoe",
  "Callirrhoe",
  "Despina",
  "Sulafat",
  "Vindemiatrix",
  "Zephyr",
  "Achernar"
]);

const MOOD_STYLES = {
  happy: "Warm, bright, cheerful, and genuinely conversational like a real friend smiling while talking.",
  playful: "Playful, lively, relaxed, with a light friendly grin in the voice.",
  curious: "Curious, engaged, natural, and conversational.",
  calm: "Calm, soft, smooth, relaxed, and completely natural.",
  thinking: "Thoughtful, unhurried, reflective, and authentic.",
  surprised: "Lightly surprised, expressive, and natural.",
  shy: "Soft, warm, gentle, and slightly shy."
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      demo: true,
      error: "GEMINI_API_KEY is not configured yet in Vercel."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const rawText = String(body.text || "")
      .replace(/[*_`#>~]/g, "")
      .trim()
      .slice(0, 1200);

    if (!rawText) {
      return res.status(400).json({ error: "No text provided for speech." });
    }

    const voiceName = ALLOWED_VOICES.has(body.voice) ? body.voice : "Kore";
    const style = (body.style && String(body.style).trim()) || MOOD_STYLES[body.mood] || MOOD_STYLES.calm;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_TTS_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: rawText,
                speechMetadata: { style }
              }
            ]
          }
        ],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName }
            }
          }
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || `TTS API returned status ${response.status}.`
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p) => p?.inlineData?.data);
    if (!audioPart) {
      return res.status(502).json({ error: "No audio returned by TTS model." });
    }

    const mimeType = audioPart.inlineData.mimeType || "audio/wav";
    const audioBuf = Buffer.from(audioPart.inlineData.data, "base64");

    res.setHeader("Content-Type", mimeType);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(audioBuf);
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Unexpected TTS error." });
  }
}
