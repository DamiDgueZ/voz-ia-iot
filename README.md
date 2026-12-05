<<<<<<< HEAD
# Voz IA IoT — Control por Voz en Lenguaje Natural para Excavadora IoT (Práctica 5.3)

Aplicación web independiente que captura instrucciones de voz (y respaldo por texto) en español para interpretar intenciones de movimiento mediante Inteligencia Artificial y controlar virtualmente una excavadora IoT a través de servicios **REST** y **WebSockets (WSS)** en **AWS**, manteniendo el **hardware físico desconectado**.

- **Repositorio GitHub:** `https://github.com/damidguez/voz-ia-iot`
- **Despliegue Frontend (GitHub Pages HTTPS):** `https://damidguez.github.io/voz-ia-iot/`

---

## 1. Arquitectura General

El sistema mantiene desacoplado el servicio auxiliar de IA respecto a las 21 APIs existentes en AWS EC2 y la base de datos MySQL en AWS RDS, sin modificar los contratos previos ni las prácticas anteriores (`CONTROL 4.1`, `Visión 5.1`, `Sensores 5.2`).

```text
Usuario (Voz / Texto)
   │
   ▼
Frontend Web (GitHub Pages - HTTPS)
   ├── Captura de audio (getUserMedia + MediaRecorder, máx. 8s / 2MB)
   ├── Asistente manos libres opcional ("OYE EXCAVADORA")
   ├── Máquina de estados y validación local (CommandController)
   │
   ├──► Servicio Auxiliar IA (FastAPI en EC2, puerto 8001 tras proxy HTTPS)
   │       ├── Proveedor Gemini (multimodal audio/texto -> JSON)
   │       └── Proveedor Groq (Whisper STT + Chat LLM -> JSON)
   │
   ├──► API REST Existente en EC2 (POST /vehiculos/{id}/mover, GET /comandos, /historial)
   │       └── Registro en MySQL (AWS RDS)
   │
   └──► Canal WebSocket WSS (/ws/vehiculos/{id})
           └── Telemetría y eventos en tiempo real (Navegador + Postman)
```

---

## 2. Estructura del Proyecto

```text
practica-5-3-ia-iot/
├── index.html                        # Interfaz responsiva y accesible (Bootstrap 5 + Dark UI)
├── README.md                         # Documentación técnica del proyecto
├── .gitignore                        # Exclusión de secretos (.env), entornos virtuales y temporales
├── assets/
│   ├── favicon.ico                   # Ícono de la aplicación
│   ├── css/
│   │   └── styles.css                # Estilos personalizados, paneles glass y foco accesible
│   └── js/
│       ├── config.js                 # URLs HTTPS/WSS, límites de audio y catálogo base
│       ├── ui.js                     # Gestión del DOM, onda de audio, badges y consola con hora
│       ├── audio-manager.js          # Captura con getUserMedia / MediaRecorder y liberación de pistas
│       ├── ai-client.js              # Cliente Fetch hacia el servicio auxiliar de IA
│       ├── api-client.js             # Cliente Fetch modular para las APIs REST de EC2
│       ├── ws-client.js              # Cliente WebSocket con reconexión controlada y filtrado por ID
│       ├── command-controller.js     # Máquina de estados, validación de propuestas y paro DETENER
│       ├── wake-word-assistant.js    # Módulo independiente de escucha con palabra activadora
│       └── app.js                    # Orquestador principal de eventos e integración
└── backend/
    ├── main.py                       # Servicio auxiliar FastAPI (POST /voice/interpret, /voice/interpret-text)
    ├── providers.py                  # Adaptadores intercambiables para Gemini y Groq
    ├── schemas.py                    # Modelos Pydantic y validación estricta de catálogo/duración
    ├── requirements.txt              # Dependencias de Python
    └── .env.example                  # Plantilla de variables de entorno (sin secretos reales)
```

---

## 3. Catálogo de Comandos Autorizados y Frases Naturales

