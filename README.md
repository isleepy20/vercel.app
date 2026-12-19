# Biboo — 3D VTuber AI Studio (v3)

## What's included
- **Your real 3D model**: `models/KosekiBijou_SleepSuit_sk3fb.glb` (all 5 PNG textures are already embedded inside the `.glb`, so you don't need to upload the separate PNGs).
- **Studio-quality natural voice (`api/tts.js`)**: Powered by **Gemini 3.8 Flash TTS** (`gemini-3.8-flash-tts`) returning clean 24 kHz WAV audio using the **exact same `GEMINI_API_KEY`** you already saved in Vercel—no scratchy browser speech!
- **9 natural female voices**: Kore, Aoede, Autonoe, Despina, Sulafat, Vindemiatrix, Callirrhoe, Zephyr, Achernar—selectable in **Voice & Soul**.

## Honest note about mouth movement
The uploaded `KosekiBijou_SleepSuit_sk3fb.glb` Sketchfab export is a **static mesh** (no jaw bones or facial morph targets inside the file). It spins, zooms, breathes gently, and pulses its studio halo + caption equalizer in sync with the real audio volume. If you ever get a rigged `.vrm` model (with mouth blendshapes), drop it into **Stage → Upload .VRM / .GLB** and real 3D mouth lip-sync & blinking turn on automatically.

## Update your GitHub repo (`isleepy20/vercel.app`)
Upload everything inside this unzipped folder right to the top level of your repo (including `api/tts.js` and `models/KosekiBijou_SleepSuit_sk3fb.glb`). Your existing `GEMINI_API_KEY` on Vercel works immediately for both chat and studio voice!
