import { IA_CONFIG } from './config.js';
import { UIManager } from './ui.js';
import { AudioManager } from './audio-manager.js';
import { AIClient } from './ai-client.js';
import { CommandController } from './command-controller.js';
import { ApiClient } from './api-client.js';
import { WsClient } from './ws-client.js';
import { WakeWordAssistant } from './wake-word-assistant.js';

const ui = new UIManager();
const params = new URLSearchParams(window.location.search);
let vehicleId = parseInt(params.get('id'), 10) || IA_CONFIG.DEFAULT_VEHICLE_ID;
let catalogoActivo = { ...IA_CONFIG.CATALOGO_COMANDOS };
let initialized = false;

function getAuthHeadersSafe() {
    const headers = { 'Content-Type': 'application/json' };
    try {
        const token = localStorage.getItem('iot_token');
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
    } catch (_) {}
    return headers;
}

const apiClient = new ApiClient({
    baseUrl: IA_CONFIG.API_BASE_URL,
    timeoutMs: IA_CONFIG.REQUEST_TIMEOUT_MS,
    getAuthHeaders: getAuthHeadersSafe
});

const aiClient = new AIClient({
    baseUrl: IA_CONFIG.AI_SERVICE_URL,
    timeoutMs: IA_CONFIG.REQUEST_TIMEOUT_MS,
    getAuthHeaders: () => {
        try {
            const token = localStorage.getItem('iot_token');
            return token ? { Authorization: `Bearer ${token}` } : {};
        } catch (_) {
            return {};
        }
    }
});

const controller = new CommandController({
    catalogo: catalogoActivo,
    durationMinMs: IA_CONFIG.SIMULATED_DURATION_MIN_MS,
    durationMaxMs: IA_CONFIG.SIMULATED_DURATION_MAX_MS,
    onStateChange: (estado) => {
        ui.setEstadoSistema(estado);
        ui.setArmado(controller.armed, controller.localMode);
    },
    onProposalChange: (propuesta) => {
        const puedeConfirmar = Boolean(propuesta && propuesta.valido && !controller.localMode && controller.armed);
        ui.mostrarPropuesta(propuesta, puedeConfirmar);
    },
    onExecuteCommand: async (cmd) => {
        ui.setMetricas({ httpTexto: 'Enviando...' });
        const res = await apiClient.enviarComando(vehicleId, {
            idComando: cmd.id_comando,
            origen: 'Voz IA Web REST'
        });
        ui.setMetricas({ httpTexto: `HTTP ${res.status} (${Math.round(res.latencyMs)} ms)` });
        ui.setServiceBadge('api', 'OK', 'success');
        return res;
    },
    onLog: (msg, nivel) => ui.log(msg, nivel)
});

