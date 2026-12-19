const DEFAULT_TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts";

const ALLOWED_VOICES = new Set([
  "Kore", "Aoede", "Autonoe", "Callirrhoe", "Despina",
  "Sulafat", "Vindemiatrix", "Zephyr", "Achernar"
]);

const MOOD_STYLES = {
  happy: "Warm, bright, cheerful, steady conversational pace, flowing smoothly between sentences with minimal pauses.",
  playful: "Playful, lively, relaxed, steady flow with minimal pauses between sentences.",
  curious: "Curious, engaged, natural, smooth continuous flow.",
  calm: "Calm, soft, smooth, steady pace with minimal pauses between sentences.",
  thinking: "Thoughtful, smooth, natural conversational pace without awkward stops.",
  surprised: "Expressive, natural, smooth flow.",
  shy: "Soft, warm, gentle, flowing naturally."
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ demo: true, error: "GEMINI_API_KEY is missing in Vercel." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    // Smooth punctuation so TTS doesn't insert long awkward pauses between sentences
    const rawText = String(body.text || "")
      .replace(/[*_`#>~]/g, "")
      .replace(/\s*\n+\s*/g, " ")
      .replace(/\.{2,}/g, ", ")
      .replace(/\s*—\s*/g, ", ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 1200);

    if (!rawText) {
      return res.status(400).json({ error: "No text provided." });
    }

    const voiceName = ALLOWED_VOICES.has(body.voice) ? body.voice : "Kore";
    const baseStyle = MOOD_STYLES[body.mood] || MOOD_STYLES.calm;
    const style = (body.style && String(body.style).trim())
      ? `${String(body.style).trim()}. Speak smoothly and continuously with minimal pauses between sentences.`
      : baseStyle;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_TTS_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: rawText, speechMetadata: { style } }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || `TTS API returned ${response.status}.`
      });
    }

    const audioPart = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
    if (!audioPart) {
      return res.status(502).json({ error: "No audio returned by TTS model." });
    }

    res.setHeader("Content-Type", audioPart.inlineData.mimeType || "audio/wav");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(Buffer.from(audioPart.inlineData.data, "base64"));
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Unexpected TTS error." });
  }
}
