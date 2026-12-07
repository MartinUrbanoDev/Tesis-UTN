import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { pool } from '@/lib/db';
import { NOMBRE_COOKIE } from '@/lib/sesion';

interface HuespedPayload {
  idHuesped: number | null;
  dni: string;
  nombre: string;
  apellido: string;
  telefono: string | null;
  idHabitacion: number | null;
}

interface IngresoPayload {
  dniResponsable?: string;
  fechaSalidaPrevista?: string;
  huespedes?: HuespedPayload[];
}

function obtenerIdUsuarioDesdeCookie(valorCookie: string | undefined): number | null {
  if (!valorCookie) return null;
  const [idParte] = valorCookie.split('.');
  const id = Number(idParte);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function POST(request: Request) {
  const client = await pool.connect();

  try {
    const body = (await request.json()) as IngresoPayload;
    const dniResponsable = String(body.dniResponsable ?? '').replace(/[.\s]/g, '').toUpperCase();
    const fechaSalidaPrevista = String(body.fechaSalidaPrevista ?? '').trim();
    const huespedes = Array.isArray(body.huespedes) ? body.huespedes : [];

    if (huespedes.length === 0) {
      return NextResponse.json({ error: 'Agregá al menos un huésped.' }, { status: 400 });
    }

    if (!dniResponsable || !huespedes.some((h) => h.dni === dniResponsable)) {
      return NextResponse.json(
        { error: 'Elegí un huésped responsable que figure en la estadía.' },
        { status: 400 }
      );
    }

    if (!fechaSalidaPrevista) {
      return NextResponse.json({ error: 'La fecha de salida prevista es obligatoria.' }, { status: 400 });
    }

    if (huespedes.some((h) => !h.idHabitacion)) {
      return NextResponse.json({ error: 'Asigná una habitación a cada huésped.' }, { status: 400 });
    }

    const almacen = await cookies();
    const cookieSesion = almacen.get(NOMBRE_COOKIE)?.value;
    let idUsuario = obtenerIdUsuarioDesdeCookie(cookieSesion);

    if (!idUsuario) {
      const userRes = await client.query(
        `SELECT id_usuario FROM usuario WHERE nombre_usuario = 'encargado' LIMIT 1`
      );
      idUsuario = userRes.rows[0]?.id_usuario ?? null;
    }

    if (!idUsuario) {
      return NextResponse.json({ error: 'No se pudo identificar al usuario encargado.' }, { status: 401 });
    }

    await client.query('BEGIN');

    // 1. Verificar que todas las habitaciones elegidas existan y estén LIBRES (id_estado_habitacion = 1)
    const idsHabitacionUnicos = [...new Set(huespedes.map((h) => Number(h.idHabitacion)))];

    for (const idHab of idsHabitacionUnicos) {
      const habRes = await client.query(
        `SELECT id_habitacion, numero, id_estado_habitacion
         FROM habitacion
         WHERE id_habitacion = $1
         FOR UPDATE`,
        [idHab]
      );

      const hab = habRes.rows[0];
      if (!hab) {
        await client.query('ROLLBACK');
        return NextResponse.json({ error: 'Una de las habitaciones elegidas no existe.' }, { status: 400 });
      }

      if (Number(hab.id_estado_habitacion) !== 1) {
        await client.query('ROLLBACK');
        return NextResponse.json(
          { error: `La habitación ${hab.numero} no está libre.` },
          { status: 409 }
        );
      }
    }

    // 2. Guardar o recuperar cada huésped y mapear DNI -> id_huesped
    const mapaIdHuesped = new Map<string, number>();

    for (const h of huespedes) {
      const dniLimpio = String(h.dni ?? '').replace(/[.\s]/g, '').toUpperCase();
      const nombre = String(h.nombre ?? '').trim();
      const apellido = String(h.apellido ?? '').trim();
      const telefono = h.telefono ? String(h.telefono).trim() : null;

      if (!dniLimpio || !nombre || !apellido) {
        await client.query('ROLLBACK');
        return NextResponse.json(
          { error: 'DNI, nombre y apellido son obligatorios en todos los huéspedes.' },
          { status: 400 }
        );
      }

      const existente = await client.query(
        `SELECT id_huesped FROM huesped WHERE dni = $1`,
        [dniLimpio]
      );

      let idHuespedFinal: number;

      if (existente.rows[0]) {
        idHuespedFinal = Number(existente.rows[0].id_huesped);
        await client.query(
          `UPDATE huesped
           SET nombre = $1, apellido = $2, telefono = $3
           WHERE id_huesped = $4`,
          [nombre, apellido, telefono, idHuespedFinal]
        );
      } else {
        const insertHuesped = await client.query(
          `INSERT INTO huesped (dni, nombre, apellido, telefono)
           VALUES ($1, $2, $3, $4)
           RETURNING id_huesped`,
          [dniLimpio, nombre, apellido, telefono]
        );
        idHuespedFinal = Number(insertHuesped.rows[0].id_huesped);
      }

      mapaIdHuesped.set(dniLimpio, idHuespedFinal);
    }

    const idHuespedResponsable = mapaIdHuesped.get(dniResponsable);
    if (!idHuespedResponsable) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'No se encontró el huésped responsable.' }, { status: 400 });
    }

    // 3. Crear la estadía (EN_CURSO, check_in = ahora)
    const insertEstadia = await client.query(
      `INSERT INTO estadia (
         id_reserva,
         id_usuario,
         id_huesped_responsable,
         fecha_salida_prevista,
         check_in,
         check_out,
         estado
       )
       VALUES (NULL, $1, $2, $3::date, NOW(), NULL, 'EN_CURSO')
       RETURNING id_estadia`,
      [idUsuario, idHuespedResponsable, fechaSalidaPrevista]
    );

    const idEstadia = Number(insertEstadia.rows[0].id_estadia);

    // 4. Insertar un detalle_estadia por cada huésped
    for (const h of huespedes) {
      const dniLimpio = String(h.dni ?? '').replace(/[.\s]/g, '').toUpperCase();
      const idHuespedFinal = mapaIdHuesped.get(dniLimpio)!;
      const idHabitacionFinal = Number(h.idHabitacion);

      await client.query(
        `INSERT INTO detalle_estadia (
           id_estadia,
           id_huesped,
           id_habitacion,
           fecha_desde,
           fecha_hasta
         )
         VALUES ($1, $2, $3, NOW(), NULL)`,
        [idEstadia, idHuespedFinal, idHabitacionFinal]
      );
    }

    // 5. Pasar las habitaciones asignadas a OCUPADA (id_estado_habitacion = 2)
    for (const idHab of idsHabitacionUnicos) {
      await client.query(
        `UPDATE habitacion
         SET id_estado_habitacion = 2,
             fecha_hora_ultimo_cambio = NOW()
         WHERE id_habitacion = $1`,
        [idHab]
      );
    }

    await client.query('COMMIT');

    return NextResponse.json(
      { mensaje: 'Ingreso registrado correctamente.', idEstadia },
      { status: 201 }
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al registrar ingreso:', error);
    return NextResponse.json(
      { error: 'No se pudo registrar el ingreso.' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}