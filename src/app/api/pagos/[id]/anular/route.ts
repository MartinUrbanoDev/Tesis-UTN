import { NextResponse } from 'next/server';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';

type Contexto = { params: Promise<{ id: string }> };

// POST /api/pagos/[id]/anular → el pago queda ANULADO: no se borra, pero no se cuenta en los totales (RN12).
// Las devoluciones de una cancelación no se anulan: una cancelación registrada no se puede borrar (RN27).
// Si se anula la seña de una reserva confirmada, la reserva deja de estar confirmada (RN13).
export async function POST(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'del pago');

    const resultado = await enTransaccion(async (client) => {
      const res = await client.query<{ estado: string; id_reserva: number | null; tiene_sena: boolean; tiene_devolucion: boolean }>(
        `SELECT cp.estado, cp.id_reserva,
                EXISTS (SELECT 1 FROM detalle_pago dp WHERE dp.id_pago = cp.id_pago AND dp.concepto = 'SEÑA') AS tiene_sena,
                EXISTS (SELECT 1 FROM detalle_pago dp WHERE dp.id_pago = cp.id_pago AND dp.concepto = 'DEVOLUCION') AS tiene_devolucion
         FROM cabecera_pago cp WHERE cp.id_pago = $1 FOR UPDATE`,
        [id]
      );
      const p = res.rows[0];
      if (!p) throw new ErrorNegocio('Pago no encontrado.', 404);
      if (p.estado === 'ANULADO') throw new ErrorNegocio('El pago ya está anulado.', 409);
      if (p.tiene_devolucion) {
        throw new ErrorNegocio('La devolución de una cancelación no se puede anular.', 409);
      }

      let reservaVuelveAPendiente = false;
      if (p.id_reserva !== null) {
        const r = await client.query<{ estado_reserva: string }>(
          'SELECT estado_reserva FROM reserva WHERE id_reserva = $1 FOR UPDATE',
          [p.id_reserva]
        );
        const estadoReserva = r.rows[0]?.estado_reserva;
        if (['CANCELADA', 'NO_PRESENTADO'].includes(estadoReserva)) {
          throw new ErrorNegocio('No se pueden anular pagos de una reserva cancelada o no presentada.', 409);
        }
        if (p.tiene_sena && estadoReserva === 'CONCRETADA') {
          throw new ErrorNegocio('La reserva ya se concretó: su seña no se puede anular.', 409);
        }
        reservaVuelveAPendiente = p.tiene_sena && estadoReserva === 'CONFIRMADA';
      }

      await client.query(`UPDATE cabecera_pago SET estado = 'ANULADO' WHERE id_pago = $1`, [id]);

      if (reservaVuelveAPendiente) {
        await client.query(`UPDATE reserva SET estado_reserva = 'PENDIENTE' WHERE id_reserva = $1`, [p.id_reserva]);
      }
      return { reservaVuelveAPendiente };
    });

    return NextResponse.json({
      mensaje: resultado.reservaVuelveAPendiente
        ? 'Pago anulado. Como era la seña, la reserva volvió a pendiente.'
        : 'Pago anulado.',
      datos: resultado,
    });
  } catch (error) {
    return responderError(error, 'No se pudo anular el pago.');
  }
}
