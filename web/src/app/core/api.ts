import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import type { Consulta, ErrorApi, Orden, OrdenVerificada } from './modelos';

/** Cliente de la Lambda. En desarrollo, /api pasa por el proxy de `ng serve` hacia :3100. */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  consultar(cedula: string, serial: string): Observable<Consulta> {
    return this.http.post<Consulta>(`${this.base}/consulta`, { cedula, serial }).pipe(catchError(normalizar));
  }

  crearOrden(cedula: string, serial: string, monto: number): Observable<Orden> {
    return this.http.post<Orden>(`${this.base}/ordenes`, { cedula, serial, monto }).pipe(catchError(normalizar));
  }

  verOrden(referencia: string): Observable<Orden> {
    return this.http.get<Orden>(`${this.base}/ordenes/${encodeURIComponent(referencia)}`).pipe(catchError(normalizar));
  }

  verificarOrden(referencia: string): Observable<OrdenVerificada> {
    return this.http
      .post<OrdenVerificada>(`${this.base}/ordenes/${encodeURIComponent(referencia)}/verificar`, {})
      .pipe(catchError(normalizar));
  }
}

function normalizar(e: HttpErrorResponse): Observable<never> {
  const cuerpo = (e.error ?? {}) as { error?: { codigo?: string; mensaje?: string; detalle?: unknown } };
  const error: ErrorApi =
    e.status === 0
      ? { status: 0, codigo: 'SIN_CONEXION', mensaje: 'No pudimos conectarnos. Revisa tu conexión e intenta de nuevo.' }
      : {
          status: e.status,
          codigo: cuerpo.error?.codigo ?? 'ERROR',
          mensaje: cuerpo.error?.mensaje ?? 'Ocurrió un error inesperado. Intenta de nuevo.',
          detalle: cuerpo.error?.detalle,
        };
  return throwError(() => error);
}
