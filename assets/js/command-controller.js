export class CommandController {
    constructor({
        catalogo = {},
        durationMinMs = 500,
        durationMaxMs = 1000,
        onStateChange,
        onProposalChange,
        onExecuteCommand,
        onStopDirect,
        onLog
    } = {}) {
        this.catalogo = catalogo;
        this.durationMinMs = durationMinMs;
        this.durationMaxMs = durationMaxMs;
        this.onStateChange = onStateChange || (() => {});
        this.onProposalChange = onProposalChange || (() => {});
        this.onExecuteCommand = onExecuteCommand || (async () => {});
        this.onStopDirect = onStopDirect || (async () => {});
        this.onLog = onLog || (() => {});

        this.state = 'DESARMADO'; // DESARMADO | ARMADO | GRABANDO | INTERPRETANDO | PROPUESTA | CONFIRMADO | ERROR
        this.localMode = true;
        this.armed = false;
        this.pendingProposal = null;
        this.activeMovement = null;
        this.sending = false;
        this.stopSequence = 0;
    }

    setCatalogo(nuevoCatalogo) {
        if (nuevoCatalogo && typeof nuevoCatalogo === 'object' && Object.keys(nuevoCatalogo).length > 0) {
            this.catalogo = nuevoCatalogo;
        }
    }

    getAllowedCodes() {
        return Object.keys(this.catalogo || {});
    }

    resolveCommandId(codigo) {
        const key = String(codigo || '').trim().toUpperCase();
        const entry = this.catalogo?.[key];
        if (!entry) return null;
        const idNum = parseInt(entry.id_comando, 10);
        return Number.isNaN(idNum) ? null : idNum;
    }

    _transition(nuevoEstado) {
        this.state = nuevoEstado;
        this.onStateChange(this.state);
    }

    setLocalMode(activo) {
        this.localMode = Boolean(activo);
        if (this.localMode) {
            this.armed = false;
            this.clearProposal('Modo local activo: el envío remoto está deshabilitado.');
            this._transition('DESARMADO');
            this.onLog('Modo local activado; sistema desarmado por seguridad.', 'warn');
        } else {
            this.clearProposal('Modo local desactivado. Usa "Habilitar Envío (ARMAR)" para operar.');
            this._transition('DESARMADO');
            this.onLog('Modo local desactivado (permanece DESARMADO hasta armar).', 'info');
        }
    }

    toggleArm() {
        if (this.localMode) {
            this.onLog('No se puede armar mientras el Modo Local está activo.', 'warn');
            return false;
        }
        if (this.armed) {
            this.disarm('Desarmado manualmente por el usuario.');
            return false;
        }
        this.armed = true;
        this._transition(this.pendingProposal ? this.state : 'ARMADO');
        this.onLog('Sistema ARMADO para confirmar propuestas de comando.', 'ok');
        return true;
    }

    disarm(motivo = 'Sistema desarmado.', { sendStop = false, triggerErrorState = false } = {}) {
        const wasArmed = this.armed;
        this.armed = false;
        this.sending = false;
        this.pendingProposal = null;
        this.onProposalChange(null);

        if (triggerErrorState) {
            this._transition('ERROR');
        } else {
            this._transition('DESARMADO');
        }

        this.onLog(motivo, triggerErrorState ? 'err' : 'warn');

        if (sendStop && !this.localMode && wasArmed) {
            this.triggerStop(motivo).catch(() => {});
        }
    }

    clearProposal(mensaje = 'Propuesta cancelada.') {
        this.pendingProposal = null;
        this.onProposalChange(null);
        if (!this.sending && this.state === 'PROPUESTA') {
            this._transition(this.armed ? 'ARMADO' : 'DESARMADO');
        }
        if (mensaje) {
            this.onLog(mensaje, 'info');
        }
    }

    onRecordingStarted() {
        this.pendingProposal = null;
        this.onProposalChange(null);
        this._transition('GRABANDO');
        this.onLog('Grabación de voz iniciada (límite 8s / 2MB).', 'info');
    }

    onInterpretationStarted(origen = 'audio') {
        this._transition('INTERPRETANDO');
        this.onLog(`Consultando servicio auxiliar de IA (${origen})...`, 'info');
    }

    validateProposal(raw) {
        if (!raw || typeof raw !== 'object') {
            return { ok: false, reason: 'La propuesta de IA no es un objeto JSON válido.' };
        }
        if (typeof raw.valido !== 'boolean') {
            return { ok: false, reason: 'El campo "valido" debe ser booleano.' };
        }

        const transcripcion = typeof raw.transcripcion === 'string' ? raw.transcripcion.trim() : '';
        const codigoRaw = raw.codigo === null || raw.codigo === undefined
            ? null
            : String(raw.codigo).trim().toUpperCase();
        const duracion = Number(raw.duracion_ms);

        if (!raw.valido) {
            return {
                ok: false,
                reason: 'Instrucción rechazada por la IA (ambigua, negada, múltiple, silencio o fuera de catálogo).',
                normalized: {
                    valido: false,
                    transcripcion,
                    codigo: null,
                    duracion_ms: Number.isFinite(duracion) ? duracion : 0
                }
            };
        }

        if (!codigoRaw || !this.catalogo || !Object.prototype.hasOwnProperty.call(this.catalogo, codigoRaw)) {
            return {
                ok: false,
                reason: `Código "${codigoRaw || 'null'}" no pertenece al catálogo autorizado.`,
                normalized: {
                    valido: false,
                    transcripcion,
                    codigo: null,
                    duracion_ms: 0
                }
            };
        }

        if (!Number.isInteger(duracion) || duracion < this.durationMinMs || duracion > this.durationMaxMs) {
            return {
                ok: false,
                reason: `Duración ${raw.duracion_ms} ms fuera del rango permitido (${this.durationMinMs}-${this.durationMaxMs} ms).`,
                normalized: {
                    valido: false,
                    transcripcion,
                    codigo: null,
                    duracion_ms: 0
                }
            };
        }

        const idComando = this.resolveCommandId(codigoRaw);
        if (!idComando) {
            return {
                ok: false,
                reason: `No se encontró id_comando válido para "${codigoRaw}".`,
                normalized: {
                    valido: false,
                    transcripcion,
                    codigo: null,
                    duracion_ms: 0
                }
            };
        }

        return {
            ok: true,
            proposal: {
                valido: true,
                transcripcion,
                codigo: codigoRaw,
                id_comando: idComando,
                duracion_ms: duracion
            }
        };
    }

    receiveProposal(rawProposal) {
        const res = this.validateProposal(rawProposal);
        if (!res.ok) {
            this.pendingProposal = null;
            this.onProposalChange(res.normalized || null);
            this._transition(this.armed ? 'ARMADO' : 'DESARMADO');
            this.onLog(`Propuesta rechazada: ${res.reason}`, 'warn');
            return { accepted: false, reason: res.reason };
        }

        this.pendingProposal = res.proposal;
        this.onProposalChange(this.pendingProposal);
        this._transition('PROPUESTA');
        this.onLog(
            `Propuesta lista: "${res.proposal.transcripcion || 'sin texto'}" -> ${res.proposal.codigo} (ID ${res.proposal.id_comando}, ${res.proposal.duracion_ms} ms). Requiere confirmación.`,
            'ok'
        );
        return { accepted: true, proposal: this.pendingProposal };
    }

    async confirmPendingProposal() {
        if (!this.pendingProposal) {
            this.onLog('No hay ninguna propuesta vigente para confirmar.', 'warn');
            return false;
        }
        if (this.localMode) {
            this.onLog('Modo Local activo: propuesta simulada localmente, no enviada a AWS.', 'warn');
            this.pendingProposal = null;
            this.onProposalChange(null);
            this._transition(this.armed ? 'ARMADO' : 'DESARMADO');
            return false;
        }
        if (!this.armed) {
            this.onLog('Sistema DESARMADO: arma el sistema antes de confirmar el comando.', 'warn');
            return false;
        }
        if (this.sending) {
            this.onLog('Ya existe un envío en curso; espera a que finalice.', 'warn');
            return false;
        }

        const proposalToSend = { ...this.pendingProposal };
        this.pendingProposal = null;
        this.onProposalChange(null);
        this.sending = true;
        const seqAlEnviar = this.stopSequence;

        try {
            const result = await this.onExecuteCommand(proposalToSend);
            if (seqAlEnviar !== this.stopSequence) {
                this.onLog(`Respuesta tardía ignorada tras DETENER para ${proposalToSend.codigo}.`, 'warn');
                return false;
            }
            this.activeMovement = proposalToSend.codigo === 'DETENER' ? null : proposalToSend.codigo;
            this._transition('CONFIRMADO');
            this.onLog(`Comando confirmado y enviado: ${proposalToSend.codigo} (ID ${proposalToSend.id_comando}).`, 'ok');
            return result;
        } catch (err) {
            if (seqAlEnviar !== this.stopSequence) {
                return false;
            }
            this.disarm(`Error al enviar comando ${proposalToSend.codigo}: ${err?.message || 'fallo REST'}. Sistema desarmado.`, {
                triggerErrorState: true
            });
            throw err;
        } finally {
            this.sending = false;
        }
    }

    async triggerStop(motivo = 'Paro directo DETENER ejecutado sin IA.') {
        this.stopSequence += 1;
        this.pendingProposal = null;
        this.onProposalChange(null);
        this.activeMovement = null;
        this.sending = false;
        this.armed = false;
        this._transition('DESARMADO');

        const idDetener = this.resolveCommandId('DETENER') || 13;
        this.onLog(`${motivo} (ID ${idDetener})`, 'warn');

        if (this.localMode) {
            this.onLog('DETENER ejecutado en Modo Local (sin envío remoto).', 'info');
            return { local: true, idComando: idDetener };
        }

        return await this.onExecuteCommand({
            codigo: 'DETENER',
            id_comando: idDetener,
            duracion_ms: 500,
            directStop: true
        });
    }
}