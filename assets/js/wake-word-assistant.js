export class WakeWordAssistant {
    constructor({
        defaultWakeWord = 'OYE EXCAVADORA',
        lang = 'es-MX',
        onHeard,
        onCommandPhrase,
        onStatusChange,
        onLog
    } = {}) {
        this.wakeWord = String(defaultWakeWord || 'OYE EXCAVADORA').trim();
        this.lang = lang;
        this.onHeard = onHeard || (() => {});
        this.onCommandPhrase = onCommandPhrase || (() => {});
        this.onStatusChange = onStatusChange || (() => {});
        this.onLog = onLog || (() => {});

        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
        this.SpeechRec = SpeechRec;
        this.recognition = null;
        this.listening = false;
        this.manualStop = false;
        this._processing = false;
    }

    isSupported() {
        return Boolean(this.SpeechRec);
    }

    setWakeWord(word) {
        const clean = String(word || '').trim();
        if (clean) {
            this.wakeWord = clean;
        }
    }

    _normalize(str) {
        return String(str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[.,!?¿¡;:]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    extractCommand(transcript) {
        const raw = String(transcript || '').trim();
        const normFull = this._normalize(raw);
        const normWake = this._normalize(this.wakeWord);

        if (!normFull || !normWake) return null;

        const idx = normFull.indexOf(normWake);
        if (idx === -1) return null;

        const afterNorm = normFull.slice(idx + normWake.length).trim();
        if (!afterNorm) return '';

        const lowerRaw = raw.toLowerCase();
        const wakeWords = normWake.split(' ');
        let pos = 0;
        for (const w of wakeWords) {
            const found = lowerRaw.indexOf(w, pos);
            if (found === -1) return afterNorm;
            pos = found + w.length;
        }
        return raw.slice(pos).replace(/^[\s,.:;-]+/, '').trim();
    }

    start() {
        if (!this.isSupported()) {
            this.onStatusChange('No soportado en este navegador', 'danger');
            this.onLog('Asistente por palabra activadora no soportado en este navegador (usa Chrome/Edge).', 'warn');
            return false;
        }
        if (this.listening) return true;

        this.manualStop = false;
        this.listening = true;
        this._createAndStart();
        return true;
    }

    _createAndStart() {
        if (!this.listening || this.manualStop) return;

        try {
            const rec = new this.SpeechRec();
            rec.lang = this.lang;
            rec.continuous = true;
            rec.interimResults = false;
            rec.maxAlternatives = 1;

            rec.onstart = () => {
                this.onStatusChange(`Escuchando "${this.wakeWord}"...`, 'success');
            };

            rec.onresult = async (event) => {
                if (this._processing) return;
                const lastIdx = event.results.length - 1;
                const result = event.results[lastIdx];
                if (!result || !result.isFinal) return;

                const transcript = String(result[0]?.transcript || '').trim();
                if (!transcript) return;

                this.onHeard(transcript);
                const commandText = this.extractCommand(transcript);

                if (commandText === null) {
                    return;
                }

                if (!commandText) {
                    this.onLog(`Palabra activadora "${this.wakeWord}" detectada sin instrucción posterior.`, 'info');
                    return;
                }

                this._processing = true;
                try {
                    await this.onCommandPhrase(commandText, transcript);
                } finally {
                    this._processing = false;
                }
            };

            rec.onerror = (event) => {
                const errCode = event?.error || 'error';
                if (errCode === 'no-speech' || errCode === 'aborted') return;

                if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
                    this.manualStop = true;
                    this.listening = false;
                    this.onStatusChange('Permiso de micrófono denegado', 'danger');
                    this.onLog('Permiso de micrófono denegado para el asistente con palabra activadora.', 'err');
                    return;
                }

                this.onLog(`Aviso del asistente de voz (${errCode}).`, 'warn');
            };

            rec.onend = () => {
                this.recognition = null;
                if (this.listening && !this.manualStop) {
                    setTimeout(() => {
                        if (this.listening && !this.manualStop) {
                            this._createAndStart();
                        }
                    }, 250);
                } else {
                    this.listening = false;
                    this.onStatusChange('Inactivo', 'secondary');
                }
            };

            this.recognition = rec;
            rec.start();
        } catch (err) {
            this.listening = false;
            this.onStatusChange('Error al iniciar', 'danger');
            this.onLog(`No se pudo iniciar la escucha continua: ${err?.message || 'error'}`, 'err');
        }
    }

    stop(motivo = '') {
        this.manualStop = true;
        this.listening = false;
        if (this.recognition) {
            try {
                this.recognition.stop();
            } catch (_) {}
            this.recognition = null;
        }
        this.onStatusChange('Inactivo', 'secondary');
        if (motivo) {
            this.onLog(motivo, 'info');
        }
    }
}