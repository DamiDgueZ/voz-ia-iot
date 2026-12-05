export const IA_CONFIG = {
    // API existente (21 APIs / WSS en EC2 vía ngrok HTTPS)
    API_BASE_URL: 'https://ultra-silver-unblessed.ngrok-free.dev',
    WS_BASE_URL: 'wss://ultra-silver-unblessed.ngrok-free.dev/ws/vehiculos',

    // Servicio auxiliar de IA en FastAPI (publicado por HTTPS tras proxy inverso, p.ej. puerto 8001)
    AI_SERVICE_URL: 'https://ultra-silver-unblessed.ngrok-free.dev/voice-ai',

    DEFAULT_VEHICLE_ID: 1,
    DEFAULT_PROVIDER: 'gemini', // 'gemini' | 'groq'
    LOCAL_MODE_DEFAULT: true,

    // Límites de captura de audio y duración simulada
    MAX_AUDIO_SECONDS: 8,
    MAX_AUDIO_BYTES: 2 * 1024 * 1024, // 2 MB
    REQUEST_TIMEOUT_MS: 20000,
    SIMULATED_DURATION_MIN_MS: 500,
    SIMULATED_DURATION_MAX_MS: 1000,

    // Catálogo real de comandos (códigos lógicos y respaldos numéricos de id_comando)
    CATALOGO_COMANDOS: {
        ADELANTE: { id_comando: 2, descripcion: 'Avanzar hacia adelante' },
        ATRAS: { id_comando: 1, descripcion: 'Retroceder hacia atrás' },
        GIRO_IZQUIERDA: { id_comando: 3, descripcion: 'Girar a la izquierda' },
        GIRO_DERECHA: { id_comando: 4, descripcion: 'Girar a la derecha' },
        LUZ: { id_comando: 7, descripcion: 'Alternar luces' },
        SONIDO: { id_comando: 8, descripcion: 'Activar sonido / claxon' },
        GARRA_ARRIBA: { id_comando: 9, descripcion: 'Subir pala / brazo' },
        GARRA_ABAJO: { id_comando: 10, descripcion: 'Bajar pala / brazo' },
        DERECHA: { id_comando: 11, descripcion: 'Rotación derecha' },
        IZQUIERDA: { id_comando: 12, descripcion: 'Rotación izquierda' },
        DETENER: { id_comando: 13, descripcion: 'Detener movimiento' }
    },

    ALLOWED_MIME_TYPES: [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/wav'
    ]
};