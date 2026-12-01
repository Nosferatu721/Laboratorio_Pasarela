-- =====================================================================
-- Esquemas del laboratorio DEUNA.
-- Imitan la estructura de lambda-recaudos (celya = núcleo, celuya =
-- pasarela), simplificada a mano a partir de los nombres que usa
-- ext/procesarpagos.js y handler.js. No es un dump de la BD real.
--
-- Reglas del laboratorio:
--   * Montos en DECIMAL(12,2); el código calcula en centavos enteros.
--   * Lo derivable (pago_acumulado, realizado) es columna generada:
--     no puede quedar desfasado como pago_realizado.realizado en la real.
--   * Las CHECK y UNIQUE protegen invariantes que en la real dependen
--     solo del código.
-- =====================================================================

-- El cliente mysql del entrypoint lee el archivo como latin1 si no se indica: sin esto,
-- 'María' se guarda como 'MarÃ­a'.
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS celya  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS celuya CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- ---------------------------------------------------------------------
-- celya: núcleo (clientes, créditos y cuotas)
-- ---------------------------------------------------------------------

-- Igual que en la real: 37 = activo, 38 = pagado o finalizado.
CREATE TABLE celya.estado (
  id     SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  nombre VARCHAR(40)       NOT NULL
) ENGINE=InnoDB;

CREATE TABLE celya.tercero (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tipo_documento    VARCHAR(5)   NOT NULL DEFAULT 'CC',
  numero_documento  VARCHAR(20)  NOT NULL,
  primer_nombre     VARCHAR(60)  NOT NULL,
  segundo_nombre    VARCHAR(60)  NULL,
  primer_apellido   VARCHAR(60)  NOT NULL,
  segundo_apellido  VARCHAR(60)  NULL,
  email             VARCHAR(120) NULL,
  fecha_creacion    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tercero_documento (tipo_documento, numero_documento)
) ENGINE=InnoDB;

CREATE TABLE celya.credito (
  id               INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tercero_id       INT UNSIGNED      NOT NULL,
  estado_id        SMALLINT UNSIGNED NOT NULL DEFAULT 37,
  tipo_equipo      ENUM('CELULAR','TV') NOT NULL,
  equipo           VARCHAR(60)       NOT NULL,              -- p. ej. "Samsung Galaxy A15"
  imei             VARCHAR(20)       NOT NULL,              -- IMEI (celular) o serial (TV)
  tag              VARCHAR(40)       NOT NULL,              -- identificador del candado
  valor_financiado DECIMAL(12,2)     NOT NULL,
  numero_cuotas    SMALLINT UNSIGNED NOT NULL,
  fecha_creacion   DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_cierre     DATETIME          NULL,                  -- cuando pasa a 38
  -- Un cliente tiene como máximo un crédito activo (37): el portal lo busca solo por la cédula.
  tercero_activo_id INT UNSIGNED
    GENERATED ALWAYS AS (IF(estado_id = 37, tercero_id, NULL)) STORED,
  UNIQUE KEY uq_credito_imei (imei),
  UNIQUE KEY uq_credito_activo_tercero (tercero_activo_id),
  KEY ix_credito_tercero (tercero_id, estado_id),
  CONSTRAINT fk_credito_tercero FOREIGN KEY (tercero_id) REFERENCES celya.tercero (id),
  CONSTRAINT fk_credito_estado  FOREIGN KEY (estado_id)  REFERENCES celya.estado (id),
  CONSTRAINT ck_credito_valor   CHECK (valor_financiado > 0)
) ENGINE=InnoDB;

-- Plan de pagos. El pago se reparte primero al interés y luego al capital.
CREATE TABLE celya.pago_programado (
  id                     INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  credito_id             INT UNSIGNED      NOT NULL,
  numero_cuota           SMALLINT UNSIGNED NOT NULL,
  fecha_pago             DATE              NOT NULL,
  valor_cuota            DECIMAL(12,2)     NOT NULL,
  interes                DECIMAL(12,2)     NOT NULL,
  capital                DECIMAL(12,2)     NOT NULL,
  pago_acumulado_interes DECIMAL(12,2)     NOT NULL DEFAULT 0,
  pago_acumulado_capital DECIMAL(12,2)     NOT NULL DEFAULT 0,
  pago_acumulado         DECIMAL(12,2)
    GENERATED ALWAYS AS (pago_acumulado_interes + pago_acumulado_capital) STORED,
  realizado              TINYINT(1)
    GENERATED ALWAYS AS (pago_acumulado_interes + pago_acumulado_capital >= valor_cuota) STORED,
  eliminado              TINYINT(1)        NOT NULL DEFAULT 0,
  UNIQUE KEY uq_cuota (credito_id, numero_cuota),
  KEY ix_cuota_pendiente (credito_id, eliminado, realizado, numero_cuota),
  CONSTRAINT fk_cuota_credito FOREIGN KEY (credito_id) REFERENCES celya.credito (id),
  -- En la real, interes + capital no siempre da valor (residuos): aquí debe cuadrar.
  CONSTRAINT ck_cuota_partes     CHECK (interes + capital = valor_cuota),
  CONSTRAINT ck_cuota_no_negativa CHECK (interes >= 0 AND capital >= 0 AND valor_cuota > 0),
  CONSTRAINT ck_cuota_interes    CHECK (pago_acumulado_interes BETWEEN 0 AND interes),
  CONSTRAINT ck_cuota_capital    CHECK (pago_acumulado_capital BETWEEN 0 AND capital)
) ENGINE=InnoDB;

