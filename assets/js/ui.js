export class UIManager {
    constructor() {
        this.els = {
            badgeIA: document.getElementById('badge-ia'),
            badgeWSS: document.getElementById('badge-wss'),
            badgeAPI: document.getElementById('badge-api'),
            badgeRDS: document.getElementById('badge-rds'),
            estadoSistema: document.getElementById('estado-sistema-badge'),
            vehiculoBadge: document.getElementById('ia-vehiculo-badge'),
            btnModoLocal: document.getElementById('btn-modo-local'),
            btnArmar: document.getElementById('btn-armar-sistema'),
            btnGrabar: document.getElementById('btn-grabar'),
            btnFinalizar: document.getElementById('btn-finalizar'),
            btnCancelar: document.getElementById('btn-cancelar'),
            btnInterpretarTexto: document.getElementById('btn-interpretar-texto'),
            inputTexto: document.getElementById('input-texto-prueba'),
            cronometro: document.getElementById('cronometro-grabacion'),
            estadoGrabacion: document.getElementById('texto-estado-grabacion'),
            canvasOnda: document.getElementById('canvas-onda'),
            latenciaIA: document.getElementById('metric-latencia-ia'),
            estadoHTTP: document.getElementById('metric-estado-http'),
            eventoWSS: document.getElementById('metric-evento-wss'),
            transcripcion: document.getElementById('box-transcripcion'),
            codigoPropuesto: document.getElementById('box-codigo-propuesto'),
            duracionPropuesta: document.getElementById('box-duracion-propuesta'),
            jsonPropuesta: document.getElementById('box-json-propuesta'),
            alertaValidacion: document.getElementById('mensaje-validacion-ia'),
            btnConfirmar: document.getElementById('btn-confirmar-propuesta'),
            btnRechazar: document.getElementById('btn-rechazar-propuesta'),
            consola: document.getElementById('consola-eventos'),
            btnLimpiarConsola: document.getElementById('btn-limpiar-consola')
        };
    }

    setVehiculo(idVehiculo) {
        if (this.els.vehiculoBadge) {
            this.els.vehiculoBadge.textContent = `Vehículo ID: #${idVehiculo}`;
        }
    }

    setServiceBadge(tipo, estado, variante = 'secondary') {
        const map = {
            ia: { el: this.els.badgeIA, icon: 'IA', label: 'IA' },
            wss: { el: this.els.badgeWSS, icon: 'WSS', label: 'WSS' },
            api: { el: this.els.badgeAPI, icon: 'API', label: 'API' },
            rds: { el: this.els.badgeRDS, icon: 'RDS', label: 'RDS' }
        };
        const cfg = map[tipo];
        if (!cfg || !cfg.el) return;
        cfg.el.className = `badge bg-${variante} p-2 shadow-sm`;
        cfg.el.textContent = `${cfg.label}: ${estado}`;
    }

    setEstadoSistema(estado) {
        if (!this.els.estadoSistema) return;
        const estilos = {
            DESARMADO: 'bg-secondary text-light',
            ARMADO: 'bg-success text-light',
            GRABANDO: 'bg-warning text-dark',
            INTERPRETANDO: 'bg-info text-dark',
            PROPUESTA: 'bg-primary text-light',
            CONFIRMADO: 'bg-success text-light',
            ERROR: 'bg-danger text-light'
        };
        this.els.estadoSistema.className = `badge px-3 py-2 font-monospace ${estilos[estado] || 'bg-secondary text-light'}`;
        this.els.estadoSistema.textContent = estado;
    }

    setModoLocal(activo) {
        if (!this.els.btnModoLocal) return;
        this.els.btnModoLocal.textContent = activo ? 'Modo Local: ON' : 'Modo Local: OFF';
        this.els.btnModoLocal.className = activo
            ? 'btn btn-sm btn-info text-dark fw-bold'
            : 'btn btn-sm btn-outline-info fw-bold';
    }

    setArmado(armado, modoLocal) {
        if (!this.els.btnArmar) return;
        if (modoLocal) {
            this.els.btnArmar.textContent = 'Bloqueado en Modo Local';
            this.els.btnArmar.className = 'btn btn-sm btn-outline-secondary fw-bold';
            this.els.btnArmar.disabled = true;
            return;
        }
        this.els.btnArmar.disabled = false;
        if (armado) {
            this.els.btnArmar.textContent = 'ARMADO (Desarmar)';
            this.els.btnArmar.className = 'btn btn-sm btn-success fw-bold';
        } else {
            this.els.btnArmar.textContent = 'Habilitar Envío (ARMAR)';
            this.els.btnArmar.className = 'btn btn-sm btn-outline-success fw-bold';
        }
    }

    setEstadoGrabacion({ grabando, texto, segundos = 0, maxSegundos = 8 }) {
        if (this.els.btnGrabar) this.els.btnGrabar.disabled = Boolean(grabando);
        if (this.els.btnFinalizar) this.els.btnFinalizar.disabled = !grabando;
        if (this.els.btnCancelar) this.els.btnCancelar.disabled = !grabando;
        if (this.els.estadoGrabacion && typeof texto === 'string') {
            this.els.estadoGrabacion.textContent = texto;
        }
        if (this.els.cronometro) {
            this.els.cronometro.textContent = `${Number(segundos).toFixed(1)}s / ${Number(maxSegundos).toFixed(1)}s`;
        }
    }

    setMetricas({ latenciaMs, httpTexto, wssTexto }) {
        if (typeof latenciaMs === 'number' && this.els.latenciaIA) {
            this.els.latenciaIA.textContent = `${Math.round(latenciaMs)} ms`;
        } else if (latenciaMs === null && this.els.latenciaIA) {
            this.els.latenciaIA.textContent = '-- ms';
        }
        if (typeof httpTexto === 'string' && this.els.estadoHTTP) {
            this.els.estadoHTTP.textContent = httpTexto;
        }
        if (typeof wssTexto === 'string' && this.els.eventoWSS) {
            this.els.eventoWSS.textContent = wssTexto;
        }
    }

    mostrarPropuesta(propuesta, puedeConfirmar) {
        if (this.els.transcripcion) {
            this.els.transcripcion.textContent = propuesta?.transcripcion || '--';
        }
        if (this.els.codigoPropuesto) {
            this.els.codigoPropuesto.textContent = propuesta?.codigo || 'NINGUNO';
        }
        if (this.els.duracionPropuesta) {
            this.els.duracionPropuesta.textContent = propuesta?.duracion_ms ? `${propuesta.duracion_ms} ms` : '--';
        }
        if (this.els.jsonPropuesta) {
            this.els.jsonPropuesta.textContent = JSON.stringify(propuesta || {
                valido: false,
                transcripcion: '',
                codigo: null,
                duracion_ms: 0
            }, null, 2);
        }

        const esValida = Boolean(propuesta && propuesta.valido && propuesta.codigo);
        if (this.els.btnConfirmar) {
            this.els.btnConfirmar.disabled = !(esValida && puedeConfirmar);
        }
        if (this.els.btnRechazar) {
            this.els.btnRechazar.disabled = !propuesta;
        }
    }

    limpiarPropuesta() {
        this.mostrarPropuesta(null, false);
    }

    setMensajeValidacion(mensaje, tipo = 'secondary') {
        if (!this.els.alertaValidacion) return;
        this.els.alertaValidacion.className = `alert alert-${tipo} py-2 px-3 small mb-3`;
        this.els.alertaValidacion.textContent = mensaje;
    }

    dibujarOnda(frecuencias, activa = true) {
        const canvas = this.els.canvasOnda;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const width = canvas.width;
        const height = canvas.height;
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = '#05070a';
        ctx.fillRect(0, 0, width, height);

        if (!activa || !frecuencias || frecuencias.length === 0) {
            ctx.strokeStyle = '#343a40';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, height / 2);
            ctx.lineTo(width, height / 2);
            ctx.stroke();
            return;
        }

        const barWidth = Math.max(2, (width / frecuencias.length) * 1.6);
        let x = 0;
        for (let i = 0; i < frecuencias.length; i++) {
            const norm = frecuencias[i] / 255;
            const barHeight = Math.max(4, norm * (height - 10));
            ctx.fillStyle = norm > 0.65 ? '#ffc107' : '#0dcaf0';
            ctx.fillRect(x, (height - barHeight) / 2, barWidth, barHeight);
            x += barWidth + 2;
            if (x > width) break;
        }
    }

    log(mensaje, nivel = 'info') {
        if (!this.els.consola) return;
        const ahora = new Date().toLocaleTimeString('es-MX', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const colores = {
            info: 'text-light',
            ok: 'text-success',
            warn: 'text-warning',
            err: 'text-danger',
            wss: 'text-info'
        };
        const linea = document.createElement('div');
        linea.className = `console-line ${colores[nivel] || 'text-light'}`;
        linea.textContent = `[${ahora}] ${mensaje}`;
        this.els.consola.appendChild(linea);
        this.els.consola.scrollTop = this.els.consola.scrollHeight;
    }

    limpiarConsola() {
        if (this.els.consola) {
            this.els.consola.textContent = '';
        }
    }
}