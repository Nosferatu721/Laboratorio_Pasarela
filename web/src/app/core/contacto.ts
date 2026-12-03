/** Canales de atención de Celya (los mismos de celya.net, sección de ayuda). */
export interface CanalContacto {
  canal: string;
  valor: string;
  href: string;
  /** Símbolo de app.html. */
  icono: string;
  /** Abre en otra pestaña (WhatsApp). */
  externo: boolean;
}

export const CONTACTO_CELYA: readonly CanalContacto[] = [
  { canal: 'Llámanos', valor: '02 600 2197', href: 'tel:+59326002197', icono: 'i-telefono', externo: false },
  { canal: 'Reclamos', valor: 'servicioalcliente@celya.ec', href: 'mailto:servicioalcliente@celya.ec', icono: 'i-correo', externo: false },
  { canal: 'Escríbenos por WhatsApp', valor: '+593 98 641 3720', href: 'https://wa.me/593986413720', icono: 'i-chat', externo: true },
];