-- Un registro por cada abono a una cuota.
CREATE TABLE celya.pago_realizado (
  id                 INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
  credito_id         INT UNSIGNED  NOT NULL,
  pago_programado_id INT UNSIGNED  NOT NULL,
  canal              VARCHAR(20)   NOT NULL,                -- DEUNA, SEMILLA…
  numero_recibo      VARCHAR(40)   NOT NULL,                -- internal_ref de la orden
  valor              DECIMAL(12,2) NOT NULL,
  intereses          DECIMAL(12,2) NOT NULL DEFAULT 0,
  capital            DECIMAL(12,2) NOT NULL DEFAULT 0,
  fecha_pago         DATETIME      NOT NULL,
  eliminado          TINYINT(1)    NOT NULL DEFAULT 0,      -- 1 = reversado
  fecha_creacion     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_pago_credito (credito_id),
  KEY ix_pago_recibo (numero_recibo),
  CONSTRAINT fk_pago_credito FOREIGN KEY (credito_id)         REFERENCES celya.credito (id),
  CONSTRAINT fk_pago_cuota   FOREIGN KEY (pago_programado_id) REFERENCES celya.pago_programado (id),
  CONSTRAINT ck_pago_valor   CHECK (valor > 0 AND valor = intereses + capital)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- celuya: pasarela (órdenes, bitácora, idempotencia, devoluciones)
-- ---------------------------------------------------------------------

-- Orden de pago DEUNA (equivalente de payvalida_oc).
-- internal_ref = 'DN' + crédito + 'C' + consecutivo + 'T' + sello base 36 (DEUNA admite hasta 36).
CREATE TABLE celuya.deuna_orden (
  id                   INT UNSIGNED      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  internal_ref         VARCHAR(36)       NOT NULL,
  credito_id           INT UNSIGNED      NOT NULL,
  consecutivo          SMALLINT UNSIGNED NOT NULL,
  monto                DECIMAL(12,2)     NOT NULL,
  estado               ENUM('CREADA','PENDIENTE','APLICADA','EXPIRADA','FALLIDA','ANULADA')
                                         NOT NULL DEFAULT 'CREADA',
  deuna_transaction_id VARCHAR(36)       NULL,              -- transactionId (UUID) de DEUNA
  transfer_number      VARCHAR(30)       NULL,              -- llega cuando el pago se ejecuta
  numeric_code         CHAR(6)           NULL,
  deeplink             VARCHAR(255)      NULL,
  qr                   MEDIUMTEXT        NULL,              -- data URI del QR, para mostrarlo de nuevo
  expira_en            DATETIME          NULL,
  ultima_consulta_en   DATETIME          NULL,              -- última consulta a /payment/info (limita el polling)
  aplicada_en          DATETIME          NULL,
  detalle_error        VARCHAR(255)      NULL,
  creado_en            DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en       DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- Solo una orden viva (CREADA/PENDIENTE) por crédito, como po_id_vigente en PayValida.
  -- UNIQUE admite varios NULL, así que las órdenes cerradas no chocan.
  orden_viva_credito_id INT UNSIGNED
    GENERATED ALWAYS AS (IF(estado IN ('CREADA','PENDIENTE'), credito_id, NULL)) STORED,
  UNIQUE KEY uq_orden_ref (internal_ref),
  UNIQUE KEY uq_orden_consecutivo (credito_id, consecutivo),
  UNIQUE KEY uq_orden_transaccion (deuna_transaction_id),
  UNIQUE KEY uq_orden_viva (orden_viva_credito_id),
  CONSTRAINT fk_orden_credito FOREIGN KEY (credito_id) REFERENCES celya.credito (id),
  CONSTRAINT ck_orden_monto   CHECK (monto >= 0.01)
) ENGINE=InnoDB;

-- Bitácora de todo lo que entra y sale (equivalente de gwrecaudotr).
-- Nunca se guardan x-api-key ni x-api-secret.
CREATE TABLE celuya.gwrecaudotr (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  canal       VARCHAR(20)     NOT NULL DEFAULT 'DEUNA',
  direccion   ENUM('ENTRADA','SALIDA') NOT NULL,           -- ENTRADA: portal/webhook; SALIDA: llamadas a DEUNA
  endpoint    VARCHAR(120)    NOT NULL,
  referencia  VARCHAR(60)     NULL,                         -- 60, no 15 como en la real
  http_status SMALLINT        NULL,
  request     JSON            NULL,
  response    JSON            NULL,
  duracion_ms INT UNSIGNED    NULL,
  fecha       DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_gw_referencia (referencia),
  KEY ix_gw_fecha (fecha)
) ENGINE=InnoDB;

-- Pagos confirmados con DEUNA. Las UNIQUE son la idempotencia:
-- un mismo transactionId o una misma orden no se aplican dos veces.
CREATE TABLE celuya.notificacionrecaudodv (
  id                     INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
  id_transaccion         VARCHAR(60)   NOT NULL,            -- transactionId de DEUNA
  canal                  VARCHAR(20)   NOT NULL DEFAULT 'DEUNA',
  orden_id               INT UNSIGNED  NOT NULL,
  credito_id             INT UNSIGNED  NOT NULL,
  referencia_pago        VARCHAR(60)   NOT NULL,            -- internal_ref
  transfer_number        VARCHAR(30)   NULL,
  valor                  DECIMAL(12,2) NOT NULL,
  origen                 ENUM('WEBHOOK','POLLING') NOT NULL,
  pagador_identificacion VARCHAR(20)   NULL,
  pagador_nombre         VARCHAR(120)  NULL,
  fecha_pago             DATETIME      NULL,                -- la que informa DEUNA
  fecha_proceso          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notif_transaccion (id_transaccion),
  UNIQUE KEY uq_notif_orden (orden_id),
  KEY ix_notif_credito (credito_id),
  CONSTRAINT fk_notif_orden   FOREIGN KEY (orden_id)   REFERENCES celuya.deuna_orden (id),
  CONSTRAINT fk_notif_credito FOREIGN KEY (credito_id) REFERENCES celya.credito (id)
) ENGINE=InnoDB;

-- Excedentes: lo que sobra después de cubrir todas las cuotas.
CREATE TABLE celuya.devolucion (
  id              INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
  credito_id      INT UNSIGNED  NOT NULL,
  notificacion_id INT UNSIGNED  NOT NULL,
  referencia      VARCHAR(60)   NOT NULL,
  valor           DECIMAL(12,2) NOT NULL,
  motivo          VARCHAR(120)  NOT NULL,
  eliminado       TINYINT(1)    NOT NULL DEFAULT 0,
  fecha_creacion  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dev_credito FOREIGN KEY (credito_id)      REFERENCES celya.credito (id),
  CONSTRAINT fk_dev_notif   FOREIGN KEY (notificacion_id) REFERENCES celuya.notificacionrecaudodv (id),
  CONSTRAINT ck_dev_valor   CHECK (valor > 0)
) ENGINE=InnoDB;

-- Candado simulado: en vez de llamar a PayJoy o al candado propio, se registra la acción.
CREATE TABLE celuya.candado_log (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  credito_id INT UNSIGNED NOT NULL,
  tag        VARCHAR(40)  NOT NULL,
  accion     ENUM('ACTIVAR','INACTIVAR') NOT NULL,          -- ACTIVAR = habilitado hasta expira_en
  expira_en  DATETIME     NULL,                             -- fin del día de la próxima cuota
  orden_id   INT UNSIGNED NULL,
  resultado  VARCHAR(255) NOT NULL DEFAULT 'SIMULADO',
  fecha      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_candado_credito (credito_id, fecha),
  CONSTRAINT fk_candado_credito FOREIGN KEY (credito_id) REFERENCES celya.credito (id),
  CONSTRAINT fk_candado_orden   FOREIGN KEY (orden_id)   REFERENCES celuya.deuna_orden (id),
  CONSTRAINT ck_candado_expira  CHECK ((accion = 'ACTIVAR') = (expira_en IS NOT NULL))
) ENGINE=InnoDB;
