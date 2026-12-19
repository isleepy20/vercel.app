# Mina — 3D VTuber AI (v2)

A glassmorphic 3D VTuber AI studio built for Vercel + GitHub with zero build step.

## What's new in v2
- **Interactive 3D female VTuber avatar (`avatar.js`)**: orbit, zoom in/out with scroll/pinch or camera preset buttons, natural blinking, eye/head tracking, breathing/hair sway, mood expressions, and real-time mouth **lip-sync** when speaking.
- **Natural spoken voice**: Web Speech API voice picker, speed/pitch sliders, and mute toggle.
- **Full customization**: switch Studio Backdrops (Midnight Neon, Soft Sakura, Warm Lo-Fi, Obsidian), hair/eye/outfit colors, and even upload your own `.vrm` VTuber model (from VRoid Studio, etc.).
- **Mood-synced replies (`api/chat.js`)**: Gemini automatically returns a subtle mood tag stripped before display/speech so her expressions match her tone.

## How to update your existing Vercel site
Replace the files at the top level of your `isleepy20/vercel.app` GitHub repo with the unzipped files from `candid-ai-v2-vtuber.zip` (`index.html`, `styles.css`, `app.js`, `avatar.js`, `package.json`, `vercel.json`, and `api/chat.js`). Your existing `GEMINI_API_KEY` stays saved in Vercel and updates automatically!
