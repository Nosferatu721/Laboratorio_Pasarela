# Pasarela DEUNA · laboratorio

Laboratorio para aprender a construir una pasarela de pagos con DEUNA (portal Angular, Lambda en TypeScript y MySQL) antes de llevar el canal a `lambda-recaudos`. El plan completo y el avance están en [`PLAN.md`](PLAN.md).

> Todos los datos son sintéticos (cédulas `99…`). Las credenciales de DEUNA van solo en `.env`, que no se versiona.

## Requisitos

- Docker con Compose (no hace falta un cliente `mysql` local).
- Node 24 (`nvm use`).

## Base de datos

```bash
cp .env.example .env          # y cambia las claves
docker compose up -d --wait   # MySQL 8.4 en 127.0.0.1:3307
scripts/sql.sh < db/consultas/resumen-creditos.sql
```

| Script | Qué hace |
|---|---|
| `scripts/sql.sh` | Cliente `mysql` dentro del contenedor con el usuario de la app. Sin argumentos abre la consola; también acepta `< archivo.sql` o `-e "…"`. |
| `scripts/reset-db.sh` | Borra el volumen y recrea la BD con el esquema y las semillas. Úsalo para volver al estado inicial. |

- **Esquemas:** `celya` (núcleo: `tercero`, `credito`, `pago_programado`, `pago_realizado`, `estado`) y `celuya` (pasarela: `deuna_orden`, `gwrecaudotr`, `notificacionrecaudodv`, `devolucion`, `candado_log`). Están en `db/init/01-esquemas.sql`.
- **Hora:** el servidor corre en `-05:00`, así que `NOW()` y `CURDATE()` dan la hora de Ecuador.
- **Usuario de la app:** solo tiene `SELECT`, `INSERT`, `UPDATE` y `DELETE` (`db/init/03-permisos.sh`).

### Reglas que impone la BD

| Regla | Cómo se hace |
|---|---|
| Una sola orden viva (CREADA/PENDIENTE) por crédito | `UNIQUE` sobre una columna generada que es `NULL` cuando la orden está cerrada |
| Un pago de DEUNA no se aplica dos veces | `UNIQUE` en `notificacionrecaudodv.id_transaccion` y en `orden_id` |
| `pago_acumulado` y `realizado` siempre cuadran | Columnas generadas a partir de lo abonado al interés y al capital |
| No se abona más que la cuota | `CHECK` sobre lo abonado al interés y al capital |
| `interes + capital = valor_cuota` | `CHECK` (en la BD real hay residuos) |
| Un solo crédito activo por cliente | `UNIQUE` sobre una columna generada que es `NULL` cuando el crédito no está activo |
| Orden con monto ≥ 0,01 (mínimo de DEUNA) | `CHECK` |
| `ACTIVAR` exige fecha de expiración, `INACTIVAR` no lleva | `CHECK` en `candado_log` |

### Escenarios de prueba

13 cuotas quincenales de $22,37. Las fechas se calculan desde el día en que se crea la BD, así que el escenario de mora sigue en mora con el tiempo.

| Escenario | Cédula | Crédito | Resultado esperado |
|---|---|---|---|
| Mora (celular) | `9900001043` | 1043 | 2 cuotas vencidas: vencido $44,74, saldo $178,96 |
| Al día (Smart TV) | `9900002210` | 2210 | Vencido $0, próxima $22,37, saldo $134,22 |
| Saldo bajo | `9900003105` | 3105 | Saldo $1,50: se puede pagar desde $0,01 |
| Crédito pagado | `9900004000` | 4000 | Estado 38: «sin crédito activo» |
| Sin crédito | `9900000000` | — | No existe el cliente |

El portal identifica al cliente solo con la cédula: cada cliente tiene como máximo un crédito activo (la BD lo garantiza con `uq_credito_activo_tercero`).

## Lambda (`api/`)

