import type { PoolClient } from 'pg';
import { HORAS_VIGENCIA_PENDIENTE } from '@/reglas/reservas';

// RN25: reservas activas = CONFIRMADA, CONCRETADA, o PENDIENTE dentro de las 48 horas
// desde su creación y nunca más allá de su fecha de entrada.
// (Se usa con el alias "r" para la tabla reserva.)
export const RESERVA_ACTIVA = `(
  r.estado_reserva IN ('CONFIRMADA', 'CONCRETADA')
  OR (
    r.estado_reserva = 'PENDIENTE'
    AND now() < r.fecha_creacion + INTERVAL '${HORAS_VIGENCIA_PENDIENTE} hours'
    AND CURRENT_DATE < r.fecha_entrada
  )
)`;

// PENDIENTE vencida (ya no bloquea; el panel la muestra para pasarla a CANCELADA)
export const RESERVA_VENCIDA = `(
  r.estado_reserva = 'PENDIENTE'
  AND NOT (
    now() < r.fecha_creacion + INTERVAL '${HORAS_VIGENCIA_PENDIENTE} hours'
    AND CURRENT_DATE < r.fecha_entrada
  )
)`;

export interface Conflicto {
  idHabitacion: number;
  motivo: string;
}

// Habitaciones que NO se pueden usar en el período [entrada, salida):
//  - clausuradas (RN21);
//  - en otra reserva activa con fechas que se cruzan (RN20 y RN25);
//  - con una estadía en curso que se cruza con el período (RN20 y RN24).
// Condición de cruce (sección 3.4): nueva.entrada < existente.salida AND nueva.salida > existente.entrada.
// Como la comparación es estricta, el día de salida queda libre para un nuevo ingreso (RN26).
export async function habitacionesNoDisponibles(
  client: PoolClient,
  entrada: string,
  salida: string,
  opciones: { excluirReserva?: number | null } = {}
): Promise<Map<number, string>> {
  const excluir = opciones.excluirReserva ?? null;
  const res = await client.query<{ id_habitacion: number; motivo: string }>(
    `SELECT h.id_habitacion, 'Clausurada' AS motivo
     FROM habitacion h
     INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
     WHERE e.codigo = 'CLAUSURADA'

     UNION ALL

     SELECT d.id_habitacion, 'Reservada en esas fechas' AS motivo
     FROM detalle_reserva d
     INNER JOIN reserva r ON r.id_reserva = d.id_reserva
     WHERE ${RESERVA_ACTIVA}
       AND ($3::int IS NULL OR r.id_reserva <> $3::int)
       AND $1::date < r.fecha_salida
       AND $2::date > r.fecha_entrada

     UNION ALL

     SELECT de.id_habitacion, 'Ocupada en esas fechas' AS motivo
     FROM detalle_estadia de
     INNER JOIN estadia es ON es.id_estadia = de.id_estadia
     WHERE es.estado = 'EN_CURSO'
       AND de.fecha_hasta IS NULL
       AND ($3::int IS NULL OR es.id_reserva IS NULL OR es.id_reserva <> $3::int)
       AND $1::date < es.fecha_salida_prevista
       AND $2::date > CAST(es.check_in AS DATE)`,
    [entrada, salida, excluir]
  );

  const mapa = new Map<number, string>();
  for (const fila of res.rows) {
    if (!mapa.has(Number(fila.id_habitacion))) mapa.set(Number(fila.id_habitacion), fila.motivo);
  }
  return mapa;
}

