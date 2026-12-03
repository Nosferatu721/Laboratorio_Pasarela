# Pasarela DEUNA · laboratorio

## Contexto

Celya va a agregar DEUNA como canal de recaudo, junto a PayValida y los bancos (diseño en `lambda-recaudos`: `docs/deuna/deuna_api_spec.md`, `PRODUCT.md`, `DESIGN.md` y el boceto `docs/bocetos/portal-pago-deuna.html`). Antes de tocar la Lambda de la empresa, el usuario quiere un laboratorio propio para aprender a construir una pasarela de punta a punta: portal Angular, Lambda nueva en TypeScript y MySQL en Docker con una estructura parecida a `celya`/`celuya`, probando contra DEUNA QA con credenciales reales.

Decisiones tomadas con el usuario (2026-11-30):
- **Webhook:** Lambda local (`serverless offline`) expuesta con un túnel HTTPS. Si DEUNA QA registra esa URL, llega el webhook real. Si no, se confirma con `/payment/info` (polling) y el webhook se simula con un script.
- **BD:** esquema **simplificado a mano**, derivado del código de `lambda-recaudos` (sin dump de la BD de desarrollo).
- **Lambda:** **TypeScript sobre Node 24** (`nodejs24.x`; confirmar con Context7 que Serverless v4 lo soporte).
- **Aplicación del pago:** **simplificada**. Se abonan las cuotas en orden y, si no queda saldo, el crédito pasa a pagado. El foco está en la integración con DEUNA.


## Estructura del proyecto (repo git propio)

```
pasarela_deone/
├── PLAN.md  README.md  .gitignore  .env.example
├── docker-compose.yml        # mysql:8.4 en el puerto 3307, volumen e init scripts
├── db/init/01-esquemas.sql   # crea los esquemas celya y celuya y sus tablas
├── db/init/02-semillas.sql   # datos sintéticos (cédulas 99…)
├── api/                      # Serverless v4 + TS (esbuild integrado en v4)
│   ├── serverless.yml        # nodejs24.x, offline en :3100 (lambda :3102)
│   └── src/{handlers,lib,domain}/…
├── web/                      # Angular (última versión estable, componentes standalone y signals)
└── scripts/simular-webhook.ts
```

Los puertos se eligen para no chocar con `lambda-recaudos` (3000/3003) ni con el túnel de la BD (22001). Angular usa `proxy.conf.json` hacia `:3100` para evitar CORS.

## Fase 0 · Andamiaje
- `git init`, `.gitignore` (`.env`, `node_modules`, `dist`, `.serverless`, `.angular`).
- `.env.example` con `DEUNA_MODE=mock|qa`, `DEUNA_BASE_URL`, `DEUNA_API_KEY`, `DEUNA_API_SECRET`, `DEUNA_POS`, `DEUNA_EXPIRED_MIN`, `WEBHOOK_HEADER`, `WEBHOOK_TOKEN` y `DB_*`. El `.env` real nunca se commitea y `x-api-secret` nunca se imprime en logs.

## Fase 1 · Base de datos (Docker)
Dos esquemas en el mismo servidor, igual que la real. Las tablas y columnas se toman de los nombres que usa `ext/procesarpagos.js` y `handler.js`, recortadas a lo que necesita el flujo:

- `celya.tercero` (`id`, `numero_documento`, nombres, `email`).
- `celya.credito` (`id`, `tercero_id`, `estado_id` 37/38, `tag`, `imei`, `tipo_equipo` CELULAR/TV).
- `celya.pago_programado` (`credito_id`, `numero_cuota`, `fecha_pago`, `valor_cuota`, `interes`, `capital`, `pago_acumulado`, `realizado`, `eliminado`).
- `celya.pago_realizado` (`credito_id`, `pago_programado_id`, `numero_recibo`, `valor`, `fecha_pago`, `eliminado`).
- `celuya.deuna_orden`, el equivalente de `payvalida_oc`: `internal_ref` UNIQUE (<20 chars, p. ej. `DN15C0001`), `credito_id`, `monto`, `estado` (CREADA, PENDIENTE, APLICADA, EXPIRADA, FALLIDA), `deuna_transaction_id`, `transfer_number`, `numeric_code`, `expira_en` y timestamps.
- `celuya.gwrecaudotr`: bitácora de cada request y response (canal, endpoint, referencia y JSON).
- `celuya.notificacionrecaudodv`: idempotencia con `id_transaccion` UNIQUE.
- `celuya.devolucion`: excedentes.
- `celuya.candado_log`: candado simulado, que registra `ACTIVAR` (con expiración) o `INACTIVAR`.