const audioManager = new AudioManager({
    maxSeconds: IA_CONFIG.MAX_AUDIO_SECONDS,
    maxBytes: IA_CONFIG.MAX_AUDIO_BYTES,
    allowedMimeTypes: IA_CONFIG.ALLOWED_MIME_TYPES,
    onTick: (seg, maxSeg) => {
        ui.setEstadoGrabacion({
            grabando: true,
            texto: 'Grabando instrucción...',
            segundos: seg,
            maxSegundos: maxSeg
        });
    },
    onWave: (freq, activa) => {
        ui.dibujarOnda(freq, activa);
    },
    onError: (msg) => {
        ui.setEstadoGrabacion({ grabando: false, texto: 'Inactivo', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
        ui.setMensajeValidacion(msg, 'warning');
        ui.log(msg, 'warn');
        if (controller.state === 'GRABANDO') {
            controller.clearProposal('');
            controller._transition(controller.armed ? 'ARMADO' : 'DESARMADO');
        }
    }
});

const wsClient = new WsClient({
    wsBaseUrl: IA_CONFIG.WS_BASE_URL,
    onOpen: () => {
        ui.setServiceBadge('wss', 'Conectado', 'success');
        ui.log(`WebSocket conectado a vehículo #${vehicleId}.`, 'wss');
    },
    onMessage: (data) => {
        const vehiculoMsg = data?.id_vehiculo ?? data?.id_vehiculo_iot ?? data?.vehiculo_id ?? null;
        if (vehiculoMsg !== null && Number(vehiculoMsg) !== Number(vehicleId)) {
            return;
        }
        const resumen = data?.evento || data?.comando || data?.tipo || 'Mensaje WSS';
        const cmdId = data?.id_comando ? ` [cmd:${data.id_comando}]` : '';
        const textoEvento = `${resumen}${cmdId}`;
        ui.setMetricas({ wssTexto: textoEvento });
        ui.log(`Evento WSS recibido: ${JSON.stringify(data)}`, 'wss');
    },
    onError: () => {
        ui.setServiceBadge('wss', 'Error', 'danger');
        ui.log('Error en la conexión WebSocket.', 'err');
    },
    onClose: () => {
        ui.setServiceBadge('wss', 'Desconectado', 'danger');
        controller.disarm('Conexión WSS cerrada; sistema desarmado por seguridad.', { triggerErrorState: true });
    }
});

function setAssistantUI(texto, variante = 'secondary', activo = false) {
    const badge = document.getElementById('badge-asistente-voz');
    const btn = document.getElementById('btn-toggle-asistente');
    if (badge) {
        badge.className = `badge bg-${variante} font-monospace`;
        badge.textContent = texto;
    }
    if (btn) {
        btn.className = activo
            ? 'btn btn-sm btn-warning text-dark fw-bold'
            : 'btn btn-sm btn-outline-warning fw-bold';
        btn.innerHTML = activo
            ? '<i class="fas fa-ear-listen me-1"></i>Detener Escucha'
            : '<i class="fas fa-ear-listen me-1"></i>Activar Escucha';
    }
}

const wakeAssistant = new WakeWordAssistant({
    defaultWakeWord: 'OYE EXCAVADORA',
    lang: 'es-MX',
    onHeard: (frase) => {
        const el = document.getElementById('texto-escuchado-asistente');
        if (el) el.textContent = frase;
    },
    onStatusChange: (texto, variante) => {
        setAssistantUI(texto, variante, wakeAssistant.listening);
    },
    onLog: (msg, nivel) => ui.log(msg, nivel),
    onCommandPhrase: async (commandText, rawTranscript) => {
        ui.log(`Asistente "${wakeAssistant.wakeWord}" detectó orden: "${commandText}" (de "${rawTranscript}")`, 'info');
        await procesarResultadoIA(
            aiClient.interpretText({
                text: commandText,
                provider: getSelectedProvider(),
                allowedCodes: controller.getAllowedCodes(),
                vehicleId
            }),
            { origen: 'asistente', autoConfirm: true }
        );
    }
});

function getSelectedProvider() {
    const sel = document.getElementById('select-proveedor-ia');
    return sel ? sel.value : IA_CONFIG.DEFAULT_PROVIDER;
}

async function cargarCatalogoReal(idVeh) {
    try {
        const { data } = await apiClient.getComandos(idVeh);
        const lista = Array.isArray(data) ? data : (data.comandos || []);
        if (!Array.isArray(lista) || lista.length === 0) return;

        const actualizado = { ...IA_CONFIG.CATALOGO_COMANDOS };
        for (const cmd of lista) {
            if (cmd.activo === false || cmd.activo === 0) continue;
            const nombreUpper = String(cmd.nombre || '').toUpperCase().trim();
            const codigo = parseInt(cmd.codigo, 10);
            const idCmd = parseInt(cmd.id_comando, 10);
            if (Number.isNaN(idCmd)) continue;

            if (nombreUpper.includes('ADELANTE') || nombreUpper.includes('AVANZAR') || codigo === 2) {
                actualizado.ADELANTE.id_comando = idCmd;
            } else if (nombreUpper.includes('ATRAS') || nombreUpper.includes('RETROCEDER') || codigo === 1) {
                actualizado.ATRAS.id_comando = idCmd;
            } else if (nombreUpper.includes('GIRO_IZQUIERDA') || nombreUpper.includes('GIRAR_IZQUIERDA') || codigo === 3) {
                actualizado.GIRO_IZQUIERDA.id_comando = idCmd;
            } else if (nombreUpper.includes('GIRO_DERECHA') || nombreUpper.includes('GIRAR_DERECHA') || codigo === 4) {
                actualizado.GIRO_DERECHA.id_comando = idCmd;
            } else if (nombreUpper.includes('LUZ') || codigo === 7) {
                actualizado.LUZ.id_comando = idCmd;
            } else if (nombreUpper.includes('SONIDO') || nombreUpper.includes('CLAXON') || codigo === 8) {
                actualizado.SONIDO.id_comando = idCmd;
            } else if (nombreUpper.includes('GARRA_ARRIBA') || nombreUpper.includes('SUBIR_BRAZO') || codigo === 9) {
                actualizado.GARRA_ARRIBA.id_comando = idCmd;
            } else if (nombreUpper.includes('GARRA_ABAJO') || nombreUpper.includes('BAJAR_BRAZO') || codigo === 10) {
                actualizado.GARRA_ABAJO.id_comando = idCmd;
            } else if (nombreUpper === 'DERECHA' || codigo === 11) {
                actualizado.DERECHA.id_comando = idCmd;
            } else if (nombreUpper === 'IZQUIERDA' || codigo === 12) {
                actualizado.IZQUIERDA.id_comando = idCmd;
            } else if (nombreUpper.includes('DETENER') || nombreUpper.includes('APAGAR') || codigo === 13) {
                actualizado.DETENER.id_comando = idCmd;
            }
        }

        catalogoActivo = actualizado;
        controller.setCatalogo(catalogoActivo);
        ui.log('Catálogo de comandos sincronizado desde la API.', 'ok');
    } catch (err) {
        ui.log(`Catálogo remoto no disponible (${err.message}); usando catálogo base.`, 'warn');
    }
}

async function verificarServiciosIniciales(idVeh) {
    try {
        await apiClient.getHistorial(idVeh);
        ui.setServiceBadge('api', 'OK', 'success');
        ui.setServiceBadge('rds', 'Online', 'success');
    } catch (err) {
        ui.setServiceBadge('api', 'Sin verificar', 'secondary');
        ui.setServiceBadge('rds', 'Sin verificar', 'secondary');
        ui.log(`Diagnóstico inicial API/RDS: ${err.message} (marcado como Sin verificar).`, 'warn');
    }
}

async function procesarResultadoIA(promiseResultado, { origen = 'audio', autoConfirm = false } = {}) {
    controller.onInterpretationStarted(origen);
    ui.setMensajeValidacion('Interpretando instrucción con IA...', 'info');

    try {
        const { proposal, latencyMs } = await promiseResultado;
        const lat = typeof latencyMs === 'number' && !Number.isNaN(latencyMs) ? latencyMs : null;
        ui.setMetricas({ latenciaMs: lat });
        ui.setServiceBadge('ia', 'OK', 'success');

        const validacion = controller.receiveProposal(proposal);
        if (validacion.accepted) {
            if (autoConfirm && !controller.localMode && controller.armed) {
                await controller.confirmPendingProposal();
                ui.setMensajeValidacion(`Ejecutado por palabra activadora (${proposal.codigo}).`, 'success');
                return;
            }
            const msg = controller.localMode
                ? 'Propuesta válida en Modo Local (desactiva Modo Local y ARMA el sistema para confirmar envío remoto).'
                : controller.armed
                    ? 'Propuesta válida. Presiona "Confirmar y Enviar Comando" para ejecutar.'
                    : 'Propuesta válida. Presiona "Habilitar Envío (ARMAR)" y luego "Confirmar".';
            ui.setMensajeValidacion(msg, 'success');
        } else {
            ui.setMensajeValidacion(validacion.reason, 'danger');
        }
    } catch (err) {
        const latErr = typeof err?.latencyMs === 'number' && !Number.isNaN(err.latencyMs) ? err.latencyMs : null;
        ui.setMetricas({ latenciaMs: latErr });
        if (err.status === 429) {
            ui.setServiceBadge('ia', 'Cuota 429', 'warning');
            ui.setMensajeValidacion('Cuota gratuita de IA agotada (HTTP 429). No se activan pagos.', 'warning');
        } else {
            ui.setServiceBadge('ia', 'Error', 'danger');
            ui.setMensajeValidacion(`Error de IA: ${err.message}`, 'danger');
        }
        controller.disarm(`Fallo en interpretación IA: ${err.message}. Sistema desarmado.`, {
            triggerErrorState: true
        });
    }
}

function bindEvents() {
    document.getElementById('btn-modo-local')?.addEventListener('click', () => {
        if (audioManager.state !== 'idle') {
            audioManager.cancelRecording('');
            ui.setEstadoGrabacion({ grabando: false, texto: 'Inactivo', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
        }
        controller.setLocalMode(!controller.localMode);
        ui.setModoLocal(controller.localMode);
        ui.setArmado(controller.armed, controller.localMode);
        ui.setMensajeValidacion(
            controller.localMode
                ? 'Modo Local activado. No se envían comandos a AWS.'
                : 'Modo Local desactivado. Sistema en DESARMADO.',
            'info'
        );
    });

    document.getElementById('btn-armar-sistema')?.addEventListener('click', () => {
        const estadoArmado = controller.toggleArm();
        ui.setArmado(controller.armed, controller.localMode);
        if (!controller.localMode) {
            ui.setMensajeValidacion(
                estadoArmado
                    ? 'Sistema ARMADO. Ya puedes confirmar propuestas o usar la palabra activadora.'
                    : 'Sistema DESARMADO.',
                estadoArmado ? 'success' : 'secondary'
            );
        }
    });

    document.getElementById('btn-detener-directo')?.addEventListener('click', async () => {
        if (audioManager.state !== 'idle') {
            audioManager.cancelRecording('');
            ui.setEstadoGrabacion({ grabando: false, texto: 'Inactivo', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
        }
        try {
            const res = await controller.triggerStop('Paro inmediato DETENER (sin IA).');
            if (res && res.status) {
                ui.setMetricas({ httpTexto: `STOP HTTP ${res.status}` });
            }
            ui.setMensajeValidacion('Comando DETENER enviado directamente.', 'warning');
        } catch (err) {
            ui.setMensajeValidacion(`Error al enviar DETENER: ${err.message}`, 'danger');
        }
    });

    document.getElementById('btn-grabar')?.addEventListener('click', async () => {
        await audioManager.startRecording();
        if (audioManager.state === 'recording') {
            controller.onRecordingStarted();
            ui.setEstadoGrabacion({ grabando: true, texto: 'Grabando...', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
            ui.setMensajeValidacion('Habla con claridad una sola instrucción corta (máx. 8 segundos).', 'warning');
        }
    });

    document.getElementById('btn-finalizar')?.addEventListener('click', async () => {
        const audioData = await audioManager.stopRecording();
        ui.setEstadoGrabacion({ grabando: false, texto: 'Procesando audio...', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
        if (!audioData) return;

        ui.log(`Audio capturado (${audioData.mimeType}, ${(audioData.sizeBytes / 1024).toFixed(1)} KB, ${audioData.durationSeconds}s).`, 'info');
        await procesarResultadoIA(
            aiClient.interpretAudio({
                audioBlob: audioData.blob,
                mimeType: audioData.mimeType,
                durationSeconds: audioData.durationSeconds,
                provider: getSelectedProvider(),
                allowedCodes: controller.getAllowedCodes(),
                vehicleId
            }),
            { origen: 'audio', autoConfirm: false }
        );
    });

    document.getElementById('btn-cancelar')?.addEventListener('click', () => {
        audioManager.cancelRecording('Grabación cancelada.');
        ui.setEstadoGrabacion({ grabando: false, texto: 'Inactivo', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
    });

    document.getElementById('btn-interpretar-texto')?.addEventListener('click', async () => {
        const input = document.getElementById('input-texto-prueba');
        const texto = (input?.value || '').trim();
        if (!texto) {
            ui.setMensajeValidacion('Escribe una frase de prueba antes de interpretar.', 'warning');
            return;
        }
        await procesarResultadoIA(
            aiClient.interpretText({
                text: texto,
                provider: getSelectedProvider(),
                allowedCodes: controller.getAllowedCodes(),
                vehicleId
            }),
            { origen: 'texto', autoConfirm: false }
        );
    });

    document.getElementById('input-palabra-activadora')?.addEventListener('change', (ev) => {
        wakeAssistant.setWakeWord(ev.target.value);
        ui.log(`Palabra activadora actualizada a: "${wakeAssistant.wakeWord}".`, 'info');
    });

    document.getElementById('btn-toggle-asistente')?.addEventListener('click', () => {
        const inputWake = document.getElementById('input-palabra-activadora');
        if (inputWake?.value) {
            wakeAssistant.setWakeWord(inputWake.value);
        }
        if (wakeAssistant.listening) {
            wakeAssistant.stop('Escucha de palabra activadora detenida.');
        } else {
            wakeAssistant.start();
        }
    });

    document.getElementById('btn-confirmar-propuesta')?.addEventListener('click', async () => {
        try {
            await controller.confirmPendingProposal();
            ui.setMensajeValidacion('Comando confirmado y despachado.', 'success');
        } catch (err) {
            ui.setMensajeValidacion(`No se pudo confirmar el comando: ${err.message}`, 'danger');
        }
    });

    document.getElementById('btn-rechazar-propuesta')?.addEventListener('click', () => {
        controller.clearProposal('Propuesta descartada por el usuario.');
        ui.setMensajeValidacion('Propuesta cancelada. No se envió ningún comando.', 'secondary');
    });

    document.getElementById('btn-limpiar-consola')?.addEventListener('click', () => {
        ui.limpiarConsola();
    });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            if (wakeAssistant.listening) {
                wakeAssistant.stop('Pantalla oculta: asistente de voz detenido por seguridad.');
            }
            if (audioManager.state !== 'idle') {
                audioManager.cancelRecording('Pantalla oculta: grabación cancelada por seguridad.');
            }
            controller.disarm('Pantalla oculta: propuesta cancelada y sistema desarmado.', {
                sendStop: true
            });
            ui.setArmado(controller.armed, controller.localMode);
        }
    });
}

async function initApp() {
    if (initialized) return;
    initialized = true;

    ui.setVehiculo(vehicleId);
    ui.setModoLocal(controller.localMode);
    ui.setArmado(controller.armed, controller.localMode);
    ui.setEstadoSistema('DESARMADO');
    ui.setEstadoGrabacion({ grabando: false, texto: 'Inactivo', segundos: 0, maxSegundos: IA_CONFIG.MAX_AUDIO_SECONDS });
    ui.dibujarOnda(null, false);
    ui.limpiarPropuesta();
    setAssistantUI(wakeAssistant.isSupported() ? 'Inactivo' : 'No soportado', 'secondary', false);
    bindEvents();

    ui.log(`Módulo Voz IA inicializado para vehículo #${vehicleId} (inicia DESARMADO, hardware desconectado).`, 'info');
    await cargarCatalogoReal(vehicleId);
    await verificarServiciosIniciales(vehicleId);
    wsClient.connect(vehicleId);
}

document.addEventListener('DOMContentLoaded', initApp);