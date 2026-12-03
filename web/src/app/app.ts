import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { enmascararCedula } from './core/dinero';
import { Sesion } from './core/sesion';

const PASOS = ['Identificación', 'Monto', 'Pago', 'Confirmación'] as const;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  protected readonly sesion = inject(Sesion);
  protected readonly pasos = PASOS;
  /** Año del pie, tomado del reloj del navegador. */
  protected readonly anio = new Date().getFullYear();

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: '/' },
  );

  /** 1 identificación · 2 monto · 3 pago · 4 confirmación */
  protected readonly pasoActual = computed(() => {
    const u = this.url();
    if (u.startsWith('/listo')) return 4;
    if (u.startsWith('/pago')) return 3;
    if (u.startsWith('/monto')) return 2;
    return 1;
  });

  /** Texto de la línea de pasos en celular: «Paso 2 de 4 · Monto» y «Sigue: Pago». */
  protected readonly nombrePaso = computed(() => (PASOS as readonly string[])[this.pasoActual() - 1]);
  protected readonly siguientePaso = computed(() => {
    const sig = (PASOS as readonly string[])[this.pasoActual()];
    return sig ? `Sigue: ${sig}` : 'Último paso';
  });

  protected readonly cedulaVisible = computed(() => {
    const c = this.sesion.cedula();
    return c && this.pasoActual() > 1 ? enmascararCedula(c) : null;
  });

  constructor() {
    // Accesibilidad: al cambiar de pantalla, el foco va al título (como en el boceto).
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      setTimeout(() => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }));
    });
  }

  protected cambiarDatos(): void {
    this.sesion.limpiar();
    void this.router.navigateByUrl('/');
  }
}
