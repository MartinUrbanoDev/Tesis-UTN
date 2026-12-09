-- Correcciones de la devolución de la profe (modelo relacional, sin cambios en el DER).
-- Ejecutar UNA sola vez en Supabase, completo, antes de probar el sistema.
-- Si algo falla, se deshace todo (está dentro de una transacción).

BEGIN;

-- 1) Estados del pago (RN12): PENDIENTE, CONFIRMADO o ANULADO.
--    Lo que lleva pagado la reserva ya no es un estado del pago: se calcula.
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'cabecera_pago'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%PARCIAL%'
  LOOP
    EXECUTE format('ALTER TABLE cabecera_pago DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

UPDATE cabecera_pago SET estado = 'CONFIRMADO' WHERE estado IN ('PARCIAL', 'FINALIZADO');

ALTER TABLE cabecera_pago
  ADD CONSTRAINT cabecera_pago_estado_check CHECK (estado IN ('PENDIENTE', 'CONFIRMADO', 'ANULADO'));

-- 2) Cancelaciones (RN27): si la reserva no está cancelada, motivo y usuario de cancelación quedan vacíos.
DO $$
DECLARE c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'reserva'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%id_usuario_cancelacion IS NOT NULL%'
  LOOP
    EXECUTE format('ALTER TABLE reserva DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

ALTER TABLE reserva ADD CONSTRAINT reserva_cancelacion_check CHECK (
  (estado_reserva = 'CANCELADA' AND fecha_cancelacion IS NOT NULL AND motivo_cancelacion IS NOT NULL
     AND id_usuario_cancelacion IS NOT NULL)
  OR
  (estado_reserva <> 'CANCELADA' AND fecha_cancelacion IS NULL AND motivo_cancelacion IS NULL
     AND id_usuario_cancelacion IS NULL AND monto_sena_devuelto = 0 AND monto_sena_retenido = 0)
);

-- 3) Política de 10 días: se devuelve toda la seña o se retiene toda, nunca las dos cosas.
ALTER TABLE reserva ADD CONSTRAINT reserva_devolucion_check
  CHECK (monto_sena_devuelto = 0 OR monto_sena_retenido = 0);

-- 4) Una reserva no puede cancelarse antes de haberse creado.
ALTER TABLE reserva ADD CONSTRAINT reserva_fecha_cancelacion_check
  CHECK (fecha_cancelacion IS NULL OR fecha_cancelacion >= fecha_creacion);

COMMIT;

-- Para verificar:
-- SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
-- WHERE conrelid IN ('reserva'::regclass, 'cabecera_pago'::regclass) AND contype = 'c';

-- ------------------------------------------------------------------
-- Agregado: el concepto DEVOLUCION (RN27) tiene que estar permitido en DETALLE_PAGO.
-- La base solo aceptaba SEÑA y SALDO, y por eso fallaba la cancelación con devolución.
-- Ejecutar aparte (es independiente de lo anterior).
BEGIN;
ALTER TABLE detalle_pago DROP CONSTRAINT IF EXISTS detalle_pago_concepto_check;
ALTER TABLE detalle_pago
  ADD CONSTRAINT detalle_pago_concepto_check CHECK (concepto IN ('SEÑA', 'SALDO', 'DEVOLUCION'));
COMMIT;
