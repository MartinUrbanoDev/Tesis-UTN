UPDATE forma_pago
SET activo = false
WHERE LOWER(TRIM(nombre)) = 'transferencia' AND nombre <> 'Transferencia';