Montos en `DECIMAL(12,2)`. En el código se calcula en **centavos enteros**, para no repetir el bug de `pago_realizado.realizado` (mysql2 devuelve los DECIMAL como texto y la suma concatena).

Las semillas reproducen los 4 escenarios del boceto: cliente en mora con celular, al día con Smart TV, saldo de `$1,50` y cédula sin crédito.

## Fase 2 · Lambda (`api/`)
Módulos en `src/lib`: `db.ts` (pool de `mysql2/promise` a nivel de módulo, como en `handler.js`, pero **siempre con placeholders `?`**), `deuna.ts` (cliente HTTP con `fetch` nativo y timeout, más un modo `mock`), `bitacora.ts` y `config.ts`. La lógica pura (cálculo de saldo, rango de monto y reparto) va en `src/domain` y se prueba con Vitest.

Endpoints (HTTP con códigos reales; no se copia el «siempre 200» de la Lambda de la empresa):
1. `POST /consulta` `{cedula, imei}` → resumen (`vencido`, `proximaCuota`, `saldoTotal`) y rango permitido: mínimo `$2,00` y máximo el saldo, o `$0,01`–saldo si el saldo es menor a `$2,00`. Responde 404 si no hay crédito activo con esa cédula e IMEI/serial.
2. `POST /ordenes` `{creditoId, monto}` → valida el rango, crea la orden y llama a DEUNA `POST /merchant/v1/payment/request` (`qrType "dynamic"`, `format "5"`, `qrFormat "svgQr300x300_color"`, `expiredTime`). Guarda `transactionId` y devuelve `qr`, `deeplink` y `numericCode`. Cada orden nueva deja sin efecto la anterior del crédito, igual que `po_id_vigente`.
3. `GET /ordenes/{ref}` → estado de la orden. Si sigue PENDIENTE y pasaron más de N segundos, consulta `/payment/info` (fallback del webhook).
4. `POST /webhook/deuna` → valida el header personalizado, registra en la bitácora y llama a `confirmarPago`. Responde 200 rápido, porque DEUNA reintenta 3 veces cada 30 s.

`confirmarPago(orden)` es el único camino a la aplicación del pago, tanto desde el webhook como desde el polling:
- Consulta `POST /merchant/v1/payment/info` con `idTransacionReference` (sic) e `idType "0"`.
- Exige `APPROVED`, el mismo `amount` en centavos y el mismo `internalTransactionReference`.
- Dentro de **una transacción** con `SELECT … FOR UPDATE` sobre la orden: inserta en `notificacionrecaudodv` (si es duplicado, termina sin error), abona las cuotas en orden y registra cada abono en `pago_realizado`. Si sobra algo, va a `devolucion`. Si no quedan cuotas, el crédito pasa a 38 y el candado a `INACTIVAR`; si quedan, `ACTIVAR` hasta la próxima `fecha_pago`. Al final la orden queda APLICADA.

Los tipos de TS modelan las trampas del spec (§6): `status` distinto en cada endpoint, `transactionId` frente a `idTransaction`, e `idType` con significado distinto en `info` y en `refund`.

## Fase 3 · Portal Angular (`web/`)
Port del boceto `lambda-recaudos/docs/bocetos/portal-pago-deuna.html` a 4 rutas:
- `/`: identificación con CC + IMEI/serial.
- `/monto`: resumen y único input `Valor a pagar`.
- `/pago`: QR, código de 6 dígitos, botón al `deeplink` y temporizador.
- `/listo`: «Pago aplicado» con el estado del candado. Solo se muestra cuando el backend dice APLICADA.

Se reutilizan los tokens de `DESIGN.md` (amarillo `#ffd000`, carbón `#181816`, concreto `#f1f1f1`, IBM Plex Sans 400/500/600 y `tabular-nums`), las fuentes de `docs/bocetos/fonts/` y el logo `docs/imgs/logo-celya-blanco.svg`, copiados a `web/src/assets`. El estado vive en un servicio con signals. El polling de `/ordenes/{ref}` usa `timer` de RxJS y se corta al aplicarse el pago, al expirar o al salir de la ruta. Los botones «simular» del boceto no se portan.

