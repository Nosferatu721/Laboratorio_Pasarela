import { Component, DestroyRef, type OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { type Subscription, interval, switchMap, timer } from 'rxjs';
import { Api } from '../../core/api';
import { codigoLegible, formatear, reloj } from '../../core/dinero';
import type { ErrorApi, Orden } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

/** Cada cuánto el portal pregunta el estado de la orden a la Lambda. */
const POLLING_MS = 3000;
/**
 * Se sigue preguntando un rato después de que el código vence: en el sandbox el
 * webhook de DEUNA llegó entre 40 s y 9 min después del pago.
 */
const POLLING_TRAS_VENCER_MS = 10 * 60_000;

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
    const conEnlace = !!this.orden()?.deeplink;
    if (this.movil) {
      return conEnlace
        ? 'Ve al enlace de pago DEUNA o ingresa el código de 6 dígitos en tu app.'
        : 'Ingresa el código de 6 dígitos en tu app DEUNA o escanea el QR desde otro celular.';
    }
    return conEnlace
      ? 'Escanea el QR, ingresa el código de 6 dígitos en tu app DEUNA o continúa por el enlace de pago.'
      : 'Escanea el QR con tu app DEUNA o ingresa el código de 6 dígitos.';
  });

  ngOnInit(): void {
    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.ahora.set(Date.now()));
    this.iniciarPolling();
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
    const tardeDeMas = o.expiraEn && Date.now() > new Date(o.expiraEn).getTime() + POLLING_TRAS_VENCER_MS;
    if (o.estado === 'FALLIDA' || o.estado === 'ANULADA' || o.estado === 'EXPIRADA' || tardeDeMas) {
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
          this.mensajeVerificacion.set('Todavía no vemos tu pago en DEUNA. Si ya pagaste, espera unos segundos: esta página se actualiza sola.');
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
    const serial = this.sesion.serial();
    if (!o || !cedula || !serial) {
      void this.router.navigateByUrl('/');
      return;
    }
    this.generando.set(true);
    this.errorGenerar.set(null);
    this.api.crearOrden(cedula, serial, o.monto).subscribe({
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
