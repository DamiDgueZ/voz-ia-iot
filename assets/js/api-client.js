export class ApiClient {
    constructor({ baseUrl, timeoutMs = 12000, getAuthHeaders }) {
        this.baseUrl = (baseUrl || '').replace(/\/+$/, '');
        this.timeoutMs = timeoutMs;
        this.getAuthHeaders = getAuthHeaders || (() => ({ 'Content-Type': 'application/json' }));
    }

    async _fetchJson(path, { method = 'GET', body = null, extraHeaders = {} } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        const inicio = performance.now();

        try {
            const headers = {
                ...this.getAuthHeaders(),
                'ngrok-skip-browser-warning': 'true',
                ...extraHeaders
            };
            if (method.toUpperCase() === 'GET') {
                delete headers['Content-Type'];
            }

            const res = await fetch(`${this.baseUrl}${path}`, {
                method: method.toUpperCase(),
                headers,
                body: body ? JSON.stringify(body) : null,
                signal: controller.signal
            });

            const latencyMs = performance.now() - inicio;
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                const err = new Error(data?.detail || `HTTP ${res.status}`);
                err.status = res.status;
                err.latencyMs = latencyMs;
                throw err;
            }

            return { data, status: res.status, latencyMs };
        } catch (err) {
            err.latencyMs = err.latencyMs ?? (performance.now() - inicio);
            if (err.name === 'AbortError') {
                err.message = 'Timeout al comunicarse con la API REST.';
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    async getComandos(vehicleId) {
        return this._fetchJson(`/vehiculos/${vehicleId}/comandos`, { method: 'GET' });
    }

    async getEstado(vehicleId) {
        return this._fetchJson(`/vehiculos/${vehicleId}/estado`, { method: 'GET' });
    }

    async getHistorial(vehicleId) {
        return this._fetchJson(`/vehiculos/${vehicleId}/historial`, { method: 'GET' });
    }

    async enviarComando(vehicleId, { idComando, origen = 'Voz IA REST' }) {
        const idNum = parseInt(idComando, 10);
        if (Number.isNaN(idNum)) {
            throw new Error('id_comando inválido para envío REST.');
        }
        return this._fetchJson(`/vehiculos/${vehicleId}/mover`, {
            method: 'POST',
            body: {
                id_comando: idNum,
                origen
            }
        });
    }
}