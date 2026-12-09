import { NextResponse } from 'next/server';
import { habitacionesNoDisponibles } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, leerJson, responderError } from '@/lib/transaccion';

type Contexto = { params: Promise<{ id: string; idDetalle: string }> };

// PATCH /api/reservas/[id]/detalles/[idDetalle] → cambia la habitación de un detalle de la reserva.
// RN21: si se clausura una habitación que tiene reservas futuras, el encargado debe reubicarlas en otra habitación.
// La habitación nueva tiene que estar disponible en las fechas de la reserva (RN20, RN21, RN24)
// y tener plazas suficientes para la cantidad de personas (RN19).
export async function PATCH(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const p = await params;
    const idReserva = idValido(p.id, 'de la reserva');
    const idDetalle = idValido(p.idDetalle, 'del detalle');
    const body = await leerJson<{ idHabitacion?: number }>(request);
    const idHabitacion = Number(body.idHabitacion);
    if (!Number.isInteger(idHabitacion) || idHabitacion <= 0) throw new ErrorNegocio('Elegí la habitación nueva.');

    await enTransaccion(async (client) => {
      const res = await client.query<{ estado_reserva: string; entrada: string; salida: string; cant_personas: number }>(
        `SELECT r.estado_reserva, TO_CHAR(r.fecha_entrada, 'YYYY-MM-DD') AS entrada,
                TO_CHAR(r.fecha_salida, 'YYYY-MM-DD') AS salida, d.cant_personas
         FROM detalle_reserva d
         INNER JOIN reserva r ON r.id_reserva = d.id_reserva
         WHERE d.id_detalle_reserva = $1 AND d.id_reserva = $2
         FOR UPDATE OF r`,
        [idDetalle, idReserva]
      );
      const r = res.rows[0];
      if (!r) throw new ErrorNegocio('Detalle de reserva no encontrado.', 404);
      if (!['PENDIENTE', 'CONFIRMADA'].includes(r.estado_reserva)) {
        throw new ErrorNegocio('Solo se pueden reubicar reservas pendientes o confirmadas.', 409);
      }

      const yaEsta = await client.query(
        'SELECT 1 FROM detalle_reserva WHERE id_reserva = $1 AND id_habitacion = $2 AND id_detalle_reserva <> $3',
        [idReserva, idHabitacion, idDetalle]
      );
      if (yaEsta.rows.length > 0) throw new ErrorNegocio('Esa habitación ya está en la reserva.');

      const hab = await client.query<{ tipo: string; numero: number; plazas: number }>(
        'SELECT tipo, numero, plazas FROM habitacion WHERE id_habitacion = $1 FOR UPDATE',
        [idHabitacion]
      );
      const h = hab.rows[0];
      if (!h) throw new ErrorNegocio('La habitación no existe.', 404);
      const nombre = h.tipo === 'DEPARTAMENTO' ? `El depto ${h.numero}` : `La habitación ${h.numero}`;

      const noDisponibles = await habitacionesNoDisponibles(client, r.entrada, r.salida, { excluirReserva: idReserva });
      const motivo = noDisponibles.get(idHabitacion);
      if (motivo) throw new ErrorNegocio(`${nombre} no está disponible: ${motivo.toLowerCase()}.`, 409);

      if (Number(r.cant_personas) > Number(h.plazas)) {
        throw new ErrorNegocio(`${nombre} tiene ${h.plazas} plazas y la reserva es para ${r.cant_personas} personas.`);
      }

      await client.query('UPDATE detalle_reserva SET id_habitacion = $1 WHERE id_detalle_reserva = $2', [
        idHabitacion,
        idDetalle,
      ]);
    });

    return NextResponse.json({ mensaje: 'Habitación de la reserva actualizada.' });
  } catch (error) {
    return responderError(error, 'No se pudo cambiar la habitación.');
  }
}
