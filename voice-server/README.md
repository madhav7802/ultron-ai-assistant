# ULTRON Neural Voice Server

Optional local voice cloning server for the ULTRON Chrome extension.

## Quick Start

1. Your uploaded reference sample is saved at `ultron_ref.mp3`.
2. Install one of the supported TTS backends:
   - **Zero-shot voice cloning (GPU / best match)**: `pip install f5-tts` *(or Coqui `pip install TTS` on Python 3.10–3.11)*
   - **Lightweight neural baritone**: `pip install edge-tts`
3. Start the server:
   ```bash
   python server.py
   ```
4. In the ULTRON extension **Settings**, enable **External Neural Voice Cloning Server** (`http://127.0.0.1:8765/tts`).
   The extension automatically applies Web Audio warm chest resonance and metallic harmonic processing to the returned audio.
