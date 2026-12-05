export class AIClient {
    constructor({ baseUrl, timeoutMs = 20000, getAuthHeaders }) {
        this.baseUrl = (baseUrl || '').replace(/\/+$/, '');
        this.timeoutMs = timeoutMs;
        this.getAuthHeaders = getAuthHeaders || (() => ({}));
    }

    _headersSinContentType() {
        const raw = this.getAuthHeaders() || {};
        const limpios = {
            'ngrok-skip-browser-warning': 'true'
        };
        Object.entries(raw).forEach(([k, v]) => {
            if (k.toLowerCase() !== 'content-type' && v !== undefined && v !== null) {
                limpios[k] = v;
            }
        });
        return limpios;
    }

    async interpretAudio({ audioBlob, mimeType, durationSeconds, provider, allowedCodes, vehicleId }) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        const ext = (mimeType || '').includes('mp4')
            ? 'm4a'
            : (mimeType || '').includes('ogg')
                ? 'ogg'
                : (mimeType || '').includes('wav')
                    ? 'wav'
                    : 'webm';

        const formData = new FormData();
        formData.append('audio', audioBlob, `comando.${ext}`);
        formData.append('provider', provider);
        formData.append('duration_seconds', String(durationSeconds ?? 0));
        formData.append('vehicle_id', String(vehicleId ?? ''));
        formData.append('allowed_codes', JSON.stringify(allowedCodes || []));

        const inicio = performance.now();

        try {
            const res = await fetch(`${this.baseUrl}/voice/interpret`, {
                method: 'POST',
                headers: this._headersSinContentType(),
                body: formData,
                signal: controller.signal
            });

            const latenciaMs = performance.now() - inicio;
            const data = await res.json().catch(() => null);

            if (!res.ok) {
                const detalle = data?.detail || data?.message || `Error HTTP ${res.status}`;
                const err = new Error(detalle);
                err.status = res.status;
                err.latencyMs = latenciaMs;
                throw err;
            }

            if (!data || typeof data !== 'object') {
                const err = new Error('Respuesta JSON inválida del servicio de IA.');
                err.latencyMs = latenciaMs;
                throw err;
            }

            return { proposal: data, latencyMs: latenciaMs };
        } catch (err) {
            const latenciaMs = err.latencyMs ?? (performance.now() - inicio);
            if (err.name === 'AbortError') {
                const timeoutErr = new Error('Tiempo de espera agotado al consultar el servicio de IA.');
                timeoutErr.status = 408;
                timeoutErr.latencyMs = latenciaMs;
                throw timeoutErr;
            }
            err.latencyMs = latenciaMs;
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    async interpretText({ text, provider, allowedCodes, vehicleId }) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        const inicio = performance.now();

        try {
            const headers = {
                ...this._headersSinContentType(),
                'Content-Type': 'application/json'
            };

            const res = await fetch(`${this.baseUrl}/voice/interpret-text`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    text: String(text || '').trim(),
                    provider,
                    vehicle_id: vehicleId,
                    allowed_codes: allowedCodes || []
                }),
                signal: controller.signal
            });

            const latenciaMs = performance.now() - inicio;
            const data = await res.json().catch(() => null);

            if (!res.ok) {
                const detalle = data?.detail || data?.message || `Error HTTP ${res.status}`;
                const err = new Error(detalle);
                err.status = res.status;
                err.latencyMs = latenciaMs;
                throw err;
            }

            if (!data || typeof data !== 'object') {
                const err = new Error('Respuesta JSON inválida del servicio de IA.');
                err.latencyMs = latenciaMs;
                throw err;
            }

            return { proposal: data, latencyMs: latenciaMs };
        } catch (err) {
            const latenciaMs = err.latencyMs ?? (performance.now() - inicio);
            if (err.name === 'AbortError') {
                const timeoutErr = new Error('Tiempo de espera agotado al interpretar el texto.');
                timeoutErr.status = 408;
                timeoutErr.latencyMs = latenciaMs;
                throw timeoutErr;
            }
            err.latencyMs = latenciaMs;
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }
}