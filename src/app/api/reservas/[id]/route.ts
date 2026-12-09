import { NextResponse } from 'next/server';
import { RESERVA_VENCIDA, totalesReserva } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';
import { montoSena, redondear, situacionPago } from '@/reglas/reservas';

type Contexto = { params: Promise<{ id: string }> };

// GET /api/reservas/[id] → la reserva con su cliente, sus habitaciones, sus pagos y los totales
export async function GET(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la reserva');

    const datos = await enTransaccion(async (client) => {
      const res = await client.query(
        `SELECT
           r.id_reserva AS "id",
           r.estado_reserva AS "estado",
           r.canal,
           TO_CHAR(r.fecha_entrada, 'YYYY-MM-DD') AS "fechaEntrada",
           TO_CHAR(r.fecha_salida, 'YYYY-MM-DD') AS "fechaSalida",
           (r.fecha_salida - r.fecha_entrada) AS "noches",
           r.fecha_creacion AS "fechaCreacion",
           r.fecha_cancelacion AS "fechaCancelacion",
           r.motivo_cancelacion AS "motivoCancelacion",
           r.monto_sena_devuelto::float8 AS "senaDevuelta",
           r.monto_sena_retenido::float8 AS "senaRetenida",
           (r.fecha_entrada - CURRENT_DATE) AS "diasParaEntrada",
           (CURRENT_DATE >= r.fecha_entrada AND CURRENT_DATE < r.fecha_salida) AS "enFechaDeIngreso",
           ${RESERVA_VENCIDA} AS "vencida",
           (SELECT es.id_estadia FROM estadia es WHERE es.id_reserva = r.id_reserva) AS "idEstadia",
           (SELECT COALESCE(ARRAY_AGG(DISTINCT de.id_habitacion), '{}')
              FROM estadia es INNER JOIN detalle_estadia de ON de.id_estadia = es.id_estadia
              WHERE es.id_reserva = r.id_reserva AND es.estado = 'EN_CURSO' AND de.fecha_hasta IS NULL
           ) AS "idsHabitacionEstadia",
           json_build_object(
             'id', c.id_cliente, 'dni', c.dni, 'nombre', c.nombre, 'apellido', c.apellido,
             'telefono', c.telefono, 'correo', c.correo, 'esAfiliado', c.es_afiliado
           ) AS "cliente"
         FROM reserva r
         INNER JOIN cliente c ON c.id_cliente = r.id_cliente
         WHERE r.id_reserva = $1`,
        [id]
      );
      if (res.rows.length === 0) throw new ErrorNegocio('Reserva no encontrada.', 404);
      const reserva = res.rows[0];

      const detalles = await client.query(
        `SELECT d.id_detalle_reserva AS "id", d.id_habitacion AS "idHabitacion",
                h.tipo, h.numero, h.ubicacion, h.plazas,
                d.cant_personas AS "cantPersonas", d.precio_noche::float8 AS "precioNoche",
                e.codigo AS "estadoHabitacion"
         FROM detalle_reserva d
         INNER JOIN habitacion h ON h.id_habitacion = d.id_habitacion
         INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
         WHERE d.id_reserva = $1
         ORDER BY h.tipo DESC, h.numero`,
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
         WHERE cp.id_reserva = $1
         GROUP BY cp.id_pago
         ORDER BY cp.fecha_pago, cp.id_pago`,
        [id]
      );

      const t = await totalesReserva(client, id);
      const sena = montoSena(t.total);

      return {
        ...reserva,
        detalles: detalles.rows,
        pagos: pagos.rows,
        totales: {
          total: t.total,
          sena,
          senaPagada: t.senaPagada,
          senaSinConfirmar: t.senaSinConfirmar,
          saldoPagado: t.saldoPagado,
          saldoSinConfirmar: t.saldoSinConfirmar,
          devuelto: t.devuelto,
          // RN12: saldo acumulado = SEÑA + SALDO de los pagos CONFIRMADOS
          pagado: redondear(t.senaPagada + t.saldoPagado),
          restante: redondear(t.total - t.senaPagada - t.saldoPagado),
          situacion: situacionPago(t.total, t.senaPagada, t.saldoPagado),
        },
      };
    });

    return NextResponse.json({ datos });
  } catch (error) {
    return responderError(error, 'No se pudo obtener la reserva.');
  }
}
