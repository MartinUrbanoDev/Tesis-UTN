import { NextResponse } from 'next/server';
import { totalEstadia } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';
import { redondear } from '@/reglas/reservas';

type Contexto = { params: Promise<{ id: string }> };

// GET /api/estadias/[id] → la estadía con sus huéspedes, sus pagos y los totales (RN12, RN15, RN16)
export async function GET(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la estadía');

    const datos = await enTransaccion(async (client) => {
      const res = await client.query(
        `SELECT es.id_estadia AS "id", es.id_reserva AS "idReserva", es.estado,
                es.check_in AS "checkIn", es.check_out AS "checkOut",
                TO_CHAR(es.fecha_salida_prevista, 'YYYY-MM-DD') AS "fechaSalidaPrevista",
                hu.nombre || ' ' || hu.apellido AS "responsable"
         FROM estadia es INNER JOIN huesped hu ON hu.id_huesped = es.id_huesped_responsable
         WHERE es.id_estadia = $1`,
        [id]
      );
      if (res.rows.length === 0) throw new ErrorNegocio('Estadía no encontrada.', 404);

      const huespedes = await client.query(
        `SELECT hu.dni, hu.nombre || ' ' || hu.apellido AS "nombre",
                CASE WHEN h.tipo = 'DEPARTAMENTO' THEN 'Depto ' ELSE 'Habitación ' END || h.numero AS "habitacion",
                de.fecha_desde AS "desde", de.fecha_hasta AS "hasta"
         FROM detalle_estadia de
         INNER JOIN huesped hu ON hu.id_huesped = de.id_huesped
         INNER JOIN habitacion h ON h.id_habitacion = de.id_habitacion
         WHERE de.id_estadia = $1
         ORDER BY de.fecha_desde, hu.apellido`,
        [id]
      );

      const pagos = await client.query(
        `SELECT cp.id_pago AS "id", cp.fecha_pago AS "fecha", cp.estado, cp.observacion,
                COALESCE(SUM(dp.monto), 0)::float8 AS "monto",
                json_agg(json_build_object(
                  'concepto', dp.concepto, 'monto', dp.monto::float8,
                  'formaPago', fp.nombre, 'nroComprobante', dp.nro_comprobante
                ) ORDER BY dp.id_detalle_pago) AS "detalles"
         FROM cabecera_pago cp
         INNER JOIN detalle_pago dp ON dp.id_pago = cp.id_pago
         INNER JOIN forma_pago fp ON fp.id_forma_pago = dp.id_forma_pago
         WHERE cp.id_estadia = $1
         GROUP BY cp.id_pago
         ORDER BY cp.fecha_pago, cp.id_pago`,
        [id]
      );

      const total = await totalEstadia(client, id);
      const pagado = redondear(
        pagos.rows
          .filter((p) => p.estado === 'CONFIRMADO') // RN12: solo lo acreditado
          .reduce((s: number, p: { monto: number }) => s + Number(p.monto), 0)
      );

      return {
        ...res.rows[0],
        huespedes: huespedes.rows,
        pagos: pagos.rows,
        totales: { total, pagado, restante: redondear(total - pagado) },
      };
    });

    return NextResponse.json({ datos });
  } catch (error) {
    return responderError(error, 'No se pudo obtener la estadía.');
  }
}
