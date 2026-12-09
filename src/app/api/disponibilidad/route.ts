import { NextRequest, NextResponse } from 'next/server';
import { habitacionesNoDisponibles } from '@/lib/disponibilidad';
import { ErrorNegocio, enTransaccion, exigirSesion, fechaValida, responderError } from '@/lib/transaccion';

// GET /api/disponibilidad?entrada=AAAA-MM-DD&salida=AAAA-MM-DD[&excluirReserva=id]
// Devuelve todas las habitaciones, indicando cuáles se pueden reservar en ese período y por qué no las otras
// (clausurada RN21, reservada RN20/RN25, ocupada RN20/RN24).
export async function GET(request: NextRequest) {
  try {
    await exigirSesion();
    const p = request.nextUrl.searchParams;
    const entrada = fechaValida(p.get('entrada'), 'fecha de entrada');
    const salida = fechaValida(p.get('salida'), 'fecha de salida');
    const excluir = p.get('excluirReserva') ? Number(p.get('excluirReserva')) : null;

    // RN23: la salida tiene que ser posterior a la entrada
    if (salida <= entrada) throw new ErrorNegocio('La fecha de salida tiene que ser posterior a la de entrada.');

    const datos = await enTransaccion(async (client) => {
      const noDisponibles = await habitacionesNoDisponibles(client, entrada, salida, { excluirReserva: excluir });
      const res = await client.query(
        `SELECT h.id_habitacion AS "id", h.tipo, h.numero, h.ubicacion,
                h.camas_simples AS "camasSimples", h.camas_matrimoniales AS "camasMatrimoniales",
                h.cuchetas, h.plazas, h.precio_base::float8 AS "precioBase"
         FROM habitacion h
         ORDER BY h.tipo DESC, h.numero`
      );
      return res.rows.map((h) => ({
        ...h,
        disponible: !noDisponibles.has(Number(h.id)),
        motivo: noDisponibles.get(Number(h.id)) ?? null,
      }));
    });

    return NextResponse.json({ datos });
  } catch (error) {
    return responderError(error, 'No se pudo consultar la disponibilidad.');
  }
}
