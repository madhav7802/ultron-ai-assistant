"""Local Neural Voice Server for ULTRON Chrome Extension.

Supports:
1. F5-TTS zero-shot voice cloning using voice-server/ultron_ref.mp3 (when f5-tts is installed)
2. Coqui XTTS-v2 voice cloning using voice-server/ultron_ref.mp3 (when TTS is installed)
3. Edge-TTS deep baritone fallback (en-GB-RyanNeural / pitched & slowed) when edge-tts is installed
4. Offline Windows SAPI WAV fallback via PowerShell System.Speech
"""

import os
import subprocess
import tempfile
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel
import uvicorn

ROOT = Path(__file__).parent
REF_AUDIO = ROOT / "ultron_ref.mp3"
REF_TEXT = "I think a lot about meteors. The purity of them. Boom. The end."

app = FastAPI(title="ULTRON Neural Voice Server")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class TTSRequest(BaseModel):
    text: str
    speaker: str = "ultron"
    pitch: float = 0.64
    rate: float = 0.85


_f5_model = None
_xtts_model = None


def _try_f5_tts(text: str) -> bytes | None:
    global _f5_model
    try:
        from f5_tts.api import F5TTS  # type: ignore
        if not REF_AUDIO.exists():
            return None
        if _f5_model is None:
            _f5_model = F5TTS()
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            out_path = tmp.name
        try:
            _f5_model.infer(
                ref_file=str(REF_AUDIO),
                ref_text=REF_TEXT,
                gen_text=text,
                file_wave=out_path,
                speed=0.92,
            )
            return Path(out_path).read_bytes()
        finally:
            if os.path.exists(out_path):
                os.remove(out_path)
    except Exception:
        return None


def _try_xtts(text: str) -> bytes | None:
    global _xtts_model
    try:
        from TTS.api import TTS  # type: ignore
        if not REF_AUDIO.exists():
            return None
        if _xtts_model is None:
            _xtts_model = TTS("tts_models/multilingual/multi-dataset/xtts_v2")
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            out_path = tmp.name
        try:
            _xtts_model.tts_to_file(
                text=text,
                speaker_wav=str(REF_AUDIO),
                language="en",
                file_path=out_path,
            )
            return Path(out_path).read_bytes()
        finally:
            if os.path.exists(out_path):
                os.remove(out_path)
    except Exception:
        return None


async def _try_edge_tts(text: str, pitch: float, rate: float) -> bytes | None:
    try:
        import edge_tts  # type: ignore
        hz_shift = int((pitch - 0.85) * 45)
        pct_rate = int((rate - 1.0) * 100)
        comm = edge_tts.Communicate(
            text,
            voice="en-GB-RyanNeural",
            pitch=f"{hz_shift:+d}Hz",
            rate=f"{pct_rate:+d}%",
        )
        chunks = []
        async for msg in comm.stream():
            if msg["type"] == "audio":
                chunks.append(msg["data"])
        return b"".join(chunks) if chunks else None
    except Exception:
        return None


def _try_windows_sapi(text: str, rate: float) -> bytes | None:
    if os.name != "nt":
        return None
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        out_path = tmp.name
    try:
        sapi_rate = max(-6, min(6, int((rate - 1.0) * 10)))
        safe_text = text.replace("'", "''")
        ps_cmd = (
            f"Add-Type -AssemblyName System.Speech; "
            f"$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            f"$s.Rate = {sapi_rate}; "
            f"$s.SetOutputToWaveFile('{out_path}'); "
            f"$s.Speak('{safe_text}'); "
            f"$s.Dispose()"
        )
        subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], check=True, timeout=15)
        return Path(out_path).read_bytes()
    except Exception:
        return None
    finally:
        if os.path.exists(out_path):
            os.remove(out_path)


@app.get("/health")
def health():
    return {"status": "online", "reference_audio": REF_AUDIO.exists()}


@app.post("/tts")
async def synthesize(req: TTSRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty text")

    wav = _try_f5_tts(text) or _try_xtts(text)
    if wav:
        return Response(content=wav, media_type="audio/wav")

    mp3 = await _try_edge_tts(text, req.pitch, req.rate)
    if mp3:
        return Response(content=mp3, media_type="audio/mpeg")

    wav_sapi = _try_windows_sapi(text, req.rate)
    if wav_sapi:
        return Response(content=wav_sapi, media_type="audio/wav")

    raise HTTPException(status_code=503, detail="No TTS backend available")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8765)
