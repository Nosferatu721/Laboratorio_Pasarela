-- Solo lectura. Resumen por crédito, como lo mostrará el portal:
-- vencido = pendiente de cuotas con fecha <= hoy; próxima = primera cuota pendiente futura.
SELECT t.numero_documento                                   AS cedula,
       c.id                                                 AS credito,
       c.imei,
       c.estado_id                                          AS estado,
       SUM(p.realizado = 0)                                 AS cuotas_pend,
       SUM(IF(p.realizado = 0 AND p.fecha_pago <= CURDATE(), p.valor_cuota - p.pago_acumulado, 0)) AS vencido,
       MIN(IF(p.realizado = 0 AND p.fecha_pago >  CURDATE(), p.fecha_pago, NULL))                  AS proxima_fecha,
       SUM(p.valor_cuota - p.pago_acumulado)                AS saldo_total
  FROM celya.credito c
  JOIN celya.tercero t         ON t.id = c.tercero_id
  JOIN celya.pago_programado p ON p.credito_id = c.id AND p.eliminado = 0
 GROUP BY t.numero_documento, c.id, c.imei, c.estado_id
 ORDER BY c.id;
