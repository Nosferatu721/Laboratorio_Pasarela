import { Component, inject, isDevMode, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api } from '../../core/api';
import { enmascararCedula } from '../../core/dinero';
import type { ErrorApi } from '../../core/modelos';
import { Sesion } from '../../core/sesion';

/** Datos sintéticos de db/init/02-semillas.sql (solo se muestran en desarrollo). */
const DATOS_PRUEBA = [
  { nombre: 'Mora (celular)', cedula: '9900001043', serial: '356938035643809' },
  { nombre: 'Al día (Smart TV)', cedula: '9900002210', serial: 'TV-CELYA-88412' },
  { nombre: 'Saldo $1,50', cedula: '9900003105', serial: '356938035649912' },
  { nombre: 'Sin crédito', cedula: '9900000000', serial: '350000000000000' },
];

const normalizarSerial = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

@Component({
  selector: 'app-identificacion',
  templateUrl: './identificacion.html',
})
export class Identificacion {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly sesion = inject(Sesion);

  protected readonly cedula = signal('');
  protected readonly serial = signal('');
  protected readonly errorCedula = signal<string | null>(null);
  protected readonly errorSerial = signal<string | null>(null);
  protected readonly errorConsulta = signal<string | null>(null);
  protected readonly consultando = signal(false);
  protected readonly datosPrueba = isDevMode() ? DATOS_PRUEBA : [];

  protected escribirCedula(input: HTMLInputElement): void {
    input.value = input.value.replace(/\D/g, '').slice(0, 10);
    this.cedula.set(input.value);
    this.errorCedula.set(null);
    this.errorConsulta.set(null);
  }

  protected escribirSerial(input: HTMLInputElement): void {
    input.value = input.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 30);
    this.serial.set(input.value);
    this.errorSerial.set(null);
    this.errorConsulta.set(null);
  }

  protected usarDatos(cedula: string, serial: string): void {
    this.cedula.set(cedula);
    this.serial.set(serial);
    this.errorCedula.set(null);
    this.errorSerial.set(null);
    this.errorConsulta.set(null);
  }

  protected consultar(cedulaInput: HTMLInputElement, serialInput: HTMLInputElement): void {
    const ced = this.cedula().trim();
    const ser = normalizarSerial(this.serial());

    this.errorCedula.set(!ced ? 'Ingresa tu número de cédula.' : !/^\d{10}$/.test(ced) ? 'La cédula debe tener 10 dígitos.' : null);
    this.errorSerial.set(
      !ser ? 'Ingresa el IMEI de tu celular o el serial de tu TV.' : ser.length < 6 ? 'Revisa el IMEI o serial (mínimo 6 caracteres).' : null,
    );
    if (this.errorCedula()) return cedulaInput.focus();
    if (this.errorSerial()) return serialInput.focus();

    this.consultando.set(true);
    this.api.consultar(ced, ser).subscribe({
      next: (consulta) => {
        this.sesion.guardar(ced, ser, consulta);
        void this.router.navigateByUrl('/monto');
      },
      error: (e: ErrorApi) => {
        this.consultando.set(false);
        this.errorConsulta.set(
          e.codigo === 'CREDITO_NO_ENCONTRADO'
            ? `No encontramos un crédito activo que coincida con la cédula ${enmascararCedula(ced)} y ese IMEI/serial. Revisa los datos o comunícate con Celya.`
            : e.mensaje,
        );
        cedulaInput.focus();
      },
    });
  }
}
