export class AudioManager {
    constructor({ maxSeconds = 8, maxBytes = 2 * 1024 * 1024, allowedMimeTypes = [], onTick, onWave, onError } = {}) {
        this.maxSeconds = maxSeconds;
        this.maxBytes = maxBytes;
        this.allowedMimeTypes = allowedMimeTypes;
        this.onTick = onTick || (() => {});
        this.onWave = onWave || (() => {});
        this.onError = onError || (() => {});

        this.mediaStream = null;
        this.mediaRecorder = null;
        this.audioContext = null;
        this.analyser = null;
        this.chunks = [];
        this.timerInterval = null;
        this.waveFrame = null;
        this.startTime = 0;
        this.mimeType = '';
        this.state = 'idle'; // 'idle' | 'recording' | 'stopping'
        this._resolveStop = null;
    }

    isSupported() {
        return Boolean(
            window.isSecureContext &&
            navigator.mediaDevices &&
            typeof navigator.mediaDevices.getUserMedia === 'function' &&
            typeof window.MediaRecorder === 'function'
        );
    }

    pickMimeType() {
        if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
            return '';
        }
        for (const mime of this.allowedMimeTypes) {
            if (MediaRecorder.isTypeSupported(mime)) {
                return mime;
            }
        }
        return '';
    }

    async startRecording() {
        if (this.state !== 'idle') return;
        if (!window.isSecureContext) {
            this.onError('El micrófono requiere un contexto seguro HTTPS o localhost.');
            return;
        }
        if (!this.isSupported()) {
            this.onError('Este navegador no soporta captura de audio con getUserMedia / MediaRecorder.');
            return;
        }

        try {
            this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
                this.onError('Permiso de micrófono denegado. Usa la entrada de texto de prueba.');
            } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
                this.onError('No se detectó ningún micrófono disponible. Usa la entrada de texto de prueba.');
            } else {
                this.onError(`No se pudo acceder al micrófono: ${err?.message || 'error desconocido'}`);
            }
            return;
        }

        this.mimeType = this.pickMimeType();
        this.chunks = [];

        try {
            this.mediaRecorder = this.mimeType
                ? new MediaRecorder(this.mediaStream, { mimeType: this.mimeType })
                : new MediaRecorder(this.mediaStream);
        } catch (err) {
            this.releaseStream();
            this.onError(`No se pudo inicializar MediaRecorder: ${err?.message || 'formato incompatible'}`);
            return;
        }

        this._setupWaveform();
        this.startTime = performance.now();
        this.state = 'recording';

        this.mediaRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
                this.chunks.push(ev.data);
            }
        };

        this.mediaRecorder.onerror = () => {
            this.cancelRecording('Error durante la grabación de audio.');
        };

        this.mediaRecorder.onstop = () => {
            const elapsedSec = Math.min(this.maxSeconds, (performance.now() - this.startTime) / 1000);
            const resolver = this._resolveStop;
            this._resolveStop = null;
            this.cleanupTimersAndAudio();

            if (this.state === 'cancelled') {
                this.state = 'idle';
                if (resolver) resolver(null);
                return;
            }

            this.state = 'idle';
            const tipoFinal = this.mediaRecorder?.mimeType || this.mimeType || 'audio/webm';
            const blob = new Blob(this.chunks, { type: tipoFinal });
            this.chunks = [];

            if (blob.size === 0) {
                this.onError('No se capturó audio útil (grabación vacía).');
                if (resolver) resolver(null);
                return;
            }

            if (blob.size > this.maxBytes) {
                this.onError(`El audio (${(blob.size / (1024 * 1024)).toFixed(2)} MB) supera el límite de 2 MB.`);
                if (resolver) resolver(null);
                return;
            }

            if (resolver) {
                resolver({
                    blob,
                    mimeType: tipoFinal,
                    durationSeconds: Number(elapsedSec.toFixed(2)),
                    sizeBytes: blob.size
                });
            }
        };

        this.mediaRecorder.start(250);
        this.onTick(0, this.maxSeconds);

        this.timerInterval = setInterval(() => {
            if (this.state !== 'recording') return;
            const elapsed = (performance.now() - this.startTime) / 1000;
            this.onTick(Math.min(elapsed, this.maxSeconds), this.maxSeconds);

            if (elapsed >= this.maxSeconds) {
                this.stopRecording();
            }
        }, 100);
    }

    stopRecording() {
        if (this.state !== 'recording' || !this.mediaRecorder) {
            return Promise.resolve(null);
        }
        this.state = 'stopping';
        return new Promise((resolve) => {
            this._resolveStop = resolve;
            try {
                if (this.mediaRecorder.state !== 'inactive') {
                    this.mediaRecorder.stop();
                } else {
                    resolve(null);
                }
            } catch (err) {
                this.cleanupTimersAndAudio();
                this.state = 'idle';
                this.onError(`Error al detener la grabación: ${err?.message || 'error'}`);
                resolve(null);
            }
        });
    }

    cancelRecording(motivo = 'Grabación cancelada por el usuario.') {
        if (this.state === 'idle') return;
        const anterior = this.state;
        this.state = 'cancelled';
        this.chunks = [];

        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive' && anterior === 'recording') {
            try {
                this.mediaRecorder.stop();
            } catch (_) {
                this.cleanupTimersAndAudio();
                this.state = 'idle';
            }
        } else {
            this.cleanupTimersAndAudio();
            this.state = 'idle';
        }

        if (motivo) {
            this.onError(motivo);
        }
    }

    _setupWaveform() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx || !this.mediaStream) return;

        try {
            this.audioContext = new AudioCtx();
            const source = this.audioContext.createMediaStreamSource(this.mediaStream);
            this.analyser = this.audioContext.createAnalyser();
            this.analyser.fftSize = 128;
            source.connect(this.analyser);

            const buffer = new Uint8Array(this.analyser.frequencyBinCount);
            const renderLoop = () => {
                if (this.state !== 'recording' || !this.analyser) return;
                this.analyser.getByteFrequencyData(buffer);
                this.onWave(buffer, true);
                this.waveFrame = requestAnimationFrame(renderLoop);
            };
            this.waveFrame = requestAnimationFrame(renderLoop);
        } catch (_) {
            // Si el navegador bloquea AudioContext, la captura sigue funcionando
        }
    }

    releaseStream() {
        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach((track) => {
                try {
                    track.stop();
                } catch (_) {}
            });
            this.mediaStream = null;
        }
    }

    cleanupTimersAndAudio() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
        if (this.waveFrame) {
            cancelAnimationFrame(this.waveFrame);
            this.waveFrame = null;
        }
        if (this.audioContext) {
            try {
                this.audioContext.close();
            } catch (_) {}
            this.audioContext = null;
            this.analyser = null;
        }
        this.releaseStream();
        this.onWave(null, false);
    }
}