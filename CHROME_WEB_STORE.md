# Chrome Web Store Submission Guide

## 1. Upload Artifact
Build the Chrome Web Store upload package from the repository root:

```bash
npm install
npm run ext:zip
```

Upload `.output/ultron-ai-assistant-*-chrome.zip` (or the `.output/chrome-mv3-*-chrome.zip` produced by WXT) in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

## 2. Store Listing Copy
- **Single Purpose:** An AI browser assistant for local LLM chat, multi-language code generation, task management, opt-in page analysis, and confirmation-gated webpage automation.
- **Privacy Policy URL:** `https://github.com/madhav7802/ultron-ai-assistant/blob/main/PRIVACY_POLICY.md`

## 3. Permission Justifications (Developer Dashboard -> Privacy Practices)
- **`storage`**: Stores user preferences, Ollama model settings, Strict Privacy Mode toggle, optional tasks, and opt-in approved memory locally.
- **`activeTab`**: Reads user-permitted current-tab context only when the user invokes page analysis, debugging, or automation commands.
- **`tabs`**: Lists/switches/opens/closes tabs when the user explicitly commands browser tab navigation, and filters out Incognito tabs from monitoring.
- **`sidePanel`**: Displays the persistent ULTRON AI chat and controls panel alongside web pages.
- **`scripting`**: Executes isolated DOM inspection and user-directed UI actions (`click`, `type`, `scroll`, `select_option`) via `chrome.scripting.executeScript` on active non-restricted tabs.
- **Host permissions (`http://*/*`, `https://*/*`)**: Allows the content script overlay dock and user-directed browser automation to operate across websites the user visits, plus local `http://127.0.0.1:11434` Ollama communication from the extension service worker.
- **Remote Code:** **No remote code is used.** All JavaScript, React UI, icons, and styling are bundled inside the extension package (`script-src 'self'`).
