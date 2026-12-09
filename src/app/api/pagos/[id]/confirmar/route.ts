import { NextResponse } from 'next/server';
import { RESERVA_VENCIDA } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';
import { AVISO_RESERVA_VENCIDA } from '@/reglas/reservas';

type Contexto = { params: Promise<{ id: string }> };

// POST /api/pagos/[id]/confirmar → un pago PENDIENTE (registrado, sin acreditar) pasa a CONFIRMADO.
// Si es la seña, la reserva pasa de PENDIENTE a CONFIRMADA (RN12 y RN13).
export async function POST(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'del pago');

    const resultado = await enTransaccion(async (client) => {
      const res = await client.query<{ estado: string; id_reserva: number | null; id_estadia: number | null; tiene_sena: boolean }>(
        `SELECT cp.estado, cp.id_reserva, cp.id_estadia,
                EXISTS (SELECT 1 FROM detalle_pago dp WHERE dp.id_pago = cp.id_pago AND dp.concepto = 'SEÑA') AS tiene_sena
         FROM cabecera_pago cp WHERE cp.id_pago = $1 FOR UPDATE`,
        [id]
      );
      const p = res.rows[0];
      if (!p) throw new ErrorNegocio('Pago no encontrado.', 404);
      if (p.estado !== 'PENDIENTE') throw new ErrorNegocio('Solo se puede confirmar un pago pendiente.', 409);

      let confirmaReserva = false;

      if (p.id_reserva !== null) {
        const r = await client.query<{ estado_reserva: string; vencida: boolean }>(
          `SELECT r.estado_reserva, ${RESERVA_VENCIDA} AS vencida FROM reserva r WHERE r.id_reserva = $1 FOR UPDATE`,
          [p.id_reserva]
        );
        const reserva = r.rows[0];
        if (['CANCELADA', 'NO_PRESENTADO'].includes(reserva.estado_reserva)) {
          throw new ErrorNegocio('La reserva está cancelada o no presentada.', 409);
        }
        // RN25: una reserva pendiente vencida no se puede confirmar
        if (reserva.vencida) throw new ErrorNegocio(AVISO_RESERVA_VENCIDA, 409);
        confirmaReserva = p.tiene_sena && reserva.estado_reserva === 'PENDIENTE';
      }

      // RN12: el pago queda CONFIRMADO; el saldo acumulado de la reserva se calcula aparte
      const estado = 'CONFIRMADO';
      await client.query('UPDATE cabecera_pago SET estado = $1 WHERE id_pago = $2', [estado, id]);

      if (confirmaReserva) {
        await client.query(`UPDATE reserva SET estado_reserva = 'CONFIRMADA' WHERE id_reserva = $1`, [p.id_reserva]);
      }
      return { estado, reservaConfirmada: confirmaReserva };
    });

    return NextResponse.json({
      mensaje: resultado.reservaConfirmada ? 'Pago confirmado. La reserva quedó confirmada.' : 'Pago confirmado.',
      datos: resultado,
    });
  } catch (error) {
    return responderError(error, 'No se pudo confirmar el pago.');
  }
}
