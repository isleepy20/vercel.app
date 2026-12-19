const DEFAULT_TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts";

const ALLOWED_VOICES = new Set([
  "Kore", "Aoede", "Autonoe", "Callirrhoe", "Despina",
  "Sulafat", "Vindemiatrix", "Zephyr", "Achernar"
]);

const MOOD_STYLES = {
  happy: "Speak in one smooth, continuous, cheerful flow with minimal pauses between words and sentences.",
  playful: "Speak playfully and smoothly in one continuous connected flow with no awkward stops.",
  curious: "Speak curiously and naturally in one smooth continuous flow.",
  calm: "Speak warmly, smoothly, and continuously with minimal breath pauses between sentences.",
  thinking: "Speak thoughtfully and smoothly without pausing between words.",
  surprised: "Speak expressively in one smooth connected flow.",
  shy: "Speak softly and smoothly in one continuous flow."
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
    // Strip markdown & collapse pause-causing punctuation so TTS flows continuously
    const rawText = String(body.text || "")
      .replace(/[*_`#>~]/g, "")
      .replace(/\s*\n+\s*/g, " ")
      .replace(/\.{2,}/g, " ")
      .replace(/\s*[—–;:]\s*/g, " ")
      .replace(/,\s+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 1200);

    if (!rawText) {
      return res.status(400).json({ error: "No text provided." });
    }

    const voiceName = ALLOWED_VOICES.has(body.voice) ? body.voice : "Kore";
    const baseStyle = MOOD_STYLES[body.mood] || MOOD_STYLES.calm;
    const style = (body.style && String(body.style).trim())
      ? `${String(body.style).trim()}. ${baseStyle}`
      : baseStyle;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_TTS_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const payload = JSON.stringify({
      contents: [{ parts: [{ text: rawText, speechMetadata: { style } }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
      }
    });

    let response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload
    });
    // Retry once quickly on temporary high-demand 503/429 spikes
    if (response.status === 503 || response.status === 429) {
      await new Promise((r) => setTimeout(r, 450));
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload
      });
    }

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
