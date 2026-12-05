import asyncio
import json
import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from providers import get_provider
from schemas import TextInterpretationRequest, VoiceInterpretationResult

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

MAX_AUDIO_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_AUDIO_SECONDS = 8.0
AI_TIMEOUT_SECONDS = 18.0
RATE_LIMIT_MAX_REQ = int(os.environ.get("RATE_LIMIT_MAX_REQ", "20"))
RATE_LIMIT_WINDOW_SEC = int(os.environ.get("RATE_LIMIT_WINDOW_SEC", "60"))

ALLOWED_MIME_PREFIXES = (
    "audio/webm",
    "audio/mp4",
    "audio/m4a",
    "audio/ogg",
    "audio/wav",
    "audio/x-wav",
    "audio/mpeg",
)

app = FastAPI(
    title="Servicio Auxiliar IA para IoT (5.3)",
    version="1.0.0",
    description="Interpreta voz o texto en español mediante Gemini o Groq y devuelve propuesta JSON validada.",
)

raw_origins = os.environ.get("ALLOWED_ORIGINS", "*")
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins if allowed_origins else ["*"],
    allow_credentials=True,
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["*"],
)

_request_log: dict[str, deque[float]] = defaultdict(deque)


def _check_rate_limit(client_key: str) -> None:
    now = time.monotonic()
    q = _request_log[client_key]
    while q and (now - q[0]) > RATE_LIMIT_WINDOW_SEC:
        q.popleft()
    if len(q) >= RATE_LIMIT_MAX_REQ:
        raise HTTPException(
            status_code=429,
            detail="Límite de solicitudes del servicio auxiliar alcanzado. Intenta de nuevo en un momento.",
        )
    q.append(now)


def _validate_auth_if_configured(authorization: Optional[str]) -> None:
    expected_token = os.environ.get("AUX_API_TOKEN", "").strip()
    if not expected_token:
        return
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Token Bearer requerido.")
    token = authorization.split(" ", 1)[1].strip()
    if token != expected_token:
        raise HTTPException(status_code=403, detail="Token no autorizado.")


def _parse_allowed_codes(raw_codes: Optional[str]) -> Optional[list[str]]:
    if not raw_codes:
        return None
    try:
        parsed = json.loads(raw_codes)
        if isinstance(parsed, list):
            return [str(x) for x in parsed]
    except Exception:
        pass
    return None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "voz-ia-iot-aux",
        "providers_configured": {
            "gemini": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
            "groq": bool(os.environ.get("GROQ_API_KEY", "").strip()),
        },
    }


@app.post("/voice/interpret", response_model=VoiceInterpretationResult)
async def voice_interpret(
    request: Request,
    audio: UploadFile = File(...),
    provider: str = Form("gemini"),
    duration_seconds: float = Form(0.0),
    allowed_codes: Optional[str] = Form(None),
    authorization: Optional[str] = Header(default=None),
):
    _validate_auth_if_configured(authorization)
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    if duration_seconds < 0 or duration_seconds > (MAX_AUDIO_SECONDS + 0.5):
        raise HTTPException(
            status_code=400,
            detail=f"La duración del audio ({duration_seconds}s) excede el máximo de {MAX_AUDIO_SECONDS}s.",
        )

    content_type = (audio.content_type or "").lower().split(";")[0].strip()
    if content_type and not any(content_type.startswith(p) for p in ALLOWED_MIME_PREFIXES):
        raise HTTPException(
            status_code=415,
            detail=f"Tipo MIME de audio no permitido: {content_type}.",
        )

    audio_bytes = await audio.read(MAX_AUDIO_BYTES + 1)
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="El archivo de audio está vacío.")
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="El archivo de audio excede el límite de 2 MB.",
        )

    codes_list = _parse_allowed_codes(allowed_codes)

    try:
        prov = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    try:
        if provider.strip().lower() == "groq":
            result = await asyncio.wait_for(
                asyncio.to_thread(prov.interpret_audio, audio_bytes, audio.filename or "comando.webm", codes_list),
                timeout=AI_TIMEOUT_SECONDS,
            )
        else:
            mime_final = content_type if content_type else "audio/webm"
            result = await asyncio.wait_for(
                asyncio.to_thread(prov.interpret_audio, audio_bytes, mime_final, codes_list),
                timeout=AI_TIMEOUT_SECONDS,
            )
        return result
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Tiempo de espera agotado al consultar al proveedor de IA.")
    except HTTPException:
        raise
    except Exception as exc:
        msg = str(exc)
        if "429" in msg or "quota" in msg.lower() or "rate limit" in msg.lower():
            raise HTTPException(
                status_code=429,
                detail="Cuota gratuita agotada en el proveedor de IA (HTTP 429). No se activan pagos.",
            )
        raise HTTPException(status_code=502, detail=f"Error al interpretar audio con IA: {msg}")


@app.post("/voice/interpret-text", response_model=VoiceInterpretationResult)
async def voice_interpret_text(
    payload: TextInterpretationRequest,
    request: Request,
    authorization: Optional[str] = Header(default=None),
):
    _validate_auth_if_configured(authorization)
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    try:
        prov = get_provider(payload.provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    try:
        result = await asyncio.wait_for(
            asyncio.to_thread(prov.interpret_text, payload.text, payload.allowed_codes),
            timeout=AI_TIMEOUT_SECONDS,
        )
        return result
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Tiempo de espera agotado al interpretar el texto.")
    except Exception as exc:
        msg = str(exc)
        if "429" in msg or "quota" in msg.lower() or "rate limit" in msg.lower():
            raise HTTPException(
                status_code=429,
                detail="Cuota gratuita agotada en el proveedor de IA (HTTP 429). No se activan pagos.",
            )
        raise HTTPException(status_code=502, detail=f"Error al interpretar texto con IA: {msg}")