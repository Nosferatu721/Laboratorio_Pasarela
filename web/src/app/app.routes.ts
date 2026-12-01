import { inject } from '@angular/core';
import { type CanActivateFn, Router, type Routes } from '@angular/router';
import { Sesion } from './core/sesion';

/** El monto necesita una consulta previa; si no la hay (recarga sin sesión), vuelve al inicio. */
const conConsulta: CanActivateFn = () => (inject(Sesion).consulta() ? true : inject(Router).parseUrl('/'));

export const routes: Routes = [
  {
    path: '',
    title: 'Pagar con DEUNA · Celya',
    loadComponent: () => import('./paginas/identificacion/identificacion').then((m) => m.Identificacion),
  },
  {
    path: 'monto',
    title: 'Valor a pagar · Celya',
    canActivate: [conConsulta],
    loadComponent: () => import('./paginas/monto/monto').then((m) => m.Monto),
  },
  {
    // La referencia va en la URL: si el cliente recarga, el cobro se recupera desde la Lambda.
    path: 'pago/:ref',
    title: 'Paga con la app DEUNA · Celya',
    loadComponent: () => import('./paginas/pago/pago').then((m) => m.Pago),
  },
  {
    path: 'listo/:ref',
    title: 'Pago aplicado · Celya',
    loadComponent: () => import('./paginas/listo/listo').then((m) => m.Listo),
  },
  { path: '**', redirectTo: '' },
];