## Fase 4 · DEUNA QA de punta a punta
- Túnel HTTPS con dominio fijo (dominio estático gratuito de ngrok o túnel con nombre de cloudflared) hacia `:3100`. Hay que preguntarle al coordinador de DEUNA si en QA se puede registrar o cambiar la URL del webhook y el header personalizado.
- Si no se puede, el modo polling cubre la confirmación y `scripts/simular-webhook.ts` envía el payload documentado en el §4 del spec.
- Probar en QA si `numericCode` expira a los 3 minutos fijos o respeta `expiredTime` (§6.5 del spec).

## Fase 5 (opcional)
- Devolución con `POST /merchant/v1/payment/refund`: monto total, dentro de 24 h, con `idType` `"0"`. La aplicación se reversa marcando `eliminado = 1`.
- Expiración de órdenes vencidas.
- `LECCIONES.md`: qué se llevaría a `lambda-recaudos` (transacción, centavos, placeholders, verificación con `/payment/info` y timeout en clientes HTTP).

## Al cerrar
Agregar una entrada breve en `lambda-recaudos/NOTAS.md` sobre el laboratorio (ruta y estado), según la regla de hitos de `CLAUDE.md`.

## Verificación
1. `docker compose up -d` y `mysql -h127.0.0.1 -P3307` para revisar que existan los esquemas y las semillas.
2. `cd api && npm test`: Vitest sobre el rango de monto, el saldo y el reparto en centavos (pago parcial, cuota exacta, pago total que deja el crédito en 38 y excedente que va a devolución).
3. `serverless offline` con `DEUNA_MODE=mock`: `curl` a `/consulta` y `/ordenes`, luego `scripts/simular-webhook.ts`, y comparar las tablas antes y después. Reenviar el mismo webhook no debe aplicar nada. Un webhook con monto distinto o un `/payment/info` PENDING no debe aplicar.
4. `ng serve` con el proxy: recorrer los 4 escenarios del boceto en 1440×900 y 390×844.
5. `DEUNA_MODE=sandbox`: orden real en el sandbox, pago desde la app DEUNA de pruebas, confirmación por webhook (vía túnel) o por polling, y revisión de `deuna_orden`, `pago_realizado` y `candado_log`.

## Preguntas abiertas
- **DEUNA (coordinador comercial):** ¿en QA se puede registrar o cambiar la URL del webhook y su header personalizado? ¿Cuál es el `pointOfSale` de QA? ¿Hay una app DEUNA de pruebas para pagar en QA?
- **DEUNA (probar en QA):** expiración real de `numericCode` y longitud máxima real de `internalTransactionReference`.
- **Negocio (heredadas de `PRODUCT.md`):** cuánto dura el QR antes de expirar y qué datos personales se muestran después de la identificación.

## Avance
- [x] Plan acordado (2026-11-30)
- [x] Fase 0 · Andamiaje (2026-11-30): repo git en `main`, `.gitignore`, `.env.example`, `.nvmrc` y `docker-compose.yml`.
- [x] Fase 1 · Base de datos (2026-11-30): esquema, semillas y permisos en `db/init/`, más `scripts/sql.sh` y `scripts/reset-db.sh`. Verificado: los saldos cuadran con el boceto y las restricciones rechazan los casos inválidos (ver `README.md`).
  - Cambios respecto al plan: se agregaron `celya.estado` y `credito.equipo`. Se separó lo abonado al interés y al capital (`pago_acumulado` y `realizado` son columnas generadas). La orden tiene el estado `ANULADA` y una sola puede estar viva por crédito.
- [x] Fase 2 · Lambda (2026-11-30): 5 endpoints en `api/`, DEUNA simulado (`DEUNA_MODE=mock`) y real (`qa`), y simulador del webhook. 38 pruebas de Vitest y 13 casos de punta a punta con `serverless offline` contra la BD de Docker (ver la tabla de casos en `README.md`). Falta probar `qa` con credenciales reales (fase 4).
  - Cambios respecto al plan: los montos de la API van en centavos enteros; el cliente se identifica con `serial` (IMEI o serial de TV) y `/ordenes` vuelve a pedir cédula y serial en vez de un `creditoId`; `deuna_orden` suma `qr` y `ultima_consulta_en`; se agregó `POST /mock/deuna/pagar`; y una orden anulada o vencida que DEUNA aprueba se aplica igual.
  - Corregido en la BD: `SET NAMES utf8mb4` en los scripts de `db/init` (las tildes de las semillas se guardaban mal) y `03-permisos.sh` sin `set -euo pipefail` (al cargarse con `source` hacía reiniciar el contenedor).
