import { IA_CONFIG } from './config.js';

export class WsClient {
    constructor({
        wsBaseUrl = IA_CONFIG.WS_BASE_URL,
        reconnectBaseMs = 1500,
        reconnectMaxMs = 10000,
        maxReconnectAttempts = 5,
        onOpen = null,
        onMessage = null,
        onError = null,
        onClose = null,
        onStatusChange = null,
        onEvent = null
    } = {}) {
        this.wsBaseUrl = String(wsBaseUrl || '').replace(/\/+$/, '');
        this.reconnectBaseMs = reconnectBaseMs;
        this.reconnectMaxMs = reconnectMaxMs;
        this.maxReconnectAttempts = maxReconnectAttempts;

        this.onOpen = onOpen;
        this.onMessage = onMessage;
        this.onError = onError;
        this.onClose = onClose;
        this.onStatusChange = onStatusChange;
        this.onEvent = onEvent;

        this.socket = null;
        this.vehicleId = IA_CONFIG.DEFAULT_VEHICLE_ID;
        this.shouldReconnect = false;
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this.status = 'disconnected'; // disconnected | connecting | connected | error
    }

    setStatus(nextStatus, detail = '') {
        this.status = nextStatus;
        if (typeof this.onStatusChange === 'function') {
            this.onStatusChange(nextStatus, detail);
        }
    }

    buildUrl(vehicleId) {
        const id = Number(vehicleId);
        const base = this.wsBaseUrl.endsWith('/ws/vehiculos')
            ? this.wsBaseUrl
            : `${this.wsBaseUrl}/ws/vehiculos`;
        let url = `${base}/${id}`;

        try {
            const token = localStorage.getItem('iot_token');
            if (token) {
                const sep = url.includes('?') ? '&' : '?';
                url = `${url}${sep}token=${encodeURIComponent(token)}`;
            }
        } catch (_) {}

        return url;
    }

    connect(vehicleId = this.vehicleId) {
        const id = Number(vehicleId);
        if (!Number.isInteger(id) || id <= 0) {
            this.setStatus('error', 'ID de vehículo inválido para WSS.');
            if (typeof this.onError === 'function') {
                this.onError(new Error('ID de vehículo inválido para WSS.'));
            }
            return;
        }

        this.clearReconnectTimer();
        this.vehicleId = id;
        this.shouldReconnect = true;

        this.closeSocketOnly();
        this.setStatus('connecting', `Conectando a vehículo #${id}...`);

        let ws;
        try {
            ws = new WebSocket(this.buildUrl(id));
        } catch (err) {
            this.setStatus('error', err?.message || 'Error al crear WebSocket.');
            if (typeof this.onError === 'function') {
                this.onError(err);
            }
            this.scheduleReconnect();
            return;
        }

        this.socket = ws;

        ws.addEventListener('open', (event) => {
            if (this.socket !== ws) return;
            this.reconnectAttempts = 0;
            this.setStatus('connected', `Conectado al canal WSS del vehículo #${id}.`);
            if (typeof this.onOpen === 'function') {
                this.onOpen(event);
            }
        });

        ws.addEventListener('message', (event) => {
            if (this.socket !== ws) return;
            let payload = null;
            try {
                payload = JSON.parse(event.data);
            } catch (_) {
                payload = { raw: String(event.data || '') };
            }

            const msgVehicleId = payload?.id_vehiculo ?? payload?.vehiculo_id ?? payload?.vehicle_id ?? null;
            if (msgVehicleId !== null && Number(msgVehicleId) !== Number(this.vehicleId)) {
                return;
            }

            if (typeof this.onMessage === 'function') {
                this.onMessage(payload, event.data);
            }
            if (typeof this.onEvent === 'function') {
                this.onEvent(payload, {
                    receivedAt: performance.now(),
                    timestampIso: new Date().toISOString()
                });
            }
        });

        ws.addEventListener('error', (event) => {
            if (this.socket !== ws) return;
            this.setStatus('error', 'Error de comunicación en el socket WSS.');
            if (typeof this.onError === 'function') {
                this.onError(event);
            }
        });

        ws.addEventListener('close', (event) => {
            if (this.socket !== ws) return;
            this.socket = null;

            const reason = event?.reason || `Código ${event?.code ?? 1006}`;
            if (!this.shouldReconnect) {
                this.setStatus('disconnected', `Desconectado (${reason}).`);
                if (typeof this.onClose === 'function') {
                    this.onClose(event);
                }
                return;
            }

            this.setStatus('disconnected', `Conexión WSS cerrada (${reason}).`);
            if (typeof this.onClose === 'function') {
                this.onClose(event);
            }
            this.scheduleReconnect();
        });
    }

    scheduleReconnect() {
        this.clearReconnectTimer();

        if (!this.shouldReconnect) return;

        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            this.shouldReconnect = false;
            this.setStatus('error', `Límite de reconexiones (${this.maxReconnectAttempts}) alcanzado.`);
            if (typeof this.onError === 'function') {
                this.onError(new Error('Se agotaron los reintentos automáticos de WSS.'));
            }
            return;
        }

        this.reconnectAttempts += 1;
        const delay = Math.min(
            this.reconnectMaxMs,
            this.reconnectBaseMs * Math.pow(2, this.reconnectAttempts - 1)
        );

        this.reconnectTimer = setTimeout(() => {
            if (this.shouldReconnect) {
                this.connect(this.vehicleId);
            }
        }, delay);
    }

    clearReconnectTimer() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    closeSocketOnly() {
        if (this.socket) {
            const current = this.socket;
            this.socket = null;
            try {
                current.close(1000, 'Reconexión o cierre solicitado');
            } catch (_) {}
        }
    }

    disconnect() {
        this.shouldReconnect = false;
        this.clearReconnectTimer();
        this.closeSocketOnly();
        this.setStatus('disconnected', 'Desconectado manualmente.');
    }
}