La IA únicamente puede proponer códigos pertenecientes al catálogo real del vehículo (`id_vehiculo = 1`), con una duración simulada acotada entre `500 ms` y `1000 ms`. Además, resuelve palabras sueltas asociadas a un único mecanismo (como *"arriba"* o *"abajo"* para la garra) y expresiones opuestas (*"lo contrario de abajo"* -> `GARRA_ARRIBA`).

| Código Lógico | `id_comando` | Descripción | Ejemplos de frases en español |
| :--- | :---: | :--- | :--- |
| `ADELANTE` | `2` | Avanzar hacia adelante | *"avanza"*, *"ve hacia adelante"*, *"dale para adelante"* |
| `ATRAS` | `1` | Retroceder hacia atrás | *"retrocede"*, *"ve para atrás"*, *"lo contrario de adelante"* |
| `GIRO_IZQUIERDA` | `3` | Girar a la izquierda | *"gira a la izquierda"*, *"dobla a la izquierda"* |
| `GIRO_DERECHA` | `4` | Girar a la derecha | *"gira a la derecha"*, *"dobla a la derecha"* |
| `GARRA_ARRIBA` | `9` | Subir pala / brazo | *"sube la garra"*, *"arriba"*, *"lo contrario de abajo"* |
| `GARRA_ABAJO` | `10` | Bajar pala / brazo | *"baja la garra"*, *"abajo"*, *"desciende la pala"* |
| `DERECHA` | `11` | Rotación derecha | *"rota a la derecha"*, *"derecha"* |
| `IZQUIERDA` | `12` | Rotación izquierda | *"rota a la izquierda"*, *"izquierda"* |
| `LUZ` | `7` | Alternar luces | *"enciende las luces"*, *"prende la luz"*, *"luces"* |
| `SONIDO` | `8` | Activar sonido / claxon | *"toca el claxon"*, *"pita"*, *"activa el sonido"* |
| `DETENER` | `13` | Detener movimiento | *"detente"*, *"frena"*, *"para"* (o botón directo **DETENER**) |

**Instrucciones rechazadas (`valido: false`):** negaciones (*"no avances"*), órdenes múltiples (*"avanza y gira"*), ambigüedades sin acción única (*"muévete"*, *"haz algo"*), silencio, conversación casual o códigos fuera del catálogo.

---

## 4. Proveedores de IA Configurados (Plan Gratuito)

El servicio auxiliar soporta dos proveedores seleccionables desde la interfaz, configurados exclusivamente mediante variables de entorno en el servidor (`backend/.env`) bajo planes gratuitos sin facturación habilitada:

1. **Google Gemini (`gemini`):** procesamiento multimodal directo de audio y texto con salida estructurada en JSON (`application/json`) usando el SDK `google-genai`.
2. **Groq (`groq`):** transcripción de voz en español mediante `whisper-large-v3-turbo` seguida de clasificación semántica en JSON mediante `llama-3.3-70b-versatile`.

> **Nota sobre privacidad y cuotas:** El audio capturado se envía al proveedor de IA seleccionado únicamente para su interpretación en tiempo real y no se almacena en el servidor. Ambos proveedores operan bajo cuotas gratuitas limitadas; ante un error `HTTP 429`, el sistema informa cuota agotada y desarma el control sin activar pagos.

---

## 5. Seguridad, Estados y Modos de Operación

- **Máquina de estados explícita:** `DESARMADO`, `ARMADO`, `GRABANDO`, `INTERPRETANDO`, `PROPUESTA`, `CONFIRMADO` y `ERROR`.
- **Inicio seguro:** La aplicación inicia en `DESARMADO` y con **Modo Local: ON** activado por defecto (permite probar la interpretación de IA sin enviar peticiones de movimiento a AWS).
- **Confirmación explícita:** En el flujo estándar, toda propuesta válida requiere desactivar el Modo Local, armar el sistema (**ARMAR**) y pulsar **Confirmar y Enviar Comando**.
- **Paro prioritario `DETENER`:** Ejecuta `id_comando = 13` directamente por REST sin pasar por IA, invalida propuestas pendientes, ignora respuestas tardías y desarma el sistema.
- **Asistente Manos Libres (`"OYE EXCAVADORA"`):** Sección independiente que escucha continuamente mediante Web Speech API; al detectar la palabra activadora seguida de una orden, la valida con la IA y la ejecuta directamente **solo si** el sistema está `ARMADO` y `Modo Local` está desactivado.
- **Protección ante fallos:** Ante pérdida de WSS, error de IA, timeout, JSON inválido o cambio/ocultamiento de pestaña (`visibilitychange`), se cancelan propuestas y se desarma el control sin reenvíos automáticos.

