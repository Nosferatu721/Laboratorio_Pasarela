import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { fechaCorta, formatear, leerMonto, reloj } from '../../core/dinero';
import type { ErrorApi } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

const MINIMO_GENERAL = 200; // $2,00

@Component({
  selector: 'app-monto',
  imports: [RouterLink],
  templateUrl: './monto.html',
})
export class Monto {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly sesion = inject(Sesion);

  protected readonly c = this.sesion.consulta()!; // la ruta exige consulta (guard)
  protected readonly fmt = formatear;
  protected readonly fechaCorta = fechaCorta;

  protected readonly texto = signal(this.sesion.montoElegido() ? (this.sesion.montoElegido()! / 100).toFixed(2).replace('.', ',') : '');
  protected readonly error = signal<string | null>(null);
  protected readonly errorServidor = signal<string | null>(null);
  protected readonly creando = signal(false);

  protected readonly valor = computed(() => leerMonto(this.texto()));
  protected readonly valorMovil = computed(() => {
    const v = this.valor();
    return v !== null && Number.isFinite(v) && v > 0 ? formatear(v) : formatear(0);
  });
  protected readonly saldoBajo = this.c.resumen.saldoTotal < MINIMO_GENERAL;

  /** Si ya hay un cobro DEUNA vigente para este crédito, se ofrece retomarlo. */
  protected readonly pendiente = (() => {
    const o = this.c.ordenPendiente;
    if (!o) return null;
    const seg = (new Date(o.expiraEn).getTime() - Date.now()) / 1000;
    return seg > 0 ? { ...o, restante: reloj(seg) } : null;
  })();

  protected escribir(input: HTMLInputElement): void {
    this.texto.set(input.value);
    this.errorServidor.set(null);
    if (this.error()) this.validar();
  }

  private validar(): number | null {
    const v = this.valor();
    const { minimo, maximo } = this.c.rango;
    let msg: string | null = null;
    if (v === null) msg = 'Ingresa el valor que deseas pagar.';
    else if (Number.isNaN(v) || v <= 0) msg = 'Ingresa un valor válido en dólares (máximo 2 decimales).';
    else if (v < minimo) msg = `El valor mínimo de pago es ${formatear(minimo)}.`;
    else if (v > maximo) msg = `El valor máximo es tu saldo total (${formatear(maximo)}).`;
    this.error.set(msg);
    return msg ? null : v;
  }

  protected generar(input: HTMLInputElement): void {
    const v = this.validar();
    if (v === null) return input.focus();
    this.creando.set(true);
    this.errorServidor.set(null);
    this.sesion.montoElegido.set(v);
    this.api.crearOrden(this.sesion.cedula()!, this.sesion.serial()!, v).subscribe({
      next: (orden) => void this.router.navigate(['/pago', orden.referencia]),
      error: (e: ErrorApi) => {
        this.creando.set(false);
        if (e.codigo === 'MONTO_FUERA_DE_RANGO') this.validar();
        this.errorServidor.set(
          e.codigo === 'DEUNA_NO_DISPONIBLE'
            ? 'No pudimos generar el cobro con DEUNA. Intenta de nuevo en unos minutos.'
            : e.codigo === 'CREDITO_NO_ENCONTRADO'
              ? 'Este crédito ya no tiene saldo pendiente. Vuelve al inicio para consultar de nuevo.'
              : e.mensaje,
        );
      },
    });
  }

  protected cambiarDatos(): void {
    this.sesion.limpiar();
    void this.router.navigateByUrl('/');
  }
}
