# Privacy Policy — ULTRON AI Assistant

**Last updated:** 2026-12-23  
**Repository:** https://github.com/madhav7802/ultron-ai-assistant

## 1. Overview
ULTRON — AI Assistant is a local-first Chrome extension designed around user control and data minimization. By default, AI inference runs locally against the user's own local Ollama instance (`http://127.0.0.1:11434`), and all extension state, tasks, and optional browsing context stay in local Chrome storage (`chrome.storage.local` / `chrome.storage.session`).

## 2. Data Handling & Collection
- **Chat History:** Stored in `chrome.storage.session` during the active browser session only and cleared automatically when Chrome starts or when all browser windows close.
- **Local Page & Activity Context (Opt-in):** Only captured on authorized non-private HTTP(S) pages when live monitoring is enabled and Strict Privacy Mode is off. URLs have query parameters and hash fragments (`?token=`, `?code=`, `#access_token=`, etc.) stripped before storage.
- **Incognito & Sensitive Content Exclusion:** Extension telemetry, error collection, and screen monitoring are disabled inside Incognito windows (`inIncognitoContext` / `tab.incognito`) and excluded from sensitive banking, payment, authentication, password-reset, mail, and messaging pages as well as inputs containing passwords, OTPs, credit cards, API keys, or private keys.
- **Web Search / Optional TTS:** When the user enables live internet access or explicitly requests a lookup, sanitized search queries are sent only to public search endpoints. If the user supplies an optional third-party Fish Audio API key in Settings, only clicked-to-speak non-sensitive text is sent directly to that endpoint.

## 3. User Controls
- **Strict Privacy Mode (`PRIVACY:ON`):** Pauses all passive page indexing, error capture, search history, and screen monitoring across all sites immediately.
- **One-Click Wipe (`Erase All User Data`):** Immediately deletes all locally stored page data, tracked interactions, RAG memory, learned profile traits, coach reports, and session chat.

## 4. Data Sale & Tracking
ULTRON does **not** sell user data, run third-party analytics trackers, inject ads, or transmit personal browsing history to developer-controlled servers.
