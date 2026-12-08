import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { usuarioDeLaSesion } from '@/lib/sesion';

// Check-in de una estadía sin reserva previa (RN14).
// Guarda en una sola transacción: huéspedes nuevos, ESTADIA y un DETALLE_ESTADIA por huésped,
// y pasa las habitaciones a OCUPADA (RN04 y RN08). Si algo falla, no se guarda nada.

interface HuespedPayload {
  idHuesped: number | null; // null = huésped nuevo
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

// DNI como texto, sin puntos ni espacios (DER: HUESPED.dni VARCHAR(20))
function limpiarDni(dni: unknown): string {
  return String(dni ?? '').replace(/[.\s]/g, '').toUpperCase();
}

function responderError(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status });
}

export async function POST(request: Request) {
  // 1) Solo el encargado con sesión iniciada registra ingresos (RN04 y RN07)
  const idUsuario = await usuarioDeLaSesion();
  if (!idUsuario) {
    return responderError('Iniciá sesión para registrar un ingreso.', 401);
  }

  let body: IngresoPayload;
  try {
    body = (await request.json()) as IngresoPayload;
  } catch {
    return responderError('Los datos enviados no son válidos.', 400);
  }

  const dniResponsable = limpiarDni(body.dniResponsable);
  const fechaSalidaPrevista = String(body.fechaSalidaPrevista ?? '').trim();
  const huespedes = Array.isArray(body.huespedes) ? body.huespedes : [];

  // ----- Controles antes de tocar la base -----

  // Una estadía incluye uno o más huéspedes (RN16)
  if (huespedes.length === 0) {
    return responderError('Agregá al menos un huésped.', 400);
  }

  // 6) Sin huéspedes repetidos (DER: DETALLE_ESTADIA UNIQUE (id_estadia, id_huesped, fecha_desde))
  const dnis = huespedes.map((h) => limpiarDni(h.dni));
  if (dnis.some((d) => !d)) {
    return responderError('Todos los huéspedes tienen que tener DNI.', 400);
  }
  if (new Set(dnis).size !== dnis.length) {
    return responderError('Hay un huésped repetido en la lista.', 400);
  }

  // Un único responsable, que figura entre los huéspedes (RN14)
  if (!dniResponsable || !dnis.includes(dniResponsable)) {
    return responderError('Elegí un huésped responsable que figure en la estadía.', 400);
  }

  // Fecha de salida prevista obligatoria (RN26)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaSalidaPrevista)) {
    return responderError('La fecha de salida prevista es obligatoria.', 400);
  }

  // Cada huésped asignado a una habitación (RN22)
  if (huespedes.some((h) => !Number.isInteger(Number(h.idHabitacion)) || Number(h.idHabitacion) <= 0)) {
    return responderError('Asigná una habitación a cada huésped.', 400);
  }

  const client = await pool.connect();

  // Deshace la transacción y responde con el error
  async function cancelar(mensaje: string, status: number) {
    await client.query('ROLLBACK');
    return responderError(mensaje, status);
  }

  try {
    await client.query('BEGIN');

    // La fecha del check-in se toma en hora de Argentina
    await client.query("SET LOCAL TIME ZONE 'America/Argentina/Buenos_Aires'");

    // 3) La salida prevista tiene que ser posterior al check-in
    //    (RN26 y DER: CHECK fecha_salida_prevista > CAST(check_in AS DATE))
    const fechaRes = await client.query('SELECT $1::date > CURRENT_DATE AS valida', [fechaSalidaPrevista]);
    if (!fechaRes.rows[0].valida) {
      return await cancelar('La fecha de salida prevista tiene que ser posterior a hoy.', 400);
    }

    // ----- Habitaciones: existen, están LIBRES y alcanzan las plazas -----
    const idsHabitacion = [...new Set(huespedes.map((h) => Number(h.idHabitacion)))];

    for (const idHab of idsHabitacion) {
      // 4) El estado se busca por código, no por número de id
      const habRes = await client.query(
        `SELECT h.id_habitacion, h.tipo, h.numero, h.plazas, e.codigo
         FROM habitacion h
         INNER JOIN estado_habitacion e ON e.id_estado_habitacion = h.id_estado_habitacion
         WHERE h.id_habitacion = $1
         FOR UPDATE OF h`,
        [idHab]
      );

      const hab = habRes.rows[0];
      if (!hab) {
        return await cancelar('Una de las habitaciones elegidas no existe.', 400);
      }

      const nombreHab = hab.tipo === 'DEPARTAMENTO' ? `El depto ${hab.numero}` : `La habitación ${hab.numero}`;

      // Solo se asignan habitaciones LIBRES: ni en limpieza (RN05), ni clausuradas (RN21), ni ocupadas
      if (hab.codigo !== 'LIBRE') {
        return await cancelar(`${nombreHab} no está disponible.`, 409);
      }

      // 2) No más huéspedes que plazas (RN19)
      const cantidad = huespedes.filter((h) => Number(h.idHabitacion) === idHab).length;
      if (cantidad > Number(hab.plazas)) {
        return await cancelar(`${nombreHab} tiene ${hab.plazas} plazas y se asignaron ${cantidad} huéspedes.`, 400);
      }
    }

    // ----- Huéspedes: se usa el existente o se crea el nuevo -----
    const idPorDni = new Map<string, number>();

    for (const h of huespedes) {
      const dni = limpiarDni(h.dni);

      const existente = await client.query('SELECT id_huesped FROM huesped WHERE dni = $1', [dni]);

      if (existente.rows[0]) {
        // 5) Si ya existe, se usa tal cual: sus datos se guardan una sola vez
        //    y se editan desde la pantalla de Huéspedes (RN17)
        idPorDni.set(dni, Number(existente.rows[0].id_huesped));
        continue;
      }

      // Huésped nuevo: nombre y apellido obligatorios (DER: HUESPED)
      const nombre = String(h.nombre ?? '').trim();
      const apellido = String(h.apellido ?? '').trim();
      const telefono = h.telefono ? String(h.telefono).trim() : null;

      if (!nombre || !apellido) {
        return await cancelar(`Faltan el nombre o el apellido del huésped con DNI ${dni}.`, 400);
      }

      const nuevo = await client.query(
        `INSERT INTO huesped (dni, nombre, apellido, telefono)
         VALUES ($1, $2, $3, $4)
         RETURNING id_huesped`,
        [dni, nombre, apellido, telefono]
      );
      idPorDni.set(dni, Number(nuevo.rows[0].id_huesped));
    }

    // ----- Estadía: EN_CURSO, check-in = ahora, sin reserva (DER: ESTADIA) -----
    const estadiaRes = await client.query(
      `INSERT INTO estadia (id_reserva, id_usuario, id_huesped_responsable, fecha_salida_prevista, check_in, estado)
       VALUES (NULL, $1, $2, $3::date, NOW(), 'EN_CURSO')
       RETURNING id_estadia`,
      [idUsuario, idPorDni.get(dniResponsable), fechaSalidaPrevista]
    );
    const idEstadia = Number(estadiaRes.rows[0].id_estadia);

    // ----- Un detalle por huésped con su habitación (RN16 y RN22; DER: DETALLE_ESTADIA) -----
    for (const h of huespedes) {
      await client.query(
        `INSERT INTO detalle_estadia (id_estadia, id_huesped, id_habitacion, fecha_desde)
         VALUES ($1, $2, $3, NOW())`,
        [idEstadia, idPorDni.get(limpiarDni(h.dni)), Number(h.idHabitacion)]
      );
    }

    // ----- Las habitaciones pasan a OCUPADA y se guarda la fecha y hora del cambio (RN04 y RN08) -----
    await client.query(
      `UPDATE habitacion
       SET id_estado_habitacion = (SELECT id_estado_habitacion FROM estado_habitacion WHERE codigo = 'OCUPADA'),
           fecha_hora_ultimo_cambio = NOW()
       WHERE id_habitacion = ANY($1::int[])`,
      [idsHabitacion]
    );

    await client.query('COMMIT');

    return NextResponse.json(
      { mensaje: 'Ingreso registrado correctamente.', idEstadia },
      { status: 201 }
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al registrar ingreso:', err);
    return responderError('No se pudo registrar el ingreso.', 500);
  } finally {
    client.release();
  }
}