---

## 6. Dependencias y Entorno de Ejecución

- **Frontend:** HTML5, CSS3, Bootstrap 5.3, Font Awesome 6, JavaScript ES6+ (`Fetch API`, `MediaRecorder`, `Web Audio API`, `WebSockets`, `SpeechRecognition`).
- **Navegadores compatibles:** Google Chrome y Microsoft Edge (escritorio y móvil sobre HTTPS).
- **Backend auxiliar (EC2):** Python 3.10+, `fastapi`, `uvicorn`, `python-multipart`, `python-dotenv`, `google-genai`, `groq`, `pydantic`.

### Instalación y ejecución local del servicio auxiliar

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # Configurar GEMINI_API_KEY / GROQ_API_KEY
uvicorn main:app --host 127.0.0.1 --port 8001
```

---

## 7. Guía de Integración Futura con `CONTROL` (4.1)

Para integrar este módulo en el panel unificado `CONTROL` junto con joystick manual, visión artificial (`5.1`) y sensores (`5.2`):

1. **Reutilización modular:** Importar `AudioManager`, `AIClient` y `CommandController` como módulos independientes, conectando `onExecuteCommand` al cliente REST centralizado de `CONTROL`.
2. **Arbitraje exclusivo de fuente:** Implementar un selector único de fuente activa (`Manual` | `Visión` | `Sensores` | `Voz IA`) de modo que solo una modalidad pueda emitir comandos a la vez.
3. **Paro automático al conmutar:** Al cambiar de fuente de control o desactivar el módulo de voz, disparar automáticamente `DETENER` (`id_comando = 13`) y desarmar el canal de voz.
4. **Seguridad física previa a conectar hardware:** Mantener el vehículo físico desconectado durante pruebas virtuales; antes de habilitar actuadores reales, incorporar un *watchdog* de pérdida de señal en el microcontrolador y un botón de paro de emergencia físico independiente.

---

## 8. Créditos

- **Autora:** Damaris Domínguez Zapata
- **Carrera:** Ingeniería en Sistemas Computacionales — TecNM Campus Pachuca
- **Asignatura:** Sistemas Programables / IoT — Práctica 5.3: IA para IoT (2026)
=======
Voz IA IoT — Control por Voz en Lenguaje Natural para Excavadora IoT (Práctica 5.3)
Aplicación web independiente que captura instrucciones de voz (y respaldo por texto) en español para interpretar intenciones de movimiento mediante Inteligencia Artificial y controlar virtualmente una excavadora IoT a través de servicios REST y WebSockets (WSS) en AWS, manteniendo el hardware físico desconectado.
Repositorio GitHub: https://github.com/damidguez/voz-ia-iot
Despliegue Frontend (GitHub Pages HTTPS): https://damidguez.github.io/voz-ia-iot/

1. Arquitectura General
El sistema mantiene desacoplado el servicio auxiliar de IA respecto a las 21 APIs existentes en AWS EC2 y la base de datos MySQL en AWS RDS, sin modificar los contratos previos ni las prácticas anteriores (CONTROL 4.1, Visión 5.1, Sensores 5.2).
Usuario (Voz / Texto)
   │
   ▼
Frontend Web (GitHub Pages - HTTPS)
   ├── Captura de audio (getUserMedia + MediaRecorder, máx. 8s / 2MB)
   ├── Asistente manos libres opcional ("OYE EXCAVADORA")
   ├── Máquina de estados y validación local (CommandController)
   │
   ├──► Servicio Auxiliar IA (FastAPI en EC2, puerto 8001 tras proxy HTTPS)
   │       ├── Proveedor Gemini (multimodal audio/texto -> JSON)
   │       └── Proveedor Groq (Whisper STT + Chat LLM -> JSON)
   │
   ├──► API REST Existente en EC2 (POST /vehiculos/{id}/mover, GET /comandos, /historial)
   │       └── Registro en MySQL (AWS RDS)
   │
   └──► Canal WebSocket WSS (/ws/vehiculos/{id})
           └── Telemetría y eventos en tiempo real (Navegador + Postman)

2. Estructura del Proyecto
practica-5-3-ia-iot/
├── index.html                        # Interfaz responsiva y accesible (Bootstrap 5 + Dark UI)
├── README.md                         # Documentación técnica del proyecto
├── .gitignore                        # Exclusión de secretos (.env), entornos virtuales y temporales
├── assets/
│   ├── favicon.ico                   # Ícono de la aplicación
│   ├── css/
│   │   └── styles.css                # Estilos personalizados, paneles glass y foco accesible
│   └── js/
│       ├── config.js                 # URLs HTTPS/WSS, límites de audio y catálogo base
│       ├── ui.js                     # Gestión del DOM, onda de audio, badges y consola con hora
│       ├── audio-manager.js          # Captura con getUserMedia / MediaRecorder y liberación de pistas
│       ├── ai-client.js              # Cliente Fetch hacia el servicio auxiliar de IA
│       ├── api-client.js             # Cliente Fetch modular para las APIs REST de EC2
│       ├── ws-client.js              # Cliente WebSocket con reconexión controlada y filtrado por ID
│       ├── command-controller.js     # Máquina de estados, validación de propuestas y paro DETENER
│       ├── wake-word-assistant.js    # Módulo independiente de escucha con palabra activadora
│       └── app.js                    # Orquestador principal de eventos e integración
└── backend/
    ├── main.py                       # Servicio auxiliar FastAPI (POST /voice/interpret, /voice/interpret-text)
    ├── providers.py                  # Adaptadores intercambiables para Gemini y Groq
    ├── schemas.py                    # Modelos Pydantic y validación estricta de catálogo/duración
    ├── requirements.txt              # Dependencias de Python
    └── .env.example                  # Plantilla de variables de entorno (sin secretos reales)

3. Catálogo de Comandos Autorizados y Frases Naturales
La IA únicamente puede proponer códigos pertenecientes al catálogo real del vehículo (id_vehiculo = 1), con una duración simulada acotada entre 500 ms y 1000 ms. Además, resuelve palabras sueltas asociadas a un único mecanismo (como "arriba" o "abajo" para la garra) y expresiones opuestas ("lo contrario de abajo" -> GARRA_ARRIBA).
Código Lógico
id_comando
Descripción
Ejemplos de frases en español
ADELANTE
2
Avanzar hacia adelante
"avanza", "ve hacia adelante", "dale para adelante"
ATRAS
1
Retroceder hacia atrás
"retrocede", "ve para atrás", "lo contrario de adelante"
GIRO_IZQUIERDA
3
Girar a la izquierda
"gira a la izquierda", "dobla a la izquierda"
GIRO_DERECHA
4
Girar a la derecha
"gira a la derecha", "dobla a la derecha"
GARRA_ARRIBA
9
Subir pala / brazo
"sube la garra", "arriba", "lo contrario de abajo"
GARRA_ABAJO
10
Bajar pala / brazo
"baja la garra", "abajo", "desciende la pala"
DERECHA
11
Rotación derecha
"rota a la derecha", "derecha"
IZQUIERDA
12
Rotación izquierda
"rota a la izquierda", "izquierda"
LUZ
7
Alternar luces
"enciende las luces", "prende la luz", "luces"
SONIDO
8
Activar sonido / claxon
"toca el claxon", "pita", "activa el sonido"
DETENER
13
Detener movimiento
"detente", "frena", "para" (o botón directo DETENER)

Instrucciones rechazadas (valido: false): negaciones ("no avances"), órdenes múltiples ("avanza y gira"), ambigüedades sin acción única ("muévete", "haz algo"), silencio, conversación casual o códigos fuera del catálogo.

4. Proveedores de IA Configurados (Plan Gratuito)
El servicio auxiliar soporta dos proveedores seleccionables desde la interfaz, configurados exclusivamente mediante variables de entorno en el servidor (backend/.env) bajo planes gratuitos sin facturación habilitada:
Google Gemini (gemini): procesamiento multimodal directo de audio y texto con salida estructurada en JSON (application/json) usando el SDK google-genai.
Groq (groq): transcripción de voz en español mediante whisper-large-v3-turbo seguida de clasificación semántica en JSON mediante llama-3.3-70b-versatile.
Nota sobre privacidad y cuotas: El audio capturado se envía al proveedor de IA seleccionado únicamente para su interpretación en tiempo real y no se almacena en el servidor. Ambos proveedores operan bajo cuotas gratuitas limitadas; ante un error HTTP 429, el sistema informa cuota agotada y desarma el control sin activar pagos.

5. Seguridad, Estados y Modos de Operación
Máquina de estados explícita: DESARMADO, ARMADO, GRABANDO, INTERPRETANDO, PROPUESTA, CONFIRMADO y ERROR.
Inicio seguro: La aplicación inicia en DESARMADO y con Modo Local: ON activado por defecto (permite probar la interpretación de IA sin enviar peticiones de movimiento a AWS).
Confirmación explícita: En el flujo estándar, toda propuesta válida requiere desactivar el Modo Local, armar el sistema (ARMAR) y pulsar Confirmar y Enviar Comando.
Paro prioritario DETENER: Ejecuta id_comando = 13 directamente por REST sin pasar por IA, invalida propuestas pendientes, ignora respuestas tardías y desarma el sistema.
Asistente Manos Libres ("OYE EXCAVADORA"): Sección independiente que escucha continuamente mediante Web Speech API; al detectar la palabra activadora seguida de una orden, la valida con la IA y la ejecuta directamente solo si el sistema está ARMADO y Modo Local está desactivado.
Protección ante fallos: Ante pérdida de WSS, error de IA, timeout, JSON inválido o cambio/ocultamiento de pestaña (visibilitychange), se cancelan propuestas y se desarma el control sin reenvíos automáticos.

6. Dependencias y Entorno de Ejecución
Frontend: HTML5, CSS3, Bootstrap 5.3, Font Awesome 6, JavaScript ES6+ (Fetch API, MediaRecorder, Web Audio API, WebSockets, SpeechRecognition).
Navegadores compatibles: Google Chrome y Microsoft Edge (escritorio y móvil sobre HTTPS).
Backend auxiliar (EC2): Python 3.10+, fastapi, uvicorn, python-multipart, python-dotenv, google-genai, groq, pydantic.
Instalación y ejecución local del servicio auxiliar
cd backend
python -m venv .venv
source .venv/bin/activate        # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # Configurar GEMINI_API_KEY / GROQ_API_KEY
uvicorn main:app --host 127.0.0.1 --port 8001

7. Guía de Integración Futura con CONTROL (4.1)
Para integrar este módulo en el panel unificado CONTROL junto con joystick manual, visión artificial (5.1) y sensores (5.2):
Reutilización modular: Importar AudioManager, AIClient y CommandController como módulos independientes, conectando onExecuteCommand al cliente REST centralizado de CONTROL.
Arbitraje exclusivo de fuente: Implementar un selector único de fuente activa (Manual | Visión | Sensores | Voz IA) de modo que solo una modalidad pueda emitir comandos a la vez.
Paro automático al conmutar: Al cambiar de fuente de control o desactivar el módulo de voz, disparar automáticamente DETENER (id_comando = 13) y desarmar el canal de voz.
Seguridad física previa a conectar hardware: Mantener el vehículo físico desconectado durante pruebas virtuales; antes de habilitar actuadores reales, incorporar un watchdog de pérdida de señal en el microcontrolador y un botón de paro de emergencia físico independiente.

8. Créditos
Autora: Damaris Domínguez Zapata
Carrera: Ingeniería en Sistemas Computacionales — TecNM Campus Pachuca
Asignatura: Sistemas Programables / IoT — Práctica 5.3: IA para IoT (2026)
>>>>>>> 7887c5da8f013b4507887b135895f7eefc261003
