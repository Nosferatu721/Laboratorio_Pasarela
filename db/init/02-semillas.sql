-- =====================================================================
-- Datos SINTÉTICOS del laboratorio (cédulas 99…). Nunca datos reales.
-- Reproducen los escenarios del boceto docs/bocetos/portal-pago-deuna.html
-- de lambda-recaudos: 13 cuotas quincenales de $22,37 ($290,81).
--
-- Las fechas son relativas al día en que se crea la BD: la cuota 1 vence
-- hace 91 días y las demás cada 14 días, igual que en el boceto respecto
-- a su "hoy". Así los escenarios siguen valiendo con el tiempo; para
-- recalcularlos, recrea la BD con scripts/reset-db.sh.
--
-- Escenario      Cédula      IMEI / serial     Crédito  Esperado en la consulta
-- mora           9900001043  356938035643809   1043     2 cuotas vencidas: vencido 44,74 · saldo 178,96
-- (mismo cliente)9900001043  TV-CELYA-90127    1044     al día: vencido 0 · saldo 134,22
-- aldia          9900002210  TV-CELYA-88412    2210     al día: vencido 0 · próxima 22,37 · saldo 134,22
-- saldobajo      9900003105  356938035649912   3105     saldo 1,50 (permite pagar desde 0,01)
-- pagado         9900004000  356938035640001   4000     crédito en 38: "sin crédito activo"
-- sincredito     9900000000  (cualquiera)      —        no existe el tercero
-- =====================================================================

-- El cliente mysql del entrypoint lee el archivo como latin1 si no se indica: sin esto,
-- 'María' se guarda como 'MarÃ­a'.
SET NAMES utf8mb4;

INSERT INTO celya.estado (id, nombre) VALUES
  (37, 'ACTIVO'),
  (38, 'PAGADO');

INSERT INTO celya.tercero (id, numero_documento, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, email) VALUES
  (1, '9900001043', 'María', 'Fernanda', 'Prueba', 'Mora',     'maria.prueba@example.com'),
  (2, '9900002210', 'Jorge', 'Luis',     'Prueba', 'Aldía',    'jorge.prueba@example.com'),
  (3, '9900003105', 'Andrea','Belén',    'Prueba', 'Saldo',    'andrea.prueba@example.com'),
  (4, '9900004000', 'Pedro', NULL,       'Prueba', 'Pagado',   'pedro.prueba@example.com');

INSERT INTO celya.credito (id, tercero_id, estado_id, tipo_equipo, equipo, imei, tag, valor_financiado, numero_cuotas, fecha_cierre) VALUES
  (1043, 1, 37, 'CELULAR', 'Samsung Galaxy A15', '356938035643809', 'PJ1043',                290.81, 13, NULL),
  (1044, 1, 37, 'TV',      'Smart TV 32" HD',    'TV-CELYA-90127',  'CANDADO-TV-90127-0001', 290.81, 13, NULL),
  (2210, 2, 37, 'TV',      'Smart TV 43" UHD',   'TV-CELYA-88412',  'CANDADO-TV-88412-0001', 290.81, 13, NULL),
  (3105, 3, 37, 'CELULAR', 'Motorola Moto G24',  '356938035649912', 'PJ3105',                290.81, 13, NULL),
  (4000, 4, 38, 'CELULAR', 'Xiaomi Redmi 13C',   '356938035640001', 'PJ4000',                290.81, 13, NOW());

-- Plan de 13 cuotas por crédito. El interés baja 0,20 por cuota (2,80 → 0,40)
-- y el capital completa los 22,37. "pagadas" = cuotas totalmente abonadas.
INSERT INTO celya.pago_programado
  (credito_id, numero_cuota, fecha_pago, valor_cuota, interes, capital, pago_acumulado_interes, pago_acumulado_capital)
WITH RECURSIVE n (i) AS (
  SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 12
),
c (credito_id, pagadas) AS (
  SELECT 1043, 5  UNION ALL
  SELECT 1044, 7  UNION ALL
  SELECT 2210, 7  UNION ALL
  SELECT 3105, 12 UNION ALL
  SELECT 4000, 13
)
SELECT c.credito_id,
       n.i + 1,
       CURDATE() - INTERVAL 91 DAY + INTERVAL (14 * n.i) DAY,
       22.37,
       ROUND(2.80 - 0.20 * n.i, 2),
       22.37 - ROUND(2.80 - 0.20 * n.i, 2),
       IF(n.i < c.pagadas, ROUND(2.80 - 0.20 * n.i, 2), 0),
       IF(n.i < c.pagadas, 22.37 - ROUND(2.80 - 0.20 * n.i, 2), 0)
FROM c CROSS JOIN n;

-- Saldo bajo: la cuota 13 del crédito 3105 tiene abonado todo menos $1,50 de capital.
UPDATE celya.pago_programado
   SET pago_acumulado_interes = interes,
       pago_acumulado_capital = capital - 1.50
 WHERE credito_id = 3105 AND numero_cuota = 13;

-- Historial coherente: un abono por cada cuota con algo pagado.
INSERT INTO celya.pago_realizado
  (credito_id, pago_programado_id, canal, numero_recibo, valor, intereses, capital, fecha_pago)
SELECT credito_id, id, 'SEMILLA', CONCAT('SEMILLA-', credito_id, '-', numero_cuota),
       pago_acumulado, pago_acumulado_interes, pago_acumulado_capital,
       -- Las cuotas pagadas por adelantado (fecha futura) quedan con fecha de ayer.
       LEAST(TIMESTAMP(fecha_pago, '10:00:00'), NOW() - INTERVAL 1 DAY)
  FROM celya.pago_programado
 WHERE pago_acumulado > 0;
