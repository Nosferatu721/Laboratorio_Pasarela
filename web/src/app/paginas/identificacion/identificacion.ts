import { Component, inject, isDevMode, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api } from '../../core/api';
import { CONTACTO_CELYA } from '../../core/contacto';
import { enmascararCedula } from '../../core/dinero';
import type { ErrorApi } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

/** Datos sintéticos de db/init/02-semillas.sql (solo se muestran en desarrollo). */
const DATOS_PRUEBA = [
  { nombre: 'Mora (celular)', cedula: '9900001043' },
  { nombre: 'Al día (Smart TV)', cedula: '9900002210' },
  { nombre: 'Saldo $1,50', cedula: '9900003105' },
  { nombre: 'Crédito pagado', cedula: '9900004000' },
  { nombre: 'Sin crédito', cedula: '9900000000' },
];

@Component({
  selector: 'app-identificacion',
  templateUrl: './identificacion.html',
  // Ocupa todo el alto de <main> para que el fondo de la portada llegue al pie.
  host: { class: 'pagina-llena' },
})
export class Identificacion {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly sesion = inject(Sesion);

  protected readonly cedula = signal('');
  protected readonly errorCedula = signal<string | null>(null);
  protected readonly errorConsulta = signal<string | null>(null);
  protected readonly consultando = signal(false);
  /** La cédula no tiene crédito activo: se muestran los canales de atención. */
  protected readonly sinCredito = signal(false);
  protected readonly contacto = CONTACTO_CELYA;
  protected readonly datosPrueba = isDevMode() ? DATOS_PRUEBA : [];

  protected escribirCedula(input: HTMLInputElement): void {
    input.value = input.value.replace(/\D/g, '').slice(0, 10);
    this.cedula.set(input.value);
    this.errorCedula.set(null);
    this.errorConsulta.set(null);
    this.sinCredito.set(false);
  }

  protected usarDatos(cedula: string): void {
    this.cedula.set(cedula);
    this.errorCedula.set(null);
    this.errorConsulta.set(null);
    this.sinCredito.set(false);
  }

  protected consultar(cedulaInput: HTMLInputElement): void {
    const ced = this.cedula().trim();

    this.errorCedula.set(!ced ? 'Ingresa tu número de cédula.' : !/^\d{10}$/.test(ced) ? 'La cédula debe tener 10 dígitos.' : null);
    if (this.errorCedula()) return cedulaInput.focus();

    this.consultando.set(true);
    this.sinCredito.set(false);
    this.api.consultar(ced).subscribe({
      next: (consulta) => {
        this.sesion.guardar(ced, consulta);
        void this.router.navigateByUrl('/monto');
      },
      error: (e: ErrorApi) => {
        this.consultando.set(false);
        const sinCredito = e.codigo === 'CREDITO_NO_ENCONTRADO';
        this.sinCredito.set(sinCredito);
        this.errorConsulta.set(
          sinCredito
            ? `No encontramos un crédito activo con la cédula ${enmascararCedula(ced)}. Revisa el número o comunícate con Celya:`
            : e.mensaje,
        );
        cedulaInput.focus();
      },
    });
  }
}