- [x] Fase 3 · Portal Angular (2026-12-01): Angular 22.3 (standalone, signals, zoneless) en `web/`, con las 4 pantallas del boceto, el CSS del sistema visual, las fuentes IBM Plex y el logo; proxy `/api` → `:3100`. Probado en Chrome headless (por CDP) en `1440×900` y `390×844` contra una Lambda en modo mock: identificación (validación y «sin crédito»), monto (rango, saldo bajo y error), pago (QR, código, reloj, «verificar» y vencido con «Generar nuevo»), aplicación detectada por el polling y confirmación con candado y saldo actualizado. Sin errores de consola; 7 pruebas de Vitest; build de producción sin avisos.
  - 2026-12-02: cobro con `format "2"` (QR + enlace), `qrType "dynamic"` y `expiredTime 20` (con código el sandbox limita a 3 min). Polling del portal cada 60 s, pausado con la pestaña oculta, consulta al volver y corte 3 min tras vencer (antes cada 3 s y 10 min tras vencer).
  - 2026-12-03: polling cada 5 min y sin consultas después de vencer el QR. Tras vencer solo consulta «Ya pagué, verificar» (la orden sigue `PENDIENTE` en pantalla) o el webhook.
  - 2026-12-03: polling cada 3 min (antes 5). La pantalla tarda hasta ese tiempo en ver un pago aplicado por webhook: el webhook solo actualiza la BD y nada avisa al navegador.
  - 2026-12-03: Swagger en la Lambda (`GET /docs` y `GET /openapi.json`, OpenAPI 3.1). Los cuerpos salen de los esquemas de Zod de los handlers; las respuestas se describen a mano.
  - Cambios respecto al boceto: sin barra «Boceto» ni QR falso; sin enlace DEUNA con `format 4`; «Ya pagué, verificar» y polling 10 min tras vencer (por el retraso del webhook); se quitó la animación de «verificación en curso» porque la Lambda ya entrega el pago aplicado; el adjetivo concuerda con el equipo («habilitada» para la TV).
- [ ] Fase 4 · DEUNA sandbox (en curso, 2026-11-30): se leyó la documentación oficial del portal y se ajustó la Lambda. Las rutas son `https://apis-merchant.pdn.deunalab.com/sandbox/v1/...` (no `apis-merchant.qa.deunalab.com/merchant/v1/...`), `internalTransactionReference` admite hasta 36 caracteres y `numericCode` dura 3 min fijos. `DEUNA_MODE=qa` pasó a `sandbox`, con protección contra producción. Se agregaron `POST /ordenes/{ref}/verificar`, el sello en la referencia, la normalización de `numericCode` y del QR, el motivo de los errores de DEUNA y la colección de Bruno `~/bruno/pasarela_deone · DEUNA`. 49 pruebas de Vitest; la colección se validó en modo mock. **Primer pago real en el sandbox aplicado (2026-11-30 23:44):** orden `DN1043C1…` de $2,00, `format "4"`, confirmada con «verificar» (`payment/info` APPROVED) y aplicada en todas las tablas. Llegó un webhook real de DEUNA por ngrok (de un cobro directo, ~9 min después del pago; el token coincidió). **Webhook real aplicando una orden (2026-12-01 00:19):** `DN1043C4…`, pagada a las 00:15:21; DEUNA avisó a las 00:18:59 (~3,5 min), la Lambda verificó con `payment/info` y aplicó con origen `WEBHOOK`. En total: 4 órdenes reales aplicadas ($8,00), ~20 webhooks (simulados y reales) sin duplicados. Retraso observado del webhook: 40 s a 9 min, y uno nunca llegó (`DN1043C1…`). Falta: casos de error en Bruno y preguntar a DEUNA por el retraso y el webhook perdido.
- [ ] Fase 5 · Opcional
