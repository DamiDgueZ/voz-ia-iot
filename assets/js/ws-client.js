export class WsClient {
    constructor({ wsBaseUrl, reconnectDelayMs = 3000, maxReconnects = 5, onOpen, onMessage, onError, onClose } = {}) {
        this.wsBaseUrl = (wsBaseUrl || '').replace(/\/+$/, '');
        this.reconnectDelayMs = reconnectDelayMs;
        this.maxReconnects = maxReconnects;
        this.onOpen = onOpen || (() => {});
        this.onMessage = onMessage || (() => {});
        this.onError = onError || (() => {});
        this.onClose = onClose || (() => {});

        this.ws = null;
        this.vehicleId = null;
        this.reconnectTimer = null;
        this.reconnectAttempts = 0;
        this.manualClose = false;
    }

    connect(vehicleId) {
        if (!vehicleId) return;
        this.vehicleId = vehicleId;
        this.manualClose = false;
        this._clearTimer();
        this._closeExisting();

        const base = this.wsBaseUrl.endsWith('/ws/vehiculos')
            ? this.wsBaseUrl
            : `${this.wsBaseUrl}/ws/vehiculos`;
        const url = `${base}/${vehicleId}`;

        try {
            this.ws = new WebSocket(url);
        } catch (err) {
            this.onError(err);
            return;
        }

        this.ws.onopen = (ev) => {
            this.reconnectAttempts = 0;
            this.onOpen(ev);
        };

        this.ws.onmessage = (ev) => {
            let parsed = null;
            try {
                parsed = JSON.parse(ev.data);
            } catch (_) {
                parsed = { raw: String(ev.data || '') };
            }
            this.onMessage(parsed, ev.data);
        };

        this.ws.onerror = (ev) => {
            this.onError(ev);
        };

        this.ws.onclose = (ev) => {
            this.onClose(ev);
            if (!this.manualClose && this.reconnectAttempts < this.maxReconnects) {
                this.reconnectAttempts += 1;
                this.reconnectTimer = setTimeout(() => {
                    this.connect(this.vehicleId);
                }, this.reconnectDelayMs);
            }
        };
    }

    disconnect() {
        this.manualClose = true;
        this._clearTimer();
        this._closeExisting();
    }

    _clearTimer() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    _closeExisting() {
        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            try {
                this.ws.onclose = null;
                this.ws.close();
            } catch (_) {}
        }
        this.ws = null;
    }
}