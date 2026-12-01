# Portal de pago DEUNA (Angular)

Portal del laboratorio: el cliente se identifica con cédula + IMEI/serial, elige el valor a pagar y paga con DEUNA (QR o código de 6 dígitos). Es el port del boceto `lambda-recaudos/docs/bocetos/portal-pago-deuna.html`.

Angular 22 (componentes standalone, signals, zoneless) · Vitest · sin SSR.

```bash
npm install
npm start          # http://localhost:4200 — /api pasa por el proxy a la Lambda (:3100)
npm test           # pruebas unitarias (dinero, fechas, formatos)
npm run build      # build de producción en dist/portal
```

Antes, levanta la Lambda: `cd ../api && npm run dev`.

## Estructura

| Ruta | Pantalla | Qué hace |
|---|---|---|
| `/` | `paginas/identificacion` | Cédula + IMEI/serial → `POST /consulta`. En desarrollo muestra botones con los datos de prueba |
| `/monto` | `paginas/monto` | Resumen (vencido, próxima cuota, saldo) y «Valor a pagar» con el rango de la API → `POST /ordenes` |
| `/pago/:ref` | `paginas/pago` | QR, código de 6 dígitos, reloj, «Ya pagué, verificar». Consulta `GET /ordenes/:ref` cada 3 s |
| `/listo/:ref` | `paginas/listo` | «Pago aplicado», estado del candado y comprobante, con el saldo actualizado |

- `core/api.ts`: cliente de la Lambda; normaliza los errores en `{ status, codigo, mensaje }`.
- `core/sesion.ts`: cédula, serial y última consulta (signals + `sessionStorage`).
- `core/dinero.ts`: montos en **centavos enteros**; `leerMonto` acepta `22,37`, `22.37`, `1.234,50`.
- `src/styles.css`: el sistema visual del boceto (tokens, botones, campos, pantallas y versión móvil).

## Decisiones

- La referencia va en la URL (`/pago/:ref`): si el cliente recarga, el cobro se recupera desde la Lambda.
- Nunca se muestra «Pago aplicado» sin que la Lambda diga `APLICADA`, es decir, sin verificarlo con DEUNA.
- El polling sigue 10 minutos después de que vence el código, porque el webhook del sandbox llegó con hasta 9 minutos de retraso.
- Con `DEUNA_FORMAT=4` no hay enlace de pago: el botón «Ir al enlace de pago DEUNA» solo aparece si la orden trae `deeplink`.
