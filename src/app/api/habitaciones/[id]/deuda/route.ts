import { NextResponse } from 'next/server';
import { pagosEstadia, totalEstadia, totalesReserva } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, responderError } from '@/lib/transaccion';
import { redondear } from '@/reglas/reservas';

type Contexto = { params: Promise<{ id: string }> };

// GET /api/habitaciones/[id]/deuda → cuánto falta pagar de la estadía en curso de esa habitación.
// Se usa solo para AVISAR antes de registrar la salida; no bloquea el check-out (no es una regla del doc).
//  - Estadía con reserva: total de la reserva − seña y saldo CONFIRMADOS.
//  - Estadía sin reserva: total de la estadía − pagos CONFIRMADOS.
export async function GET(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la habitación');

    const datos = await enTransaccion(async (client) => {
      const res = await client.query<{ id_estadia: number; id_reserva: number | null; responsable: string }>(
        `SELECT es.id_estadia, es.id_reserva, hu.nombre || ' ' || hu.apellido AS responsable
         FROM detalle_estadia de
         INNER JOIN estadia es ON es.id_estadia = de.id_estadia
         INNER JOIN huesped hu ON hu.id_huesped = es.id_huesped_responsable
         WHERE de.id_habitacion = $1 AND de.fecha_hasta IS NULL AND es.estado = 'EN_CURSO'
         LIMIT 1`,
        [id]
      );
      const e = res.rows[0];
      if (!e) return { idEstadia: null, idReserva: null, responsable: null, falta: 0 };

      let falta = 0;
      if (e.id_reserva !== null) {
        const t = await totalesReserva(client, Number(e.id_reserva));
        falta = redondear(t.total - t.senaPagada - t.saldoPagado);
      } else {
        const total = await totalEstadia(client, Number(e.id_estadia));
        const { pagado } = await pagosEstadia(client, Number(e.id_estadia));
        falta = redondear(total - pagado);
      }
      return {
        idEstadia: Number(e.id_estadia),
        idReserva: e.id_reserva !== null ? Number(e.id_reserva) : null,
        responsable: e.responsable,
        falta: Math.max(0, falta),
      };
    });

    return NextResponse.json({ datos });
  } catch (error) {
    if (error instanceof ErrorNegocio) return responderError(error, '');
    return responderError(error, 'No se pudo consultar lo que falta pagar.');
  }
}
