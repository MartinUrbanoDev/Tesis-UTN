import { NextRequest, NextResponse } from 'next/server';
import { ErrorNegocio, enTransaccion, exigirSesion, responderError } from '@/lib/transaccion';

// GET /api/estadias[?sinReserva=1][&estado=EN_CURSO]
// Estadías con su responsable, habitaciones, total y lo pagado.
// El total de una estadía sin reserva es el precio base de cada habitación ocupada × noches (RN12).
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
    const p = request.nextUrl.searchParams;
    const sinReserva = p.get('sinReserva') === '1';
    const estado = p.get('estado');
    if (estado && !['EN_CURSO', 'FINALIZADA'].includes(estado)) throw new ErrorNegocio('El estado no existe.');

    const res = await enTransaccion((client) =>
      client.query(
        `SELECT
           es.id_estadia AS "id",
           es.id_reserva AS "idReserva",
           es.estado,
           es.check_in AS "checkIn",
           es.check_out AS "checkOut",
           TO_CHAR(es.fecha_salida_prevista, 'YYYY-MM-DD') AS "fechaSalidaPrevista",
           hu.nombre || ' ' || hu.apellido AS "responsable",
           hu.dni AS "responsableDni",
           (SELECT STRING_AGG(DISTINCT CASE WHEN h.tipo = 'DEPARTAMENTO' THEN 'Depto ' ELSE '' END || h.numero, ', ')
              FROM detalle_estadia de INNER JOIN habitacion h ON h.id_habitacion = de.id_habitacion
              WHERE de.id_estadia = es.id_estadia) AS "habitaciones",
           (SELECT COALESCE(ARRAY_AGG(DISTINCT de.id_habitacion), '{}')
              FROM detalle_estadia de
              WHERE de.id_estadia = es.id_estadia AND de.fecha_hasta IS NULL) AS "idsHabitacion",
           (SELECT COUNT(DISTINCT de.id_huesped) FROM detalle_estadia de WHERE de.id_estadia = es.id_estadia)::int AS "huespedes",
           COALESCE((
             SELECT SUM(h.precio_base * x.noches)
             FROM (
               SELECT de.id_habitacion,
                      GREATEST(1,
                        (CASE WHEN BOOL_OR(de.fecha_hasta IS NULL) THEN es.fecha_salida_prevista
                              ELSE CAST(MAX(de.fecha_hasta) AS DATE) END)
                        - CAST(MIN(de.fecha_desde) AS DATE)) AS noches
               FROM detalle_estadia de
               WHERE de.id_estadia = es.id_estadia
               GROUP BY de.id_habitacion
             ) x INNER JOIN habitacion h ON h.id_habitacion = x.id_habitacion
           ), 0)::float8 AS "total",
           COALESCE((SELECT SUM(dp.monto) FROM detalle_pago dp INNER JOIN cabecera_pago cp ON cp.id_pago = dp.id_pago
                     WHERE cp.id_estadia = es.id_estadia AND cp.estado = 'CONFIRMADO' AND dp.concepto = 'SALDO'), 0)::float8 AS "pagado"
         FROM estadia es
         INNER JOIN huesped hu ON hu.id_huesped = es.id_huesped_responsable
         WHERE ($1::boolean = FALSE OR es.id_reserva IS NULL)
           AND ($2::text IS NULL OR es.estado = $2::text)
         ORDER BY es.check_in DESC`,
        [sinReserva, estado]
      )
    );

    return NextResponse.json({ datos: res.rows });
  } catch (error) {
    return responderError(error, 'No se pudieron obtener las estadías.');
  }
}
