import { Component, type OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { fechaCorta, fechaLarga, formatear } from '../../core/dinero';
import type { Consulta, ErrorApi, Orden } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

type Candado =
  | { tipo: 'liberado' }
  | { tipo: 'habilitado'; hasta: string }
  | { tipo: 'vencido'; monto: number | null };

@Component({
  selector: 'app-listo',
  imports: [RouterLink],
  templateUrl: './listo.html',
})
export class Listo implements OnInit {
  readonly ref = input.required<string>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly sesion = inject(Sesion);

  protected readonly orden = signal<Orden | null>(null);
  /** Consulta después del pago (saldo actualizado). null si el crédito quedó pagado o no hay sesión. */
  protected readonly despues = signal<Consulta | null>(null);
  protected readonly errorCarga = signal<string | null>(null);

  protected readonly fmt = formatear;
  protected readonly fechaLarga = fechaLarga;
  /** Equipo y serial vienen de la consulta previa al pago (antes de recargar la sesión). */
  protected readonly antes = this.sesion.consulta();
  protected readonly etiquetaSerial = this.sesion.etiquetaSerial();
  protected readonly equipo = this.antes ? this.sesion.sustantivoEquipo() : 'equipo';
  protected readonly o_a = this.antes ? this.sesion.terminacion() : 'o';

  protected readonly candado = computed<Candado | null>(() => {
    const o = this.orden();
    if (!o?.candado) return null;
    if (o.creditoPagado || o.candado.accion === 'INACTIVAR') return { tipo: 'liberado' };
    const hasta = o.candado.expiraEn;
    if (hasta && new Date(hasta).getTime() > Date.now()) return { tipo: 'habilitado', hasta: fechaCorta(hasta) };
    return { tipo: 'vencido', monto: this.despues()?.resumen.vencido ?? null };
  });

  protected readonly saldoPendiente = computed(() => {
    const o = this.orden();
    if (o?.creditoPagado) return 0;
    return this.despues()?.resumen.saldoTotal ?? null;
  });

  ngOnInit(): void {
    this.api.verOrden(this.ref()).subscribe({
      next: (o) => {
        if (o.estado !== 'APLICADA') {
          void this.router.navigate(['/pago', o.referencia], { replaceUrl: true });
          return;
        }
        this.orden.set(o);
        this.reconsultar(o);
      },
      error: (e: ErrorApi) => this.errorCarga.set(e.mensaje),
    });
  }

  /** Vuelve a consultar el crédito para mostrar el saldo y lo vencido después del pago. */
  private reconsultar(o: Orden): void {
    const cedula = this.sesion.cedula();
    const serial = this.sesion.serial();
    if (!cedula || !serial || o.creditoPagado) return;
    this.api.consultar(cedula, serial).subscribe({
      next: (c) => {
        this.despues.set(c);
        this.sesion.guardar(cedula, serial, c);
      },
      error: () => undefined, // sin saldo actualizado; el comprobante se muestra igual
    });
  }

  protected otroPago(): void {
    this.sesion.montoElegido.set(null);
    void this.router.navigateByUrl('/monto');
  }

  protected inicio(): void {
    this.sesion.limpiar();
    void this.router.navigateByUrl('/');
  }
}
