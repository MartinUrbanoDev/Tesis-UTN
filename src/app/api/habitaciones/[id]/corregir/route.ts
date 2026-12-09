import { NextResponse } from 'next/server';
import { ErrorNegocio, enTransaccion, exigirSesion, idValido, leerJson, responderError } from '@/lib/transaccion';
import { EstadoHabitacion, MINUTOS_CORRECCION, TRANSICIONES, estadosParaCorregir } from '@/reglas/habitaciones';

type Contexto = { params: Promise<{ id: string }> };

const ETIQUETAS: Record<EstadoHabitacion, string> = {
  LIBRE: 'Libre',
  OCUPADA: 'Ocupada',
  EN_LIMPIEZA: 'En limpieza',
  CLAUSURADA: 'Clausurada',
};

// POST /api/habitaciones/[id]/corregir → corrige el último cambio de estado registrado por error (sección 3.5).
//  - Solo dentro de los 15 minutos siguientes al último cambio (fecha_hora_ultimo_cambio).
//  - Solo hacia un estado que, según la tabla de la sección 3.5, puede pasar al estado actual
//    (así la corrección no sirve para saltear la hora de limpieza ni ningún paso de la tabla).
//  - El estado tiene que coincidir con las estadías: OCUPADA solo si la habitación tiene huéspedes
//    asignados, y cualquier otro estado solo si no los tiene. Por eso un check-in o un check-out
//    no se corrigen desde el panel.
// No usa tablas ni columnas nuevas: actualiza el estado y la fecha y hora del último cambio.
export async function POST(request: Request, { params }: Contexto) {
  try {
    await exigirSesion();
    const id = idValido((await params).id, 'de la habitación');
    const body = await leerJson<{ estado?: string }>(request);
    const destino = body.estado as EstadoHabitacion;
    if (!destino || !(destino in TRANSICIONES)) throw new ErrorNegocio('El estado indicado no existe.');

    const resultado = await enTransaccion(async (client) => {
      const res = await client.query<{ estado: EstadoHabitacion; minutos: number; con_huespedes: boolean }>(
        `SELECT e.codigo AS estado,
                EXTRACT(EPOCH FROM (now() - h.fecha_hora_ultimo_cambio)) / 60 AS minutos,
                EXISTS (
                  SELECT 1 FROM detalle_estadia de
                  INNER JOIN estadia es ON es.id_estadia = de.id_estadia
                  WHERE de.id_habitacion = h.id_habitacion AND de.fecha_hasta IS NULL AND es.estado = 'EN_CURSO'
                ) AS con_huespedes
         FROM habitacion h
         INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
         WHERE h.id_habitacion = $1
         FOR UPDATE OF h`,
        [id]
      );
      const h = res.rows[0];
      if (!h) throw new ErrorNegocio('Habitación no encontrada.', 404);

      if (Number(h.minutos) > MINUTOS_CORRECCION) {
        throw new ErrorNegocio(
          `Pasaron más de ${MINUTOS_CORRECCION} minutos desde el último cambio: ya no se puede corregir.`,
          409
        );
      }

      const permitidos = estadosParaCorregir(h.estado);
      if (!permitidos.includes(destino)) {
        const lista = permitidos.map((e) => ETIQUETAS[e]).join(' o ');
        throw new ErrorNegocio(
          `Desde ${ETIQUETAS[h.estado].toLowerCase()} solo se puede volver a ${lista.toLowerCase()}.`,
          409
        );
      }

      if (destino === 'OCUPADA' && !h.con_huespedes) {
        throw new ErrorNegocio('No se puede volver a ocupada: la habitación no tiene huéspedes asignados.', 409);
      }
      if (destino !== 'OCUPADA' && h.con_huespedes) {
        throw new ErrorNegocio(
          'La habitación tiene huéspedes asignados: ese cambio se hizo con un check-in y no se corrige desde el panel.',
          409
        );
      }

      await client.query(
        `UPDATE habitacion
         SET id_estado_habitacion = (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = $1),
             fecha_hora_ultimo_cambio = now()
         WHERE id_habitacion = $2`,
        [destino, id]
      );
      return { anterior: h.estado, estado: destino };
    });

    return NextResponse.json({
      mensaje: `Cambio corregido: la habitación volvió a ${ETIQUETAS[resultado.estado].toLowerCase()}.`,
      datos: resultado,
    });
  } catch (error) {
    return responderError(error, 'No se pudo corregir el cambio.');
  }
}
