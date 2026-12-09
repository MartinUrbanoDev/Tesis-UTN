import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { usuarioDeLaSesion } from '@/lib/sesion';

// POST /api/salida → registra el check-out de la estadía que ocupa una habitación.
// RN15: todos los huéspedes de una estadía se retiran juntos. Al registrar el check-out,
//       la estadía pasa a FINALIZADA y se cierran todos sus detalles abiertos (fecha_hasta = check_out).
// RN05 y RN04: las habitaciones de esa estadía pasan a EN_LIMPIEZA y se guarda la fecha y hora del cambio.
// Sección 3.4: todo en la misma transacción.

function responderError(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status });
}

export async function POST(request: Request) {
  // Solo el encargado con sesión iniciada (RN04 y RN07)
  if (!(await usuarioDeLaSesion())) {
    return responderError('Iniciá sesión para registrar una salida.', 401);
  }

  let idHabitacion: number;
  try {
    const body = await request.json();
    idHabitacion = Number(body.idHabitacion);
  } catch {
    return responderError('Los datos enviados no son válidos.', 400);
  }

  if (!Number.isInteger(idHabitacion) || idHabitacion <= 0) {
    return responderError('La habitación no es válida.', 400);
  }

  const client = await pool.connect();

  async function cancelar(mensaje: string, status: number) {
    await client.query('ROLLBACK');
    return responderError(mensaje, status);
  }

  try {
    await client.query('BEGIN');

    // La habitación tiene que estar OCUPADA
    const habRes = await client.query(
      `SELECT h.id_habitacion, h.tipo, h.numero, e.codigo
       FROM habitacion h
       INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
       WHERE h.id_habitacion = $1
       FOR UPDATE OF h`,
      [idHabitacion]
    );

    const hab = habRes.rows[0];
    if (!hab) {
      return await cancelar('La habitación no existe.', 404);
    }
    if (hab.codigo !== 'OCUPADA') {
      return await cancelar('Solo se puede registrar la salida de una habitación ocupada.', 409);
    }

    // Estadías en curso con huéspedes en esta habitación (detalles abiertos)
    const estadiasRes = await client.query(
      `SELECT DISTINCT es.id_estadia
       FROM detalle_estadia d
       INNER JOIN estadia es ON es.id_estadia = d.id_estadia
       WHERE d.id_habitacion = $1
         AND d.fecha_hasta IS NULL
         AND es.estado = 'EN_CURSO'`,
      [idHabitacion]
    );
    const idsEstadia: number[] = estadiasRes.rows.map((r) => Number(r.id_estadia));

    // Habitaciones que pasan a limpieza: esta, más todas las de esas estadías
    // (los huéspedes de una estadía se retiran juntos, aunque estén en habitaciones distintas)
    let idsHabitacion: number[] = [idHabitacion];

    if (idsEstadia.length > 0) {
      const habsRes = await client.query(
        `SELECT DISTINCT id_habitacion
         FROM detalle_estadia
         WHERE id_estadia = ANY($1::int[]) AND fecha_hasta IS NULL`,
        [idsEstadia]
      );
      idsHabitacion = [...new Set([idHabitacion, ...habsRes.rows.map((r) => Number(r.id_habitacion))])];

      // Check-out: la estadía pasa a FINALIZADA con la hora de salida
      await client.query(
        `UPDATE estadia
         SET check_out = NOW(), estado = 'FINALIZADA'
         WHERE id_estadia = ANY($1::int[])`,
        [idsEstadia]
      );

      // Se cierran todos los detalles abiertos de esas estadías con la misma hora
      await client.query(
        `UPDATE detalle_estadia d
         SET fecha_hasta = es.check_out
         FROM estadia es
         WHERE d.id_estadia = es.id_estadia
           AND d.id_estadia = ANY($1::int[])
           AND d.fecha_hasta IS NULL`,
        [idsEstadia]
      );
    }

    // Las habitaciones pasan a EN_LIMPIEZA y se guarda la hora del cambio (RN05 y RN08)
    await client.query(
      `UPDATE habitacion
       SET id_estado_habitacion = (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = 'EN_LIMPIEZA'),
           fecha_hora_ultimo_cambio = NOW()
       WHERE id_habitacion = ANY($1::int[])
         AND id_estado_habitacion = (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = 'OCUPADA')`,
      [idsHabitacion]
    );

    await client.query('COMMIT');

    return NextResponse.json({
      mensaje: 'Salida registrada. La habitación quedó en limpieza.',
      estadiasFinalizadas: idsEstadia,
      habitaciones: idsHabitacion,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al registrar la salida:', err);
    return responderError('No se pudo registrar la salida.', 500);
  } finally {
    client.release();
  }
}