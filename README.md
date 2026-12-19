# Candid AI — Deploy-Ready Vercel Website

A clean, mobile-first AI chat website with:
- A customizable **Voice & Soul** panel (name, preset vibe, directness/warmth/humor sliders, core ground rules, and personal context/writing samples)
- Local browser **Memory** (`localStorage`) sent with each reply so conversations stay grounded
- A secure **Vercel Serverless Function** (`api/chat.js`) that calls the [Gemini API](https://aistudio.google.com/docs/models) without exposing your API key to visitors
- A built-in **Demo Mode** so you can preview the site before adding an API key

## Deploy via GitHub + Vercel (recommended)

1. **Create a new GitHub repo** (for example, `candid-ai`) on [GitHub](https://github.com/new).
2. **Unzip** `candid-ai-vercel.zip` and upload all files inside it (`index.html`, `styles.css`, `app.js`, `package.json`, `vercel.json`, `README.md`, `.env.example`, `.gitignore`, and the `api/` folder with `chat.js`) to the root of your repo.
3. **Import in Vercel:** Go to [Vercel](https://vercel.com/new), pick your new repo from your GitHub account, and tap **Deploy**.
4. **Add your Gemini API key:**
   - Grab an API key from [Google AI Studio](https://aistudio.google.com/).
   - In Vercel, open your project → **Settings → Environment Variables**.
   - Add `GEMINI_API_KEY` with your key as the value, then click **Save**.
   - Optional: add `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`; see current options in the [Gemini API models docs](https://aistudio.google.com/docs/models)).
   - Trigger one **Redeploy** under **Deployments** so the key takes effect.
5. **Custom domain (optional):** Once your `.vercel.app` site works, go to **Settings → Domains** in Vercel to buy a new domain or connect one you already own.

## Files Included

- `index.html` — Mobile-first chat UI and Voice/Memory drawers
- `styles.css` — Warm-dark responsive styling (no external frameworks or build step)
- `app.js` — Client chat logic, `localStorage` memory, export, and Demo Mode fallback
- `api/chat.js` — Vercel serverless function forwarding chats to Gemini securely
- `vercel.json` — Clean URLs and function duration config
- `package.json` — Node ESM metadata (zero external npm dependencies)
- `.env.example` — Environment variable reference
