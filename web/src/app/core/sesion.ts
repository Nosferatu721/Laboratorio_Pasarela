import { Injectable, computed, signal } from '@angular/core';
import type { Consulta } from './modelos';

interface Guardado {
  cedula: string;
  serial: string;
  consulta: Consulta;
}

const CLAVE = 'pasarela-deone.sesion';

/**
 * Estado del flujo de pago (identificación y última consulta).
 * Se copia en sessionStorage para sobrevivir a una recarga de la página; si el
 * navegador no lo permite, el portal sigue funcionando sin él.
 */
@Injectable({ providedIn: 'root' })
export class Sesion {
  private readonly estado = signal<Guardado | null>(leer());

  readonly cedula = computed(() => this.estado()?.cedula ?? null);
  readonly serial = computed(() => this.estado()?.serial ?? null);
  readonly consulta = computed(() => this.estado()?.consulta ?? null);
  /** "IMEI" para celulares, "Serial" para TV. */
  readonly etiquetaSerial = computed(() => (this.consulta()?.credito.tipoEquipo === 'TV' ? 'Serial' : 'IMEI'));
  /** "celular" / "TV" para los textos del candado. */
  readonly sustantivoEquipo = computed(() => (this.consulta()?.credito.tipoEquipo === 'TV' ? 'TV' : 'celular'));
  /** Terminación del adjetivo: "habilitado" (el celular) / "habilitada" (la TV). */
  readonly terminacion = computed(() => (this.consulta()?.credito.tipoEquipo === 'TV' ? 'a' : 'o'));

  /** Último monto elegido (centavos), para «Cambiar el monto» y «Generar nuevo código». Solo en memoria. */
  readonly montoElegido = signal<number | null>(null);

  guardar(cedula: string, serial: string, consulta: Consulta): void {
    const valor = { cedula, serial, consulta };
    this.estado.set(valor);
    try {
      sessionStorage.setItem(CLAVE, JSON.stringify(valor));
    } catch {
      /* sin almacenamiento: solo en memoria */
    }
  }

  limpiar(): void {
    this.estado.set(null);
    this.montoElegido.set(null);
    try {
      sessionStorage.removeItem(CLAVE);
    } catch {
      /* nada */
    }
  }
}

function leer(): Guardado | null {
  try {
    const texto = sessionStorage.getItem(CLAVE);
    return texto ? (JSON.parse(texto) as Guardado) : null;
  } catch {
    return null;
  }
}