// Total de una reserva y su saldo acumulado (RN12).
//  - senaPagada / saldoPagado / devuelto: detalles de los pagos CONFIRMADOS (es lo abonado de verdad).
//  - senaSinConfirmar / saldoSinConfirmar: pagos PENDIENTES (registrados, sin acreditar).
//  - comprometido: SEÑA y SALDO de todos los pagos no anulados (para no superar el total).
export async function totalesReserva(client: PoolClient, idReserva: number) {
  const res = await client.query<{
    total: number; sena: number; saldo: number; devuelto: number; sena_pendiente: number; saldo_pendiente: number;
  }>(
    `SELECT
       COALESCE((SELECT SUM(d.precio_noche * (r.fecha_salida - r.fecha_entrada))
                 FROM detalle_reserva d WHERE d.id_reserva = r.id_reserva), 0)::float8 AS total,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'CONFIRMADO' AND dp.concepto = 'SEÑA'), 0)::float8 AS sena,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'CONFIRMADO' AND dp.concepto = 'SALDO'), 0)::float8 AS saldo,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'CONFIRMADO' AND dp.concepto = 'DEVOLUCION'), 0)::float8 AS devuelto,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'PENDIENTE' AND dp.concepto = 'SEÑA'), 0)::float8 AS sena_pendiente,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'PENDIENTE' AND dp.concepto = 'SALDO'), 0)::float8 AS saldo_pendiente
     FROM reserva r
     LEFT JOIN cabecera_pago cp ON cp.id_reserva = r.id_reserva
     LEFT JOIN detalle_pago dp ON dp.id_pago = cp.id_pago
     WHERE r.id_reserva = $1
     GROUP BY r.id_reserva`,
    [idReserva]
  );
  const fila = res.rows[0];
  const senaPagada = Number(fila?.sena ?? 0);
  const saldoPagado = Number(fila?.saldo ?? 0);
  const senaSinConfirmar = Number(fila?.sena_pendiente ?? 0);
  const saldoSinConfirmar = Number(fila?.saldo_pendiente ?? 0);
  return {
    total: Number(fila?.total ?? 0),
    senaPagada,
    saldoPagado,
    devuelto: Number(fila?.devuelto ?? 0),
    senaSinConfirmar,
    saldoSinConfirmar,
    comprometido: Math.round((senaPagada + saldoPagado + senaSinConfirmar + saldoSinConfirmar) * 100) / 100,
  };
}

// Pagos de una estadía sin reserva (RN12): todo es SALDO.
//  - pagado: pagos CONFIRMADOS; comprometido: todos los no anulados.
export async function pagosEstadia(client: PoolClient, idEstadia: number) {
  const res = await client.query<{ pagado: number; comprometido: number }>(
    `SELECT
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado = 'CONFIRMADO'), 0)::float8 AS pagado,
       COALESCE(SUM(dp.monto) FILTER (WHERE cp.estado <> 'ANULADO'), 0)::float8 AS comprometido
     FROM cabecera_pago cp
     INNER JOIN detalle_pago dp ON dp.id_pago = cp.id_pago
     WHERE cp.id_estadia = $1 AND dp.concepto = 'SALDO'`,
    [idEstadia]
  );
  return { pagado: Number(res.rows[0]?.pagado ?? 0), comprometido: Number(res.rows[0]?.comprometido ?? 0) };
}

// Total de una estadía sin reserva (RN12): precio base de cada habitación ocupada × noches.
// Las noches de cada habitación van desde que se ocupó hasta que se dejó
// (o hasta la fecha de salida prevista si todavía está ocupada).
export async function totalEstadia(client: PoolClient, idEstadia: number): Promise<number> {
  const res = await client.query<{ total: number }>(
    `SELECT COALESCE(SUM(h.precio_base * x.noches), 0)::float8 AS total
     FROM (
       SELECT de.id_habitacion,
              GREATEST(1,
                (CASE WHEN BOOL_OR(de.fecha_hasta IS NULL) THEN es.fecha_salida_prevista
                      ELSE CAST(MAX(de.fecha_hasta) AS DATE) END)
                - CAST(MIN(de.fecha_desde) AS DATE)
              ) AS noches
       FROM detalle_estadia de
       INNER JOIN estadia es ON es.id_estadia = de.id_estadia
       WHERE de.id_estadia = $1
       GROUP BY de.id_habitacion, es.fecha_salida_prevista
     ) x
     INNER JOIN habitacion h ON h.id_habitacion = x.id_habitacion`,
    [idEstadia]
  );
  return Number(res.rows[0]?.total ?? 0);
}