TypeScript sobre Node 24, Serverless Framework v4 (compila con esbuild) y `serverless-offline`. Lee la configuración del `.env` de la raíz (`useDotenv: ../`).

```bash
cd api
npm install
npm test            # Vitest: dominio, cliente DEUNA y verificación
npm run typecheck
npm run dev         # http://localhost:3100 (sin prefijo de stage)
```

Con `DEUNA_MODE=mock` (por defecto) no se llama a DEUNA: un DEUNA simulado responde con la misma forma que el API real, con QR SVG, código de 6 dígitos y enlace. Con `DEUNA_MODE=sandbox` usa el sandbox real (`https://apis-merchant.pdn.deunalab.com/sandbox/v1`) y exige `DEUNA_API_KEY`, `DEUNA_API_SECRET` y `DEUNA_POS`. La Lambda se niega a arrancar si `DEUNA_API_URL` no apunta a una ruta `/sandbox/`: el laboratorio nunca habla con producción.

**Todos los montos de la API van en centavos enteros** (`2237` = $22,37). Solo se convierten a decimal para la BD y para DEUNA.

| Endpoint | Qué hace |
|---|---|
| `POST /consulta` `{cedula}` | Resumen de deuda (vencido, próxima cuota, saldo), rango permitido y orden pendiente si la hay. Responde 404 `CREDITO_NO_ENCONTRADO` si la cédula no tiene un crédito activo. |
| `POST /ordenes` `{cedula, monto}` | Identifica de nuevo al cliente, valida el monto (422 fuera de rango), anula la orden viva anterior y pide el cobro a DEUNA (`DEUNA_FORMAT`, por defecto `"2"`: QR dinámico + enlace, 20 min). Responde 201 con QR y enlace (y código si el formato lo trae), o 502 si DEUNA falla. |
| `GET /ordenes/{ref}` | Estado para el polling del portal. Si sigue PENDIENTE (≥ 15 s y sin consulta en los últimos 10 s), consulta `/payment/info` como respaldo del webhook. `codigoExpiraEn` marca cuándo vence el código de 6 dígitos (3 min fijos, aunque el QR dure más); con `format "2"` es `null`. El portal llama cada 3 min y deja de hacerlo al vencer el QR. |
| `POST /ordenes/{ref}/verificar` | «Ya pagué»: consulta `/payment/info` de inmediato (responde `ESPERA` sin consultar si hubo otra consulta a DEUNA, de «verificar» o del polling, en los últimos 30 s; el botón del portal también espera 30 s) y devuelve también el resultado de la verificación. |
| `POST /webhook/deuna` | Aviso de DEUNA. 401 sin el header `WEBHOOK_HEADER` correcto; 503 si DEUNA no responde al verificar (DEUNA reintenta). |
| `POST /mock/deuna/pagar` | Solo en modo mock: simula que el cliente pagó en la app y devuelve el payload del webhook. |
| `GET /docs` | Swagger UI (http://localhost:3100/docs). Carga `swagger-ui-dist` fijo desde jsDelivr con SRI, así que necesita internet. |
| `GET /openapi.json` | Contrato OpenAPI 3.1 que lee Swagger UI. |

**Swagger** (`src/docs/openapi.ts`): los cuerpos de las peticiones salen de los mismos esquemas de Zod que validan los handlers (`src/handlers/esquemas.ts`), convertidos con `z.toJSONSchema`. Las respuestas están descritas a mano y deben coincidir con `web/src/app/core/modelos.ts`. `test/openapi.test.ts` falla si una ruta de `serverless.yml` no está documentada. Con «Try it out» las peticiones son reales: crear órdenes, el webhook y el mock escriben en la BD del laboratorio. Para el webhook, pon el token en *Authorize* (el nombre del header sale de `WEBHOOK_HEADER`).

**Cómo se confirma un pago** (`src/servicios/confirmacion.ts`): el webhook y el polling llegan a la misma función, `confirmarPago`. No se confía en el aviso: se consulta `/payment/info` y solo se aplica si responde `APPROVED` con la misma transacción, referencia, moneda y monto. La aplicación corre en una sola transacción, con bloqueos en el orden crédito → orden → cuotas. Primero inserta la notificación (`UNIQUE`, para la idempotencia), luego abona las cuotas (interés y después capital), registra el excedente en `devolucion`, cierra el crédito si queda en 0 y escribe en `candado_log`.

| Caso | Resultado |
|---|---|
| Webhook repetido o simultáneo | Se aplica una sola vez; los demás responden `YA_APLICADA` |
| Aviso sin pago (`/info` dice PENDING) | No aplica; si la orden venció hace más de 2 min, pasa a `EXPIRADA` |
| Monto, referencia o transacción que no cuadran | No aplica; la orden queda `FALLIDA` con `REVISION_MANUAL: …` |
| Se paga una orden ya anulada (QR viejo) | Se aplica igual: el dinero es real. Si ya no hay saldo, va a `devolucion` |
| DEUNA reporta `REVERSED` | No aplica; la orden queda `FALLIDA` |
| Se pierde el webhook | El polling lo aplica (origen `POLLING`) |

### Simular a DEUNA

Con la API corriendo en modo mock:

```bash
cd api
# <ref> es la referencia que devuelve POST /ordenes, p. ej. DN1043C1TTPCJUS
npm run simular -- <ref>                 # paga y envía el webhook
npm run simular -- <ref> --repetir 3     # idempotencia
npm run simular -- <ref> --monto 2000    # DEUNA aprueba otro monto
npm run simular -- <ref> --no-pagar      # webhook sin pago
npm run simular -- <ref> --token-malo    # 401
```

Ejemplo de flujo completo con `curl`:

```bash
curl -X POST localhost:3100/consulta -H 'content-type: application/json' \
  -d '{"cedula":"9900001043"}'
curl -X POST localhost:3100/ordenes -H 'content-type: application/json' \
  -d '{"cedula":"9900001043","monto":4474}'
cd api && npm run simular -- <ref>
curl localhost:3100/ordenes/<ref>
```

### Referencias de las órdenes

`internalTransactionReference` = `DN` + crédito + `C` + consecutivo + `T` + sello (segundos en base 36), p. ej. `DN1043C1TTPCJUS`. El sello evita repetir referencias en el sandbox de DEUNA cuando se recrea la BD y los consecutivos vuelven a 1. DEUNA admite hasta 36 caracteres.

## Pruebas con el sandbox de DEUNA

La documentación oficial está en el portal de negocios de DEUNA (`/sb/documentation/payment-request`, `payment-info`, `webhooks` y `refunds`). Las rutas del sandbox son `https://apis-merchant.pdn.deunalab.com/sandbox/v1/payment/{request,info,refund}`.

1. En `.env`: `DEUNA_MODE=sandbox`, `DEUNA_API_KEY`, `DEUNA_API_SECRET` y `DEUNA_POS` (el «ID de Caja» del centro de pruebas del portal). Las credenciales van **solo** en `.env`, nunca en `.env.example`.
2. Reinicia la Lambda (`cd api && npm run dev`): la configuración se lee al arrancar.
3. Abre en Bruno la colección `~/bruno/pasarela_deone · DEUNA` (fuera del repo), environment `local`, y llena en *Secrets* `deunaApiKey`, `deunaApiSecret` y `webhookToken` (= `WEBHOOK_TOKEN` del `.env`). Pon el ID de Caja en `deunaPos`.
4. Prueba cada endpoint:
   - **payment/request y payment/info, directo contra DEUNA**: carpeta `1 · DEUNA sandbox (directo)`. Valida credenciales y caja sin tocar la BD.
   - **El flujo de la Lambda**: carpeta `2 · Lambda local` (consulta → crear orden → pagar el cobro en el sandbox, o `3. Simular pago (solo mock)` → ver orden o verificar). Crear orden llama a `payment/request`; verificar y el polling llaman a `payment/info`.
   - **Webhook**: el paso `6. Webhook` envía el aviso con el `transactionId` real de la orden. La Lambda lo verifica contra el sandbox: antes de pagar responde `PENDIENTE` y después `APLICADA`.
   - **Casos de error**: carpeta `3 · Casos de error` (validación, identificación, token del webhook y `format "5"` en el sandbox). No crean órdenes ni aplican pagos.
5. Webhook real de DEUNA (opcional): DEUNA exige HTTPS con dominio. Expón la Lambda con un túnel (p. ej. `brew install cloudflared` y `cloudflared tunnel --url http://localhost:3100`) y registra en DEUNA la URL `https://<túnel>/webhook/deuna` con el header `x-celya-webhook: <WEBHOOK_TOKEN>`. Sin ese header, la Lambda responde 401.

**Reglas del sandbox que la documentación no menciona** (respuesta 400 observada el 2026-11-30):

- No acepta `qrFormat` ni `callbackUrl`: `property qrFormat should not exist`. La Lambda no los envía (`DEUNA_QR_FORMAT` vacío) y el QR llega en el formato por defecto.
- `format "5"` no está disponible. Por defecto se usa `DEUNA_FORMAT=2` (QR + enlace) con `DEUNA_EXPIRED_MIN=20`; `4` da QR + código de 6 dígitos.
- Con `format` `"3"` o `"4"`, `expiredTime` no puede pasar de 3 minutos. La Lambda lo recorta sola, así que con código el cobro completo dura 3 minutos. Por eso se usa `2` (2026-12-02).
- `payment/info` responde **`NOT_FOUND`** mientras el cobro no se paga, no `PENDING` (confirmado con DEUNA). La Lambda trata los dos igual: no aplica nada y espera.
- Las respuestas exitosas llegan con **HTTP 201**, no 200. El cliente acepta cualquier 2xx.
- En `payment/info`, `amount` llega como **texto** (`"2"`); en el webhook, como número. La Lambda acepta ambos.
- El webhook real llega desde DEUNA (`User-Agent: axios/…`) con el header configurado en el portal. En las pruebas llegó **entre 40 segundos y 9 minutos después del pago** (a veces varios en el mismo segundo) y uno nunca llegó: el polling y «verificar» son necesarios.
- El DEUNA simulado (`mock`) aplica las mismas reglas, para que estos errores también aparezcan sin el sandbox.

Si `DEUNA_POS` o las credenciales faltan, la Lambda responde 500 y el log de `serverless offline` dice qué variable falta, sin mostrar valores. Si DEUNA rechaza el cobro, `POST /ordenes` responde 502 con el motivo de DEUNA en `detalle.deuna` (p. ej. `Invalid point of sale number`).

## Portal (`web/`)

Angular 22 con el diseño del boceto. Detalle en [`web/README.md`](web/README.md).

```bash
cd api && npm run dev      # Lambda en :3100 (mock o sandbox, según .env)
cd web && npm start        # portal en http://localhost:4200 (proxy /api → :3100)
```

Flujo: identificación → monto → pago (QR + enlace, polling cada 3 min que se pausa con la pestaña oculta, consulta al volver y se corta al vencer el QR, «Ya pagué, verificar») → confirmación con el estado del candado. En modo mock, el pago se simula con `cd api && npm run simular -- <ref>`. En sandbox, se paga en el centro de pruebas de DEUNA.

## Estructura

```
db/init/        esquema, semillas y permisos (corren solo con el volumen vacío)
db/consultas/   consultas de solo lectura
scripts/        utilidades de la BD y simulador del webhook (simular-webhook.mts)
api/            Lambda en TypeScript: src/domain (lógica pura), src/lib (BD, HTTP, DEUNA), src/servicios, src/handlers, src/docs (OpenAPI)
web/            portal Angular 22 (fase 3)
```
