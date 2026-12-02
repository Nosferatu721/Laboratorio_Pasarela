import { Component, DestroyRef, type OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { type Subscription, fromEvent, interval, switchMap, timer } from 'rxjs';
import { Api } from '../../core/api';
import { codigoLegible, formatear, reloj } from '../../core/dinero';
import type { ErrorApi, Orden } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

/**
 * Cada cuánto el portal pregunta el estado de la orden a la Lambda. Es largo a
 * propósito, para no gastar invocaciones en AWS: el polling se pausa con la
 * pestaña oculta, consulta en el acto al volver (p. ej. desde la app DEUNA) y
 * «Ya pagué, verificar» consulta de inmediato.
 */
const POLLING_MS = 60_000;
/**
 * Se sigue preguntando un rato después de que el cobro vence: la Lambda lo marca
 * EXPIRADA 2 min después (si DEUNA no lo reporta pagado) y entonces se detiene.
 */
const POLLING_TRAS_VENCER_MS = 3 * 60_000;
const ESTADOS_FINALES: readonly Orden['estado'][] = ['APLICADA', 'FALLIDA', 'ANULADA', 'EXPIRADA'];

@Component({
  selector: 'app-pago',
  imports: [RouterLink],
  templateUrl: './pago.html',
})
export class Pago implements OnInit {
  /** :ref de la ruta (withComponentInputBinding). */
  readonly ref = input.required<string>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly sesion = inject(Sesion);

  protected readonly orden = signal<Orden | null>(null);
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly ahora = signal(Date.now());
  protected readonly verificando = signal(false);
  protected readonly mensajeVerificacion = signal<string | null>(null);
  protected readonly generando = signal(false);
  protected readonly errorGenerar = signal<string | null>(null);
  protected readonly copiado = signal(false);
  protected readonly movil = typeof matchMedia === 'function' && matchMedia('(max-width: 900px)').matches;

  protected readonly fmt = formatear;
  protected readonly codigoLegible = codigoLegible;

  private polling?: Subscription;

  /** El cobro ya no acepta pagos (expiró en la Lambda o se acabó el tiempo en pantalla). */
  protected readonly vencido = computed(() => {
    const o = this.orden();
    if (!o) return false;
    if (o.estado === 'EXPIRADA') return true;
    return o.estado === 'PENDIENTE' && !!o.expiraEn && this.ahora() >= new Date(o.expiraEn).getTime();
  });

  protected readonly segundosRestantes = computed(() => {
    const o = this.orden();
    const fin = o?.codigoExpiraEn ?? o?.expiraEn;
    return fin ? (new Date(fin).getTime() - this.ahora()) / 1000 : 0;
  });
  protected readonly tiempo = computed(() => reloj(this.segundosRestantes()));

  protected readonly lead = computed(() => {
    if (this.vencido()) return 'Este cobro venció. Genera uno nuevo para completar tu pago.';
    const conEnlace = !!this.orden()?.deeplink;
    const conCodigo = !!this.orden()?.numericCode;
    if (this.movil) {
      if (conEnlace && conCodigo) return 'Ve al enlace de pago DEUNA o ingresa el código de 6 dígitos en tu app.';
      if (conEnlace) return 'Abre el enlace de pago DEUNA o escanea el QR desde otro celular antes de que venza el cobro.';
      if (conCodigo) return 'Ingresa el código de 6 dígitos en tu app DEUNA o escanea el QR desde otro celular.';
      return 'Escanea el QR con tu app DEUNA antes de que venza el cobro.';
    }
    if (conEnlace && conCodigo) return 'Escanea el QR, ingresa el código de 6 dígitos en tu app DEUNA o continúa por el enlace de pago.';
    if (conEnlace) return 'Escanea el QR o abre el enlace de pago antes de que venza el cobro.';
    if (conCodigo) return 'Escanea el QR con tu app DEUNA o ingresa el código de 6 dígitos.';
    return 'Escanea el QR con tu app DEUNA antes de que venza el cobro.';
  });

  /** Instrucción del primer paso, según lo que trae el cobro (format "2" no trae código). */
  protected readonly instruccion = computed(() => {
    const o = this.orden();
    const codigo = o?.numericCode ? ' o ingresa el código de 6 dígitos en tu app' : '';
    if (o?.deeplink && this.movil) return `Toca «Ir al enlace de pago DEUNA»${codigo}.`;
    if (o?.deeplink) return `Abre la app DEUNA y escanea el QR, o usa el enlace desde tu celular${codigo}.`;
    return `Abre la app DEUNA y escanea el QR${codigo}.`;
  });

  ngOnInit(): void {
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.ahora.set(Date.now()));
    this.iniciarPolling();
    // Con la pestaña oculta no se consulta; al volver se consulta en el acto.
    if (typeof document !== 'undefined') {
      fromEvent(document, 'visibilitychange')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          if (document.hidden) {
            this.polling?.unsubscribe();
          } else if (this.debeConsultar()) {
            this.iniciarPolling();
          }
        });
    }
  }

  /** Falso cuando la orden quedó en un estado final o pasó la ventana tras vencer. */
  private debeConsultar(): boolean {
    const o = this.orden();
    if (!o) return true;
    if (ESTADOS_FINALES.includes(o.estado)) return false;
    return !(o.expiraEn && Date.now() > new Date(o.expiraEn).getTime() + POLLING_TRAS_VENCER_MS);
  }

  private iniciarPolling(): void {
    this.polling?.unsubscribe();
    this.polling = timer(0, POLLING_MS)
      .pipe(
        switchMap(() => this.api.verOrden(this.ref())),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (o) => this.recibir(o),
        error: (e: ErrorApi) => {
          this.errorCarga.set(
            e.codigo === 'ORDEN_NO_ENCONTRADA' || e.codigo === 'REFERENCIA_INVALIDA'
              ? 'No encontramos este cobro. Vuelve al inicio para generar uno nuevo.'
              : e.mensaje,
          );
        },
      });
  }

  private recibir(o: Orden): void {
    this.orden.set(o);
    this.errorCarga.set(null);
    if (o.estado === 'APLICADA') {
      this.polling?.unsubscribe();
      void this.router.navigate(['/listo', o.referencia], { replaceUrl: true });
      return;
    }
    if (!this.debeConsultar()) {
      this.polling?.unsubscribe();
    }
  }

  protected verificar(): void {
    this.verificando.set(true);
    this.mensajeVerificacion.set(null);
    this.api.verificarOrden(this.ref()).subscribe({
      next: (o) => {
        this.verificando.set(false);
        this.recibir(o);
        const r = o.verificacion.resultado;
        if (r === 'PENDIENTE' || r === 'ESPERA') {
          this.mensajeVerificacion.set('Todavía no vemos tu pago en DEUNA. Si ya pagaste, vuelve a verificar en unos segundos o espera: esta página se actualiza cada minuto.');
        } else if (r === 'ERROR_DEUNA') {
          this.mensajeVerificacion.set('No pudimos consultar a DEUNA en este momento. Intenta de nuevo en unos segundos.');
        }
      },
      error: (e: ErrorApi) => {
        this.verificando.set(false);
        this.mensajeVerificacion.set(e.mensaje);
      },
    });
  }

  protected generarNuevo(): void {
    const o = this.orden();
    const cedula = this.sesion.cedula();
    if (!o || !cedula) {
      void this.router.navigateByUrl('/');
      return;
    }
    this.generando.set(true);
    this.errorGenerar.set(null);
    this.api.crearOrden(cedula, o.monto).subscribe({
      next: (nueva) => {
        this.generando.set(false);
        this.mensajeVerificacion.set(null);
        this.orden.set(nueva);
        void this.router.navigate(['/pago', nueva.referencia], { replaceUrl: true });
        // Misma instancia del componente: se reinicia el polling con la nueva referencia.
        setTimeout(() => this.iniciarPolling());
      },
      error: (e: ErrorApi) => {
        this.generando.set(false);
        this.errorGenerar.set(
          e.codigo === 'DEUNA_NO_DISPONIBLE' ? 'No pudimos generar el cobro con DEUNA. Intenta de nuevo en unos minutos.' : e.mensaje,
        );
      },
    });
  }

  protected copiar(codigo: string): void {
    navigator.clipboard?.writeText(codigo).catch(() => undefined);
    this.copiado.set(true);
    setTimeout(() => this.copiado.set(false), 1800);
  }
}
