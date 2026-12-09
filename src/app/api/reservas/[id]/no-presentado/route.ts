import { NextResponse } from 'next/server';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';

type Contexto = { params: Promise<{ id: string }> };

// POST /api/reservas/[id]/no-presentado
// RN13: si los huéspedes no se presentan en la fecha de entrada, el encargado pasa la reserva a NO_PRESENTADO.
export async function POST(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la reserva');

    await enTransaccion(async (client) => {
      const res = await client.query<{ estado_reserva: string; llego_fecha: boolean }>(
        `SELECT estado_reserva, CURRENT_DATE >= fecha_entrada AS llego_fecha
         FROM reserva WHERE id_reserva = $1 FOR UPDATE`,
        [id]
      );
      const r = res.rows[0];
      if (!r) throw new ErrorNegocio('Reserva no encontrada.', 404);
      if (r.estado_reserva !== 'CONFIRMADA') {
        throw new ErrorNegocio('Solo una reserva confirmada puede pasar a "no presentado".', 409);
      }
      if (!r.llego_fecha) {
        throw new ErrorNegocio('Todavía no llegó la fecha de entrada de la reserva.', 409);
      }

      await client.query(`UPDATE reserva SET estado_reserva = 'NO_PRESENTADO' WHERE id_reserva = $1`, [id]);
    });

    return NextResponse.json({ mensaje: 'La reserva quedó como "no presentado".' });
  } catch (error) {
    return responderError(error, 'No se pudo actualizar la reserva.');
  }
}
