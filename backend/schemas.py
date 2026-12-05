from typing import Optional
from pydantic import BaseModel, Field, field_validator

DEFAULT_ALLOWED_CODES = [
    "ADELANTE",
    "ATRAS",
    "GIRO_IZQUIERDA",
    "GIRO_DERECHA",
    "LUZ",
    "SONIDO",
    "GARRA_ARRIBA",
    "GARRA_ABAJO",
    "DERECHA",
    "IZQUIERDA",
    "DETENER",
]

MIN_DURATION_MS = 500
MAX_DURATION_MS = 1000


class VoiceInterpretationResult(BaseModel):
    valido: bool
    transcripcion: str = ""
    codigo: Optional[str] = None
    duracion_ms: int = Field(default=500, ge=0, le=5000)

    @field_validator("transcripcion", mode="before")
    @classmethod
    def _clean_transcripcion(cls, v):
        if v is None:
            return ""
        return str(v).strip()[:300]

    @field_validator("codigo", mode="before")
    @classmethod
    def _clean_codigo(cls, v):
        if v is None or str(v).strip() == "":
            return None
        return str(v).strip().upper()


class TextInterpretationRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=300)
    provider: str = Field(default="gemini")
    vehicle_id: Optional[int] = None
    allowed_codes: Optional[list[str]] = None


def enforce_catalog_and_safety(
    raw_dict: dict,
    allowed_codes: Optional[list[str]] = None,
) -> VoiceInterpretationResult:
    valid_codes = {
        str(c).strip().upper()
        for c in (allowed_codes or DEFAULT_ALLOWED_CODES)
        if isinstance(c, str) and c.strip()
    }
    if not valid_codes:
        valid_codes = set(DEFAULT_ALLOWED_CODES)

    parsed = VoiceInterpretationResult.model_validate(raw_dict)

    if not parsed.valido:
        return VoiceInterpretationResult(
            valido=False,
            transcripcion=parsed.transcripcion,
            codigo=None,
            duracion_ms=0,
        )

    if not parsed.codigo or parsed.codigo not in valid_codes:
        return VoiceInterpretationResult(
            valido=False,
            transcripcion=parsed.transcripcion,
            codigo=None,
            duracion_ms=0,
        )

    duracion = parsed.duracion_ms
    if duracion < MIN_DURATION_MS or duracion > MAX_DURATION_MS:
        duracion = MIN_DURATION_MS

    return VoiceInterpretationResult(
        valido=True,
        transcripcion=parsed.transcripcion,
        codigo=parsed.codigo,
        duracion_ms=duracion,
    )