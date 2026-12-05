import io
import json
import os
from typing import Optional

from google import genai
from google.genai import types
from groq import Groq

from schemas import DEFAULT_ALLOWED_CODES, VoiceInterpretationResult, enforce_catalog_and_safety


def build_system_instruction(allowed_codes: Optional[list[str]] = None) -> str:
    codes = [str(c).strip().upper() for c in (allowed_codes or DEFAULT_ALLOWED_CODES) if str(c).strip()]
    codes_str = ", ".join(codes)
    return (
        "Eres un intérprete de comandos en español para simular el control de una excavadora IoT. "
        f"El catálogo autorizado de códigos es ÚNICAMENTE: [{codes_str}]. "
        "Reglas estrictas:\n"
        "1. Interpreta ÚNICAMENTE una instrucción clara y afirmativa del catálogo autorizado.\n"
        "2. RECHAZA (valido=false, codigo=null, duracion_ms=0) negaciones ('no avances', 'no gires'), "
        "ambigüedad ('muévete un poco', 'haz algo'), órdenes múltiples ('avanza y gira'), silencio, "
        "conversación ajena o códigos fuera del catálogo.\n"
        "3. Nunca generes rutas, URLs, SQL ni código.\n"
        "4. 'duracion_ms' debe ser un entero entre 500 y 1000.\n"
        "5. Responde EXCLUSIVAMENTE un objeto JSON con las claves exactas: "
        '{"valido": bool, "transcripcion": str, "codigo": str|null, "duracion_ms": int}.'
    )


def _parse_json_strict(raw_text: str) -> dict:
    txt = (raw_text or "").strip()
    if txt.startswith("```"):
        lines = txt.splitlines()
        if len(lines) >= 2:
            lines = lines[1:]
            if lines and lines[-1].strip().startswith("```"):
                lines = lines[:-1]
        txt = "\n".join(lines).strip()
    data = json.loads(txt)
    if not isinstance(data, dict):
        raise ValueError("La respuesta del modelo no es un objeto JSON.")
    return data


class GeminiProvider:
    def __init__(self):
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError("Falta GEMINI_API_KEY en el entorno del servidor.")
        self.model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        self.client = genai.Client(api_key=api_key)

    def interpret_audio(
        self,
        audio_bytes: bytes,
        mime_type: str,
        allowed_codes: Optional[list[str]] = None,
    ) -> VoiceInterpretationResult:
        prompt = build_system_instruction(allowed_codes)
        response = self.client.models.generate_content(
            model=self.model,
            contents=[
                prompt,
                types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.1,
            ),
        )
        parsed_dict = _parse_json_strict(response.text or "{}")
        return enforce_catalog_and_safety(parsed_dict, allowed_codes)

    def interpret_text(
        self,
        text: str,
        allowed_codes: Optional[list[str]] = None,
    ) -> VoiceInterpretationResult:
        prompt = build_system_instruction(allowed_codes)
        response = self.client.models.generate_content(
            model=self.model,
            contents=[prompt, f"Instrucción del usuario: {text}"],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.1,
            ),
        )
        parsed_dict = _parse_json_strict(response.text or "{}")
        return enforce_catalog_and_safety(parsed_dict, allowed_codes)


class GroqProvider:
    def __init__(self):
        api_key = os.environ.get("GROQ_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError("Falta GROQ_API_KEY en el entorno del servidor.")
        self.stt_model = os.environ.get("GROQ_STT_MODEL", "whisper-large-v3-turbo").strip()
        self.chat_model = os.environ.get("GROQ_CHAT_MODEL", "llama-3.3-70b-versatile").strip()
        self.client = Groq(api_key=api_key)

    def _classify_text(self, transcript: str, allowed_codes: Optional[list[str]] = None) -> VoiceInterpretationResult:
        limpio = (transcript or "").strip()
        if not limpio:
            return VoiceInterpretationResult(valido=False, transcripcion="", codigo=None, duracion_ms=0)

        system_prompt = build_system_instruction(allowed_codes)
        chat_res = self.client.chat.completions.create(
            model=self.chat_model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": limpio},
            ],
            response_format={"type": "json_object"},
            temperature=0.1,
        )
        content = chat_res.choices[0].message.content if chat_res.choices else "{}"
        parsed_dict = _parse_json_strict(content or "{}")
        if not parsed_dict.get("transcripcion"):
            parsed_dict["transcripcion"] = limpio
        return enforce_catalog_and_safety(parsed_dict, allowed_codes)

    def interpret_audio(
        self,
        audio_bytes: bytes,
        filename: str,
        allowed_codes: Optional[list[str]] = None,
    ) -> VoiceInterpretationResult:
        safe_name = filename or "comando.webm"
        transcription = self.client.audio.transcriptions.create(
            file=(safe_name, io.BytesIO(audio_bytes)),
            model=self.stt_model,
            language="es",
            response_format="json",
        )
        transcript_text = getattr(transcription, "text", "") or ""
        return self._classify_text(transcript_text, allowed_codes)

    def interpret_text(
        self,
        text: str,
        allowed_codes: Optional[list[str]] = None,
    ) -> VoiceInterpretationResult:
        return self._classify_text(text, allowed_codes)


def get_provider(provider_name: str):
    nombre = (provider_name or "gemini").strip().lower()
    if nombre == "groq":
        return GroqProvider()
    if nombre == "gemini":
        return GeminiProvider()
    raise ValueError(f"Proveedor de IA no soportado: {provider_name}")